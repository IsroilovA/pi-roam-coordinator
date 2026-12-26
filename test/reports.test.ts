// How threads' work reaches the coordinator whatever happens in between (`reports.ts`): each run's report comes once,
// also when the plugin was off or applied while the thread worked, or the coordinator's session was archived or
// elsewhere; with what people said, whole. And what holds a start back, and what follows. One server per case.

import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	epochOf,
	Request,
	type SessionId,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, person, within } from "@earendil-works/pi-roam/v1/testing";
import { CoordinatedWorkspace, CoordinatorKind, FIRST_LIMIT } from "../contract.ts";
import { sweep } from "../reports.ts";
import { ownOf, sessionsAt } from "../standing.ts";
import { CoordinatorStore } from "../store.ts";
import { Turns } from "../turns.ts";
import {
	as,
	coordinating,
	coordinatorAnswering,
	installedServer,
	makePlace,
	modelAnswering,
	moving,
	newSession,
	questionsFor,
	saidIn,
	say,
	script,
	sessionsIn,
	switchPlugin,
	type Tea,
	TOOLS,
	type World,
	worldOf,
} from "./world.ts";

let world: World;
let plugin: string;

beforeEach(async () => {
	const installed = await installedServer();
	plugin = installed.plugin;
	world = await worldOf(installed.t);
});

afterEach(async () => {
	const { errors } = world.t;
	await world.t.close(context);
	assert.deepEqual(errors, []);
});

/** A script starting a thread `title` on `model` with `brief`, answering its id or why not. */
function starting(title: string, model: ModelChoice): string {
	const args = `{ title: ${JSON.stringify(title)}, brief: 'Write the note.', model: ${JSON.stringify(model)} }`;
	return script(`try { return await ${TOOLS}start(${args}); } catch (error) { return error.message; }`);
}

/** The session named `name` at `tea`, once it is there. */
async function threadNamed(tea: Tea, name: string): Promise<SessionId> {
	const sessions = await sessionsIn(world, world.owner, tea.place, (names) => names.includes(name), name);
	return sessions.get(name)!;
}

/** One sweep, as each minute has one. */
function sweeping(): Promise<void> {
	return world.t.host.root((ctx) => sweep(new Turns(), ctx), context);
}

/** How many reports of a finished run the coordinator has read. */
async function reportsHeard(tea: Tea): Promise<number> {
	return (await saidIn(world, tea.session, () => true, "the conversation")).split("finished a run").length - 1;
}

/** A thread that works for three seconds, long enough for something to happen meanwhile, then answers. */
const WORKING = [callAnswer("bash", { command: "sleep 3" }), "The note is written."];

/** The workspace with its thread "Green tea" at work. */
async function atWork(): Promise<{ readonly tea: Tea; readonly thread: SessionId }> {
	const threads = await modelAnswering(world, WORKING);
	const tea = await coordinatorAnswering(world, [starting("Green tea", threads), "Started.", "Heard."]);
	await say(world, tea.session, "Write a note");
	await saidIn(world, tea.session, (text) => text.includes("Started."), "the start");
	const thread = await threadNamed(tea, "Green tea");
	await saidIn(world, thread, (text) => text.includes("sleep 3"), "the thread at work");
	return { tea, thread };
}

/** Waits for the thread's answer. */
async function answeredBy(thread: SessionId): Promise<void> {
	await saidIn(world, thread, (text) => text.includes("assistant: The note is written."), "its answer");
}

/** Waits until the coordinator heard the thread's answer. */
async function heardAt(tea: Tea): Promise<void> {
	const heard = await saidIn(world, tea.session, (text) => text.includes("assistant: Heard."), "the report");
	assert.match(heard, /Thread "Green tea" [^\n]*finished a run\.\n\nThe note is written\./);
}

