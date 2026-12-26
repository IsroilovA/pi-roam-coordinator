// The coordinator plugin on the server: its store, the coordinated workspace (opening with the app, made with its
// Coordinator and session defaults), the Coordinator (its session made right after it) and the list of what a workspace
// and its threads made.

import { defineFacet, forbidden, type SessionId, Workspace } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	callerOf,
	OneThing,
	type Requirement,
	ServerRuntime,
	serveSelections,
	Things,
	thingServer,
	workspaceServer,
} from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	machineAnswer,
	machineTick,
	placedLocation,
} from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults, SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	type LocationChoiceOrNull,
	type SessionDefaults,
	SessionDefaultsKind,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	CoordinatedWorkspace,
	CoordinatorApp,
	CoordinatorKind,
	FIRST_LIMIT,
	Results,
	type ThreadNote,
} from "./contract.ts";
import { serveLateReports } from "./late-reports.ts";
import { messages } from "./messages.ts";
import { makeOwnSession, ownSessionRemoved } from "./own-session.ts";
import { CoordinatorStore, serveStore } from "./store.ts";
import { answers, look, note, reported, resolve, start, stop, tell } from "./threads.ts";

export default defineFacet((host, self) => {
	serveStore(host);
	serveSelections(host, [Results]);
	self.contribute(SessionRemoved, ownSessionRemoved);
	serveLateReports(host);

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
			// Shared: everyone in the workspace sees its sessions; one person's own can still be made Private.
			const defaults: SessionDefaults = { model: above.model, location, shared: true, opensWith: above.opensWith };
			return {
				private: input.private ?? false,
				opensWith: { kind: "app", app: CoordinatorApp },
				requires,
				things: [
					{ kind: SessionDefaultsKind, name: "Session defaults", input: { defaults }, fixed: true },
					{ kind: CoordinatorKind, name: "Coordinator", input: { goal: input.goal ?? "" }, fixed: true },
				],
			};
		},
	});

	thingServer(host, CoordinatorKind, {
		implement: ({ thing: coordinator, workspace, caller, self }) => {
			const store = self.get(CoordinatorStore, {});
			const runtime = self.registry(ServerRuntime);
			const acting = { host: () => runtime.value.host, store, coordinator, caller };
			const read = () => self.liveQuery(store.coordinators.one, { coordinator }, { first: 1 });
			let row: ReturnType<typeof read> | undefined;
			/** Its one row, read once for the members below. */
			const theRow = () => {
				row ??= read();
				return row;
			};
			return {
				goal: () => self.derive([theRow()], ([{ rows }]) => rows[0]?.goal ?? ""),
				// Cast: `""` until made, else the id the store was given.
				session: () => self.derive([theRow()], ([{ rows }]) => (rows[0]?.session || null) as SessionId | null),
				limit: () => self.derive([theRow()], ([{ rows }]) => rows[0]?.limit ?? FIRST_LIMIT),
				threads: () => {
					// The caller's own children list: nobody reads a note on a session they don't see (one made Private).
					const seen = self.derive([self.get(Workspace, { workspace }).children], ([{ rows }]) =>
						// One text, so a turn in a thread, which changes its row, changes nothing here.
						rows
							.flatMap((row) => (row.presence.kind === "present" ? [row.workspace] : []))
							.join(" "),
					);
					const list = self.list("threads", [[store.threads.ofCoordinator, { coordinator }]], { first: 1_000 });
					return self.derive([list.value, seen], ([{ rows, moreAfter }, sessions]) => {
						const visible = new Set(sessions.split(" "));
						return {
							rows: rows
								.filter(({ session }) => visible.has(session))
								.map(
									({ session, line, resolved, started, asking }): ThreadNote => ({
										session,
										line,
										resolved,
										started,
										asking,
									}),
								),
							moreAfter,
						};
					});
				},
				setGoal: ({ goal }, ctx) => store.set({ coordinator, goal }, ctx),
				setLimit: ({ limit }, ctx) => store.set({ coordinator, limit }, ctx),
				setResolved: (args, ctx) => resolve(acting, args, ctx),
				start: (args, ctx) => start(acting, args, ctx),
				tell: (args, ctx) => tell(acting, args, ctx),
				stop: ({ thread }, ctx) => stop(acting, thread, ctx),
				look: (_args, ctx) => look(acting, ctx),
				answers: (args, ctx) => answers(acting, args, ctx),
				note: ({ line }, ctx) => note(acting, line, ctx),
				reported: (end) => reported(acting, end),
			};
		},
		making: async ({ thing: coordinator, workspace, input }, ctx) => {
			await (await ctx.get(CoordinatorStore, {})).put(
				{ coordinator, place: workspace, goal: input.goal ?? "", limit: input.limit ?? FIRST_LIMIT },
				ctx,
			);
		},
		/** Its session, made once: safe to repeat after a stop between the make and its record. */
		made: async ({ thing: coordinator }, ctx) => {
			const store = await ctx.get(CoordinatorStore, {});
			const row = (await store.coordinators.one.page({ coordinator }, 1, ctx)).items[0];
			if (row?.session === "") await makeOwnSession(row, ctx);
		},
		deleted: async (coordinator, ctx) => {
			await (await ctx.get(CoordinatorStore, {})).clear({ coordinator }, ctx);
		},
	});
});
