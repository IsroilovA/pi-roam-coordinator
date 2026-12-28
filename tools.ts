// The agents' tools: the coordinator's for its threads (start, tell, look, read, stop, resolve) and a thread's one
// (note). Each is behind code mode in the Coordinator's namespace, only in the main conversation, and opens the
// Coordinator for its call as the agents; the server decides who may do what. What each answers, code mode shows from its
// schema.

import { bool, type Ctx, obj, opt, type PiRoamPrincipal, SessionId, str } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, type HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	Brief,
	type CoordinatorId,
	CoordinatorKind,
	Line,
	ReadFrom,
	Started,
	TEXT_MAX,
	Threads,
	ThreadWords,
} from "./contract.ts";
import { toolName } from "./tool-names.ts";

/** The Coordinator `coordinator` with Coordinate, for one call. */
const coordinating = (coordinator: CoordinatorId, ctx: Ctx<PiRoamPrincipal>) =>
	getThingWith(CoordinatorKind, coordinator, "coordinate", ctx);

/** The coordinator's tools over `coordinator`'s threads. */
export function coordinatorTools(coordinator: CoordinatorId): readonly HarnessTool[] {
	return [
		start(coordinator),
		tell(coordinator),
		look(coordinator),
		read(coordinator),
		stop(coordinator),
		resolve(coordinator),
	];
}

function start(coordinator: CoordinatorId) {
	return defineTool({
		name: toolName("start"),
		description:
			"Starts a thread on `brief`, which must hold everything it needs: it sees nothing of this conversation. Quote " +
			"the person where their wording matters. `title`: a short name for people. `worktree`: its own git worktree " +
			"and branch, for changing code in parallel with other threads. It starts from `base` (default `HEAD`), " +
			"committed work only. `model`: only if a person asked for one.",
		parameters: obj(Brief),
		structuredOutputSchema: Started,
		scope: "main",
		execute: async (args, _api, context) =>
			answered(await chord(async (ctx) => (await coordinating(coordinator, ctx)).start(args, ctx), context)),
	});
}

function tell(coordinator: CoordinatorId) {
	return defineTool({
		name: toolName("tell"),
		description:
			"Sends a thread a message, also an idle or resolved one. While it works, the message waits for the run to end, " +
			"or goes in right away with `steer: true`.",
		parameters: obj({ thread: SessionId, message: str({ min: 1, max: TEXT_MAX }), steer: opt(bool()) }),
		structuredOutputSchema: obj({}),
		scope: "main",
		execute: async (args, _api, context) => {
			await chord(async (ctx) => (await coordinating(coordinator, ctx)).tell(args, ctx), context);
			return answered({});
		},
	});
}

function look(coordinator: CoordinatorId) {
	return defineTool({
		name: toolName("look"),
		description:
			"All threads you can see: their state, where each says it stands, whether resolved, who started them, and how " +
			"many may work at once.",
		parameters: obj({}),
		structuredOutputSchema: Threads,
		scope: "main",
		replay: "safe",
		execute: async (_args, _api, context) =>
			answered(await chord(async (ctx) => (await coordinating(coordinator, ctx)).look({}, ctx), context)),
	});
}

function read(coordinator: CoordinatorId) {
	return defineTool({
		name: toolName("read"),
		description:
			"What was said in a thread, newest last. Without `after`, the latest messages; with it, those after that entry. " +
			"`entry` gives one message in full, `from` a character on.",
		parameters: obj({ thread: SessionId, ...ReadFrom }),
		structuredOutputSchema: ThreadWords,
		scope: "main",
		replay: "safe",
		execute: async (args, _api, context) =>
			answered(await chord(async (ctx) => (await coordinating(coordinator, ctx)).readThread(args, ctx), context)),
	});
}

function stop(coordinator: CoordinatorId) {
	return defineTool({
		name: toolName("stop"),
		description: "Stops a thread's current run. It keeps its context and can be told more.",
		parameters: obj({ thread: SessionId }),
		structuredOutputSchema: obj({ stopped: bool() }),
		scope: "main",
		execute: async (args, _api, context) =>
			answered(await chord(async (ctx) => (await coordinating(coordinator, ctx)).stop(args, ctx), context)),
	});
}

function resolve(coordinator: CoordinatorId) {
	return defineTool({
		name: toolName("resolve"),
		description: "Marks a thread done, which moves it out of people's way. `resolved: false` reopens it.",
		parameters: obj({ thread: SessionId, resolved: opt(bool()) }),
		structuredOutputSchema: obj({}),
		scope: "main",
		execute: async ({ thread, resolved }, _api, context) => {
			const args = { thread, resolved: resolved ?? true };
			await chord(async (ctx) => (await coordinating(coordinator, ctx)).setResolved(args, ctx), context);
			return answered({});
		},
	});
}

/** A thread's own line in the overview. */
export function noteTool(coordinator: CoordinatorId): HarnessTool {
	return defineTool({
		name: toolName("note"),
		description: "One short line on where your work stands, shown in the thread list. Your final answer replaces it.",
		parameters: obj({ line: Line }),
		structuredOutputSchema: obj({}),
		scope: "main",
		execute: async ({ line }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(CoordinatorKind, coordinator, "report", ctx)).note({ line }, ctx),
				context,
			);
			return answered({});
		},
	});
}