/** Gives thread `thread` more, as the coordinator's agent. */
async function tellAs({ session, coordinator }: Tea, thread: SessionId, message: string): Promise<void> {
	const client = await world.t.client({ kind: "worker", session }, context);
	await client.root(async (ctx) => {
		const ref = await ctx.get(CoordinatorKind.contract, { workspace: session, thing: coordinator });
		await withTicks(ref, "coordinate")!.tell({ thread, message }, ctx);
	}, context);
}

/** Making a thousand sessions takes a while. */
const LARGE = { timeout: 180_000 };

describe("a report", () => {
	it("comes once of a run that ended while the plugin was off", async () => {
		const { tea, thread } = await atWork();
		await switchPlugin(world, false);
		await answeredBy(thread);
		assert.equal(await reportsHeard(tea), 0);
		await switchPlugin(world, true);
		await heardAt(tea);
		await switchPlugin(world, false);
		await switchPlugin(world, true);
		await sweeping();
		assert.equal(await reportsHeard(tea), 1);
	});

	it("comes once of a run the plugin was applied in", async () => {
		const { tea, thread } = await atWork();
		for (const file of ["worker.ts", "server.ts"]) await appendFile(join(plugin, file), "\n// Changed.\n");
		await world.t.apply(context);
		await answeredBy(thread);
		await heardAt(tea);
		await sweeping();
		assert.equal(await reportsHeard(tea), 1);
	});

	it("waits for a coordinator's session that was archived", async () => {
		const { tea, thread } = await atWork();
		const archive = (archived: boolean) =>
			moving(world, tea.place, (at, ctx) => at.archiveWorkspace({ workspace: tea.session, archived }, ctx));
		await archive(true);
		await answeredBy(thread);
		await sweeping();
		await archive(false);
		await sweeping();
		await heardAt(tea);
		assert.equal(await reportsHeard(tea), 1);
	});

	it("goes to no session outside the workspace: it waits until the coordinator's is back", async () => {
		const { tea, thread } = await atWork();
		const other = await makePlace(world, world.pi, CoordinatedWorkspace.name, "Elsewhere");
		await moving(world, tea.place, (at, ctx) => at.moveWorkspace({ workspace: tea.session, to: other }, ctx));
		await answeredBy(thread);
		await sweeping();
		assert.equal(await reportsHeard(tea), 0);
		await moving(world, other, (at, ctx) => at.moveWorkspace({ workspace: tea.session, to: tea.place }, ctx));
		await sweeping();
		await heardAt(tea);
	});

	it("comes of each of two messages, one queued behind the other's run", async () => {
		const threads = await modelAnswering(world, [WORKING[0]!, "First done.", "Second done."]);
		const tea = await coordinatorAnswering(world, ["Heard one.", "Heard two."]);
		const thread = await newSession(world, tea.place, "Green tea", { model: threads });
		await tellAs(tea, thread, "Do the first");
		await saidIn(world, thread, (text) => text.includes("sleep 3"), "the thread at work");
		await tellAs(tea, thread, "Do the second");
		const heard = await saidIn(world, tea.session, (text) => text.includes("Second done."), "the second report");
		assert.match(heard, /First done\./);
	});

	it("carries the whole question a person answered, however long", async () => {
		const question = `May I delete ${"this and ".repeat(100)}that?`;
		const ask = `return await tools.pi__things__workspace__ask({ question: ${JSON.stringify(question)}, choices: ['Yes', 'No'] });`;
		const tea = await coordinatorAnswering(world, ["Heard."]);
		const model = await modelAnswering(world, [script(ask), "I asked.", "Deleted."]);
		const thread = await newSession(world, tea.place, "Green tea", { model });
		await say(world, thread, "Clean up");
		const [asked] = await questionsFor(world, world.owner);
		await as(world, world.owner, async (ctx) => {
			const ref = withTicks(await ctx.get(Request, { request: asked!.request }), "respond")!;
			await ref.answer({ answer: { text: "Yes" } }, ctx);
		});
		const heard = await saidIn(world, tea.session, (text) => text.includes("Heard."), "the report");
		assert.ok(heard.includes(`answered the thread's question "${question} [Yes / No]": Yes`), heard.slice(-3_000));
	});

	it("says how to read a person's message too long to repeat, and the coordinator reads it whole", async () => {
		const long = `Start ${"of a long list ".repeat(2_000)}but never delete anything ${"of a long list ".repeat(2_000)}end`;
		const tea = await coordinatorAnswering(world, ["Heard."]);
		const model = await modelAnswering(world, ["Read."]);
		const thread = await newSession(world, tea.place, "Green tea", { model });
		await say(world, thread, long);
		// Work of an agent's makes the run worth a report; the person's words come along.
		await world.t.host.root(async (ctx) => {
			await (await ctx.get(SessionControl, { session: thread })).send(
				{ text: "Go on", author: { kind: "agent", session: tea.session, name: "Coordinator" }, requestId: "go-on" },
				ctx,
			);
		}, context);
		const heard = await saidIn(world, tea.session, (text) => text.includes("Heard."), "the report");
		assert.doesNotMatch(heard, /never delete/);
		const entry = Number(/__read with entry (\d+)/.exec(heard)?.[1]);
		const client = await world.t.client({ kind: "worker", session: tea.session }, context);
		const { text } = await client.root(async (ctx) => {
			const ref = await ctx.get(CoordinatorKind.contract, { workspace: tea.session, thing: tea.coordinator });
			return withTicks(ref, "coordinate")!.message({ thread, entry }, ctx);
		}, context);
		assert.equal(text.slice(0, 50_000), long.slice(0, 50_000));
	});
});

