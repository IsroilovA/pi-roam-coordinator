// The coordinator plugin on the server: its store, the coordinated workspace (made with its Coordinator
// and session defaults), the Coordinator (its session made right after it), the settings a place may
// override and the list of what a workspace and its threads made.

import {
	type Caller,
	type Ctx,
	defineFacet,
	forbidden,
	mayMake,
	type PiRoamPrincipal,
	type SessionId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import {
	callerKey,
	callerOf,
	Gives,
	OneThing,
	type Requirement,
	ServerRuntime,
	serveRequestTypes,
	serveSelections,
	Things,
	thingServer,
	workspaceServer,
} from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	MachineConnections,
	machineAnswer,
	machineTick,
	placedLocation,
} from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { nearestDefaults, SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	type LocationChoiceOrNull,
	type SessionDefaults,
	SessionDefaultsKind,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	COORDINATOR_SWITCHES,
	CoordinatedWorkspace,
	CoordinatorKind,
	CoordinatorToolsKind,
	Results,
	type ThreadNote,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { keepOwnSession, ownSessionRemoved } from "./own-session.ts";
import { serveSettings } from "./place-settings.ts";
import { coordinatorPlugin } from "./plugin.ts";
import { InstructionsProposal } from "./proposal.ts";
import { proposal, serveProposals } from "./proposals.ts";
import { ended, serveReports } from "./reports.ts";
import type { Known } from "./standing.ts";
import { CoordinatorStore, serveStore } from "./store.ts";
import { answers, asCoordinator, look, note, read, resolve, start, stop, tell } from "./threads.ts";
import { Turns } from "./turns.ts";

/** Which of the agents' tools are switched off, per thing. */
const CoordinatorSwitches = coordinatorPlugin.thingValue(
	CoordinatorToolsKind,
	"switches",
	switchesValue(COORDINATOR_SWITCHES),
);

/** Refuses agents that may not make instructions at `place`, as Pi's own make there would. */
async function mayInstruct(
	place: WorkspaceId,
	{ session }: Extract<Caller, { kind: "agent" }>,
	root: Ctx<PiRoamPrincipal>,
) {
	const caller = callerKey({ kind: "worker", session });
	const given = await (await root.get(Things, {})).answerOf(
		{ workspace: place, thing: place, callerKey: caller },
		root,
	);
	if (!mayMake(given?.makes ?? [], InstructionsKind))
		throw forbidden(
			"coordinator: making instructions needs Admin there (agents). Leave `instructions` out, and ask a person to add " +
				"them in the coordinator's Context.",
			{ message: messages.message("instructionsNeedAdmin") },
		);
}

/** The most threads a list shows notes on: its live ones, the newest. */
const NOTES_MAX = 5_000;

export default defineFacet((host, self) => {
	const turns = new Turns();
	serveStore(host);
	serveSelections(host, [Results]);
	self.contribute(SessionRemoved, ownSessionRemoved(turns));
	serveReports(host, turns);
	serveRequestTypes(self, [InstructionsProposal]);
	serveProposals(host, turns);
	serveSettings(host);
	serveToolSwitches(host, CoordinatorToolsKind, COORDINATOR_SWITCHES, CoordinatorSwitches);

	workspaceServer(host, CoordinatedWorkspace, {
		making: async ({ parent, input, by }, ctx) => {
			const above = await nearestDefaults(parent, ctx);
			const caller = callerOf(by);
			const requires: Requirement[] = [];
			let location: LocationChoiceOrNull = above.location;
			if (input.location !== undefined) {
				const chosen = input.location;
				const machine: MachineId = chosen.kind === "folder" ? chosen.location.machine : chosen.machine;
				// A person or agent must pass the machine rule there, now and at the commit.
				if (caller.kind !== "server")
					checkMachine(
						machine,
						caller,
						await machineAnswer(await ctx.get(Things, {}), parent, machine, caller, ctx),
					);
				const tick = machineTick(caller);
				if (tick !== undefined) requires.push({ kind: "answer", workspace: parent, thing: machine, caller, tick });
				location =
					chosen.kind === "scratch"
						? chosen
						: { kind: "folder", location: await placedLocation(parent, chosen.location, ctx) };
			}
			if (location === null && (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value === "")
				throw forbidden("coordinator: no machine to work on", { message: messages.message("noMachine") });
			const instructions = input.instructions?.trim() ?? "";
			// A workspace's agents write none for its agents below Admin, also not as they make it.
			if (instructions !== "" && caller.kind === "agent")
				requires.push({ kind: "check", check: (root) => mayInstruct(parent, caller, root) });
			// Shared: everyone in the workspace sees its sessions; one person's own can still be made Private.
			const defaults: SessionDefaults = { model: above.model, location, shared: true, opensWith: above.opensWith };
			return {
				private: input.private ?? false,
				requires,
				things: [
					{ kind: SessionDefaultsKind, name: "Session defaults", input: { defaults }, fixed: true },
					{ kind: CoordinatorKind, name: "Threads", input: {}, fixed: true },
					...(instructions === ""
						? []
						: [{ kind: InstructionsKind, name: "Instructions", input: { text: instructions }, fixed: false }]),
				],
			};
		},
	});

	thingServer(host, CoordinatorKind, {
		implement: ({ thing: coordinator, workspace, caller, self }) => {
			const store = self.get(CoordinatorStore, {});
			const runtime = self.registry(ServerRuntime);
			const machines = self.registry(MachineConnections);
			const known: Known = { store, coordinator, turns };
			const host = () => runtime.value.host;
			const acting = { ...known, host, caller, keep: () => machines.value };
			const readRow = () => {
				const row = self.liveQuery(store.coordinators.one, { coordinator }, { first: 1 });
				if (caller.kind !== "person") return self.derive([row], ([{ rows }]) => rows[0] ?? null);
				// A guest of one thread holds the Coordinator through that: `null` for them. `above`: where else they are.
				const key = callerKey({ kind: "person", person: caller.person, name: "" });
				const { answers } = self.get(Gives, { workspace, callerKey: key });
				return self.derive([row, answers], ([{ rows }, given]) => {
					const own = rows[0];
					if (own === undefined) return null;
					return own.place === workspace || given[workspace]?.above?.includes(own.place) === true ? own : null;
				});
			};
			let row: ReturnType<typeof readRow> | undefined;
			/** The row, read once for the members below. */
			const theRow = () => {
				row ??= readRow();
				return row;
			};
			return {
				// Cast: `""` until made, else the id the store was given.
				session: () => self.derive([theRow()], ([own]) => (own?.session || null) as SessionId | null),
				threads: () => {
					// The caller's own children list: nobody reads a note on a session they don't see (one made Private).
					const seen = self.derive([self.get(Workspace, { workspace }).children], ([{ rows }]) =>
						// One text, so a turn in a thread, which changes its row, changes nothing here.
						rows
							.flatMap((row) => (row.presence.kind === "present" ? [row.workspace] : []))
							.join(" "),
					);
					const list = self.list("threads", [[store.threads.here, { coordinator }]], { first: NOTES_MAX });
					return self.derive([list.value, seen], ([{ rows, moreAfter }, sessions]) => {
						const visible = new Set(sessions.split(" "));
						return {
							rows: rows
								.filter(({ session }) => visible.has(session))
								.map(
									({ session, line, resolved, asking }): ThreadNote => ({ session, line, resolved, asking }),
								),
							moreAfter,
						};
					});
				},
				setResolved: (args, ctx) => resolve(acting, args, ctx),
				start: (args, ctx) => start(acting, args, ctx),
				tell: (args, ctx) => tell(acting, args, ctx),
				stop: ({ thread }, ctx) => stop(acting, thread, ctx),
				look: (_args, ctx) => look(acting, ctx),
				answers: (args, ctx) => answers(acting, args, ctx),
				messages: ({ thread, ...from }, ctx) =>
					read(acting, thread, (messages, root) => messages.since(from, root), ctx),
				message: ({ thread, ...from }, ctx) =>
					read(acting, thread, (messages, root) => messages.text(from, root), ctx),
				proposal: (args, ctx) => asCoordinator(acting, ({ place }, root) => proposal(args, place, root), ctx),
				proposed: ({ request }, ctx) =>
					asCoordinator(acting, (_own, root) => store.proposed({ coordinator, request }, root), ctx),
				note: ({ line }, ctx) => note(acting, line, ctx),
				ended: async (run) => (caller.kind === "agent" ? ended(host(), known, caller.session, run) : null),
			};
		},
		making: async ({ thing: coordinator, workspace }, ctx) => {
			await (await ctx.get(CoordinatorStore, {})).put({ coordinator, place: workspace }, ctx);
		},
		/** Its session, made once: safe to repeat after a stop between the make and its record. */
		made: async ({ thing: coordinator }, ctx) =>
			keepOwnSession({ store: await ctx.get(CoordinatorStore, {}), coordinator, turns }, ctx),
		deleted: async (coordinator, ctx) => {
			await (await ctx.get(CoordinatorStore, {})).clear({ coordinator }, ctx);
		},
	});
});
