// The coordinator plugin on a session's worker: a part on the Coordinator of the workspace the session is in (the nearest
// one held, living right above the session). It gives the coordinator's own session the thread tools (`tools.ts`), any
// other session there the tool noting where it stands, each its prompt section (`prompts.ts`), and reports the end of
// each run of a thread's main conversation to the server (`report.ts`), which hands it to the coordinator.
//
// A session elsewhere (also one in a place below the Coordinator's) gets nothing of that, and so do subagents: they
// work for their session's main agent. Every session gets the make tool (`make-tool.ts`), so an agent sets one up for
// someone.

import { defineFacet, SessionRequests, sessionOf, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord, GenerationTask, hook, type PromptSection } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	getThingWith,
	type HarnessPart,
	type HeldThing,
	type SessionObjects,
	thingHarness,
	workspaceTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { CoordinatedWorkspace, CoordinatorKind } from "./contract.ts";
import { makeTool } from "./make-tool.ts";
import { coordinatorText, privateText, threadText } from "./prompts.ts";
import { reportOf } from "./report.ts";
import { coordinatorTools, noteTool } from "./tools.ts";

type HeldCoordinator = HeldThing<typeof CoordinatorKind>;

export default defineFacet((_host, self) => {
	workspaceTools(self, CoordinatedWorkspace, {
		description: "Coordinators: places where one conversation hands work to threads.",
		tools: ({ here }) => [makeTool(here)],
	});
	thingHarness(self, CoordinatorKind, (things, objects) => {
		const held = things.at(-1);
		return held === undefined || held.depth !== 1 ? {} : partOf(held, objects);
	});
});

/** What a session right below the Coordinator `held` gets, by its role there. */
function partOf(held: HeldCoordinator, objects: SessionObjects): HarnessPart {
	const session = withTicks(held.ref, "read")?.session;
	// Not read yet, or taken away: nothing until the grant gives it.
	if (session === undefined) return {};
	const role = roleOf(held, objects);
	// The coordinator's session is made after its thing: the role is known once it is recorded.
	const again = againWhen([session], (now) => now);
	switch (role) {
		case "none":
			return { again };
		case "coordinator":
			return {
				again,
				description: "The workspace's threads: start one for a piece of work, tell it more, look, stop, resolve.",
				tools: coordinatorTools(held.thing),
				prompt: [sectionOf(held, objects)],
				hooks: [reporting(held, objects)],
			};
		case "thread":
			return {
				again,
				description: "The workspace's coordinator: note in one line where your work stands.",
				tools: [noteTool(held.thing)],
				prompt: [sectionOf(held, objects)],
				hooks: [reporting(held, objects)],
			};
	}
}

/** Whether the session is the coordinator's own, one of its threads, or neither yet (`none`: no coordinator known). */
function roleOf({ ref }: HeldCoordinator, { here }: SessionObjects): "coordinator" | "thread" | "none" {
	const session = withTicks(ref, "read")?.session.value ?? null;
	if (session === null) return "none";
	return session === sessionOf(here.info.value.workspace) ? "coordinator" : "thread";
}

/** The main conversation's section: how the coordinator works, or what a thread is there. */
function sectionOf(held: HeldCoordinator, objects: SessionObjects): PromptSection {
	return {
		key: "coordinator",
		render: ({ conversationId }) => {
			if (!isMain(conversationId, objects)) return undefined;
			const read = withTicks(held.ref, "read");
			if (read === undefined) return undefined;
			const facts = { goal: read.goal.value, limit: read.limit.value };
			const info = objects.here.info.value;
			switch (roleOf(held, objects)) {
				case "none":
					return undefined;
				case "coordinator":
					return coordinatorText(facts);
				case "thread":
					return info.present && info.private ? privateText(facts) : threadText(facts);
			}
		},
	};
}

/** Tells the server how each run of the session's main conversation ended. */
function reporting(held: HeldCoordinator, objects: SessionObjects) {
	return hook(GenerationTask, {
		onRunEnd: async (end, api, context) => {
			if (!isMain(api.conversationId, objects)) return;
			const { startedAt, ...report } = await reportOf(end, api, context);
			const session = sessionOf(objects.here.info.value.workspace);
			await chord(async (ctx) => {
				const open = await (await ctx.get(SessionRequests, { session })).page({ closed: false, limit: 100 }, ctx);
				// One raised before this run was not what it ended with.
				const asked = open.rows.some(({ raisedAt }) => raisedAt >= startedAt);
				const args = { ...report, asking: open.rows.length > 0, asked };
				await (await getThingWith(CoordinatorKind, held.thing, "report", ctx)).reported(args, ctx);
			}, context);
		},
	});
}

/** Whether `conversation` is the session's main one: a subagent works for its session, never for the coordinator. */
function isMain(conversation: Parameters<typeof conversationKey>[0], { agent }: SessionObjects): boolean {
	return agent.main.value === conversationKey(conversation);
}