describe("the limit", () => {
	it("counts a thread it started that someone made Private, and says when there is room", async () => {
		const threads = await modelAnswering(world, [callAnswer("bash", { command: "sleep 8" }), "The note is written."]);
		const other = await modelAnswering(world, ["Other done."]);
		const tea = await coordinatorAnswering(world, [
			starting("Green tea", threads),
			"Started.",
			starting("Black tea", other),
			"No room.",
			"Good to know.",
		]);
		await coordinating(world, world.owner, tea, (ref, ctx) =>
			withTicks(ref, "configure")!.setLimit({ limit: 1 }, ctx),
		);
		await say(world, tea.session, "Write about green tea");
		await saidIn(world, tea.session, (text) => text.includes("Started."), "the start");
		const thread = await threadNamed(tea, "Green tea");
		await as(world, world.owner, async (ctx) => {
			await withTicks(await ctx.get(Workspace, { workspace: thread }), "share")!.setPrivate({ private: true }, ctx);
		});
		await say(world, tea.session, "Now black tea");
		await saidIn(world, tea.session, (text) => text.includes("No room."), "the refusal");
		const heard = await saidIn(world, tea.session, (text) => text.includes("Good to know."), "word of room");
		assert.match(heard, /as many threads work here[\s\S]*There is room for another thread now/);
		assert.doesNotMatch(heard, /The note is written/);
	});

	it("counts a thread whose own agent is done while a subagent of its still works", async () => {
		const helper = await modelAnswering(world, [callAnswer("bash", { command: "sleep 9" }), "Helped."]);
		const spawn = `return await tools.pi__subagents__tools__spawn({ name: 'helper', task: 'Help', model: ${JSON.stringify(helper)} });`;
		const threads = await modelAnswering(world, [script(spawn), "The helper is at it.", "The note is written."]);
		const other = await modelAnswering(world, ["Other done."]);
		const tea = await coordinatorAnswering(world, [
			starting("Green tea", threads),
			"Started.",
			"Heard.",
			starting("Black tea", other),
			"No room.",
			"Heard the end.",
		]);
		await coordinating(world, world.owner, tea, (ref, ctx) =>
			withTicks(ref, "configure")!.setLimit({ limit: 1 }, ctx),
		);
		await say(world, tea.session, "Write about green tea");
		await saidIn(world, tea.session, (text) => text.includes("assistant: Heard."), "the first run's report");
		await say(world, tea.session, "Now black tea");
		const refused = await saidIn(world, tea.session, (text) => text.includes("No room."), "the refusal");
		assert.match(refused, /as many threads work here/);
		assert.doesNotMatch(refused, /The note is written/);
		await saidIn(world, tea.session, (text) => text.includes("assistant: Heard the end."), "the last report");
	});
});

describe("a workspace with a thousand threads", () => {
	it("is looked after in a moment, no quiet thread woken, and a report still comes at once", LARGE, async () => {
		const tea = await coordinatorAnswering(world, ["Heard."]);
		await manyThreads(tea, 1_000);
		const before = Object.keys(await world.t.workers(context)).length;
		const took: number[] = [];
		for (let round = 0; round < 3; round += 1) {
			const from = performance.now();
			await sweeping();
			took.push(Math.round(performance.now() - from));
		}
		assert.equal(Object.keys(await world.t.workers(context)).length, before);
		assert.ok(Math.min(...took) < 1_000, took.join(", "));
		const model = await modelAnswering(world, ["The note is written."]);
		const thread = await newSession(world, tea.place, "Green tea", { model });
		await tellAs(tea, thread, "Write the note");
		await heardAt(tea);
	});
});

/** Threads with an earlier run each, all quiet: every tenth archived. */
async function manyThreads({ place, coordinator }: Tea, count: number): Promise<void> {
	const made: SessionId[] = [];
	for (let at = 0; at < count; at += 50)
		made.push(
			...(await Promise.all(Array.from({ length: 50 }, (_, i) => newSession(world, place, `Tea ${at + i}`)))),
		);
	await moving(world, place, async (ref, ctx) => {
		for (const [at, workspace] of made.entries())
			if (at % 10 === 0) await ref.archiveWorkspace({ workspace, archived: true }, ctx);
	});
	await world.t.host.root(async (ctx) => {
		const store = await ctx.get(CoordinatorStore, {});
		const own = await ownOf({ store, coordinator, turns: new Turns() }, ctx);
		const touchedAt = new Map((await sessionsAt(own, ctx)).map((live) => [live.session, live.touchedAt]));
		for (const session of made) {
			const row = { line: "Done", taken: 1, touchedAt: touchedAt.get(session) ?? epochOf(1) };
			await store.setThread({ coordinator, session, ...row }, ctx);
		}
	}, context);
}

describe("the coordinator's session", () => {
	it("is made anew when it was deleted for good while the plugin was off", async () => {
		const tea = await coordinatorAnswering(world, ["Hi."]);
		await switchPlugin(world, false);
		await moving(world, tea.place, (at, ctx) => at.removeWorkspace({ workspace: tea.session }, ctx));
		await switchPlugin(world, true);
		const next = await coordinating(world, world.owner, tea, (ref, ctx) =>
			until(
				withTicks(ref, "read")!.session,
				(id) => id !== null && id !== tea.session,
				within("a new session", ctx),
			),
		);
		await say(world, next!, "Hello");
		await saidIn(world, next!, (text) => text.includes("Hi."), "its answer");
	});
});

it("tells a guest of one thread neither what the work is for nor how much of it there may be", async () => {
	const tea = await coordinatorAnswering(world, ["Hi."], { goal: "Secret tea" });
	const thread = await newSession(world, tea.place, "Green tea");
	const guest = await person(world.t, { name: "Gil", in: [thread], role: "participant" }, context);
	const member = await person(world.t, { name: "Ann", in: [tea.place], role: "viewer" }, context);
	const goalOf = (who: typeof guest) =>
		as(world, who, async (ctx) => {
			const ref = withTicks(
				await ctx.get(CoordinatorKind.contract, { workspace: thread, thing: tea.coordinator }),
				"read",
			)!;
			const goal = await until(ref.goal, () => true, within("the goal", ctx));
			const limit = await until(ref.limit, () => true, within("the limit", ctx));
			return { goal, limit };
		});
	assert.deepEqual(await goalOf(guest), { goal: null, limit: null });
	assert.deepEqual(await goalOf(member), { goal: "Secret tea", limit: FIRST_LIMIT });
});
