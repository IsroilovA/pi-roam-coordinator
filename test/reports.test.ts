// How threads' work reaches the coordinator whatever happens in between (`reports.ts`): each run's report comes once,
// also when the plugin was off or applied while the thread worked, or the coordinator's session was archived or
// elsewhere; with what people said, whole. And what holds a start back, and what follows. One server per case.

import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	epochOf,
	type PiRoamPrincipal,
	Request,
	type SessionId,
	sleep,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, person, within } from "@earendil-works/pi-roam/v1/testing";
import { CoordinatedWorkspace, CoordinatorKind, FIRST_LIMIT } from "../contract.ts";
import { deliver, sweep } from "../reports.ts";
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
	notesOf,
	questionsFor,
	saidIn,
	say,
	script,
	sessionsIn,
	steering,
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

/** A sweep half a minute from now: what was said by now counts as told or missed. */
async function agedSweep(): Promise<void> {
	const now = Date.now;
	Date.now = () => now() + 31_000;
	try {
		await sweeping();
	} finally {
		Date.now = now;
	}
}

/** Waits until `test` holds. */
async function eventually(test: () => Promise<boolean>, what: string): Promise<void> {
	const end = Date.now() + 30_000;
	while (!(await test())) {
		if (Date.now() > end) throw new Error(`waited for ${what}`);
		await sleep(50, context);
	}
}

/** One sweep, as each minute has one. */
function sweeping(): Promise<void> {
	return world.t.host.root((ctx) => sweep(world.t.host, new Turns(), ctx), context);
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

/** Runs `fn` on the Coordinator of `tea` as the coordinator's agent. */
async function coordinatingAs<T>(
	{ session, coordinator }: Tea,
	fn: (ref: Awaited<ReturnType<typeof coordinateAt>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const client = await world.t.client({ kind: "worker", session }, context);
	return client.root(async (ctx) => fn(await coordinateAt(session, coordinator, ctx), ctx), context);
}

async function coordinateAt(workspace: SessionId, thing: Tea["coordinator"], ctx: Ctx<PiRoamPrincipal>) {
	return withTicks(await ctx.get(CoordinatorKind.contract, { workspace, thing }), "coordinate")!;
}

/** Gives thread `thread` more, as the coordinator's agent. */
async function tellAs(tea: Tea, thread: SessionId, message: string): Promise<void> {
	await coordinatingAs(tea, (ref, ctx) => ref.tell({ thread, message }, ctx));
}

/** Gives thread `thread` work as another session's agent would, whatever the coordinator's session does. */
function giveTo(thread: SessionId): Promise<void> {
	return world.t.host.root(async (ctx) => {
		const author = { kind: "agent", session: thread, name: "Someone" } as const;
		const control = await ctx.get(SessionControl, { session: thread });
		await control.send({ text: "Go on", author, requestId: "go-on" }, ctx);
	}, context);
}

/** How many reports wait to be delivered. */
function pending({ coordinator }: Tea): Promise<number> {
	return world.t.host.root(async (ctx) => {
		const { reports } = await ctx.get(CoordinatorStore, {});
		return (await reports.ofCoordinator.page({ coordinator }, 100, ctx)).items.length;
	}, context);
}

async function setPrivate(workspace: SessionId, isPrivate: boolean): Promise<void> {
	await as(world, world.owner, async (ctx) => {
		await withTicks(await ctx.get(Workspace, { workspace }), "share")!.setPrivate({ private: isPrivate }, ctx);
	});
}

/** Making a thousand sessions takes a while. */
const LARGE = { timeout: 180_000 };

describe("a report", () => {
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

	it("waits while its thread is Private, and comes once that is shared", async () => {
		const { tea, thread } = await atWork();
		await setPrivate(thread, true);
		await answeredBy(thread);
		await sweeping();
		assert.equal(await reportsHeard(tea), 0);
		await setPrivate(thread, false);
		await sweeping();
		await heardAt(tea);
	});

	it("is kept through a Stop of the coordinator it waited for", async () => {
		const threads = await modelAnswering(world, ["The note is written."]);
		const tea = await coordinatorAnswering(world, [callAnswer("bash", { command: "sleep 60" }), "Heard."]);
		await say(world, tea.session, "Work a while");
		await saidIn(world, tea.session, (text) => text.includes("sleep 60"), "the coordinator at work");
		const thread = await newSession(world, tea.place, "Green tea", { model: threads });
		await tellAs(tea, thread, "Write the note");
		await answeredBy(thread);
		await eventually(async () => (await pending(tea)) === 0, "the report handed over");
		await steering(world, world.owner, tea.session, ({ feed }, ctx) => withTicks(feed, "stop")!.abort(ctx));
		await say(world, tea.session, "Go on");
		const heard = await saidIn(world, tea.session, (text) => text.includes("assistant: Heard."), "the report");
		assert.match(heard, /The note is written\./);
	});

	it("goes nowhere else when the coordinator's session is moved between two of them", async () => {
		const model = await modelAnswering(world, ["The note is written."]);
		const tea = await coordinatorAnswering(world, ["Heard."]);
		const other = await makePlace(world, world.pi, CoordinatedWorkspace.name, "Elsewhere");
		const move = (from: WorkspaceId, to: WorkspaceId) =>
			moving(world, from, (at, ctx) => at.moveWorkspace({ workspace: tea.session, to }, ctx));
		await move(tea.place, other);
		for (const name of ["Green tea", "Black tea"]) {
			const thread = await newSession(world, tea.place, name, { model });
			await giveTo(thread);
			await answeredBy(thread);
		}
		await eventually(async () => (await pending(tea)) === 2, "both reports kept");
		await move(other, tea.place);
		await world.t.host.root(async (ctx) => {
			const store = await ctx.get(CoordinatorStore, {});
			// The store as it is, but the session is moved right after the first report went.
			const moved = new Proxy(store, {
				get: (target, name) =>
					name === "delivered"
						? async (...args: Parameters<typeof store.delivered>) => {
								await store.delivered(...args);
								await move(tea.place, other);
							}
						: Reflect.get(target, name),
			});
			await deliver({ store: moved, coordinator: tea.coordinator, turns: new Turns() }, ctx);
		}, context);
		assert.equal(await pending(tea), 1);
		assert.equal(await reportsHeard(tea), 1);
	});

	it("comes of each new thread while sweeps go over the workspace", async () => {
		const model = await modelAnswering(world, ["The note is written."]);
		const tea = await coordinatorAnswering(world, ["Heard."]);
		const archive = (archived: boolean) =>
			moving(world, tea.place, (at, ctx) => at.archiveWorkspace({ workspace: tea.session, archived }, ctx));
		await archive(true);
		let made = false;
		const sweeps = (async () => {
			while (!made) {
				await sweeping();
				await sleep(5, context);
			}
		})();
		try {
			for (const name of ["One", "Two", "Three", "Four"]) {
				const thread = await newSession(world, tea.place, name, { model });
				await giveTo(thread);
				await answeredBy(thread);
			}
			await eventually(async () => (await pending(tea)) === 4, "four reports kept");
		} finally {
			made = true;
			await sweeps;
		}
		assert.equal(await pending(tea), 4);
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
		await giveTo(thread);
		const heard = await saidIn(world, tea.session, (text) => text.includes("Heard."), "the report");
		assert.doesNotMatch(heard, /never delete/);
		const entry = Number(/__message with `entry: (\d+)`/.exec(heard)?.[1]);
		const { text } = await coordinatingAs(tea, (ref, ctx) => ref.message({ thread, entry }, ctx));
		assert.equal(text, long.slice(0, 50_000));
	});
});

describe("what happened unseen", () => {
	/** What the coordinator hears of it: when, and where to read it, and nothing of what was said. */
	const missedAt = async (tea: Tea) => {
		await agedSweep();
		const heard = await saidIn(world, tea.session, (text) => text.includes("did something unseen"), "the line");
		assert.match(
			heard,
			/Thread "Green tea" [^\n]*did something unseen\.\n\nWhat happened in this thread [^\n]*__read/,
		);
		await agedSweep();
		assert.equal((await saidIn(world, tea.session, () => true, "all")).split("did something unseen").length, 2);
		assert.equal(await reportsHeard(tea), 0);
		return heard;
	};

	it("is told in one line, not pieced together, when a run ended while the plugin was off", async () => {
		const { tea, thread } = await atWork();
		await switchPlugin(world, false);
		await answeredBy(thread);
		await switchPlugin(world, true);
		await missedAt(tea);
	});

	it("is told of the first work given to a thread a person made", async () => {
		const model = await modelAnswering(world, WORKING);
		const tea = await coordinatorAnswering(world, ["Heard."]);
		const thread = await newSession(world, tea.place, "Green tea", { model });
		await tellAs(tea, thread, "Write the note");
		await saidIn(world, thread, (text) => text.includes("sleep 3"), "the thread at work");
		await switchPlugin(world, false);
		await answeredBy(thread);
		await switchPlugin(world, true);
		await missedAt(tea);
	});

	it("never takes an answer to a person for the result of work that was stopped", async () => {
		const model = await modelAnswering(world, [callAnswer("bash", { command: "sleep 60" }), "x", "Only to you."]);
		const tea = await coordinatorAnswering(world, ["Heard."]);
		const thread = await newSession(world, tea.place, "Green tea", { model });
		await tellAs(tea, thread, "Write the note");
		await saidIn(world, thread, (text) => text.includes("sleep 60"), "the thread at work");
		await switchPlugin(world, false);
		await steering(world, world.owner, thread, ({ feed }, ctx) => withTicks(feed, "stop")!.abort(ctx));
		await say(world, thread, "Just tell me something");
		await saidIn(world, thread, (text) => /assistant: (x|Only)/.test(text), "the direct answer");
		await switchPlugin(world, true);
		assert.doesNotMatch(await missedAt(tea), /assistant: x|Only to you/);
	});

	it("is told at the next run already, before that run's report", async () => {
		const model = await modelAnswering(world, ["First.", "Unseen.", "The note is written."]);
		const tea = await coordinatorAnswering(world, ["Heard."]);
		const thread = await newSession(world, tea.place, "Green tea", { model });
		await say(world, thread, "Hello");
		await saidIn(world, thread, (text) => text.includes("First."), "the first answer");
		await switchPlugin(world, false);
		await say(world, thread, "Do not publish");
		await saidIn(world, thread, (text) => text.includes("Unseen."), "the unseen answer");
		await switchPlugin(world, true);
		await tellAs(tea, thread, "Write the note");
		const heard = await saidIn(world, tea.session, (text) => text.includes("The note is written."), "the report");
		assert.match(heard, /did something unseen[\s\S]*finished a run/);
		// It reads there what it missed.
		const after = Number(/`after: (\d+)`/.exec(heard)?.[1]);
		const { messages } = await coordinatingAs(tea, (ref, ctx) => ref.messages({ thread, after }, ctx));
		assert.deepEqual(
			messages.slice(0, 2).map(({ by, text }) => [by, text]),
			[
				["person Badlogic", "Do not publish"],
				["the thread", "Unseen."],
			],
		);
	});

	it("is told of a thread that worked elsewhere and came back", async () => {
		const model = await modelAnswering(world, ["First.", "The note is written."]);
		const tea = await coordinatorAnswering(world, ["Heard."]);
		const other = await makePlace(world, world.pi, CoordinatedWorkspace.name, "Elsewhere");
		const thread = await newSession(world, tea.place, "Green tea", { model });
		await say(world, thread, "Hello");
		await notesOf(world, world.owner, tea, ([note]) => note?.line === "First.", "its line");
		await moving(world, tea.place, (at, ctx) => at.moveWorkspace({ workspace: thread, to: other }, ctx));
		await say(world, thread, "Go on");
		await answeredBy(thread);
		await moving(world, other, (at, ctx) => at.moveWorkspace({ workspace: thread, to: tea.place }, ctx));
		await missedAt(tea);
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
		await setPrivate(thread, true);

		await say(world, tea.session, "Now black tea");
		await saidIn(world, tea.session, (text) => text.includes("No room."), "the refusal");
		const heard = await saidIn(world, tea.session, (text) => text.includes("Good to know."), "word of room");
		assert.match(heard, /as many threads work here[\s\S]*There is room for another thread now/);
		assert.doesNotMatch(heard, /The note is written/);
	});

	it("says why there is room when the thread that held it was stopped", async () => {
		const threads = await modelAnswering(world, [callAnswer("bash", { command: "sleep 60" })]);
		const tea = await coordinatorAnswering(world, [
			starting("Green tea", threads),
			"Started.",
			starting("Black tea", threads),
			"No room.",
			"Good to know.",
		]);
		await coordinating(world, world.owner, tea, (ref, ctx) =>
			withTicks(ref, "configure")!.setLimit({ limit: 1 }, ctx),
		);
		await say(world, tea.session, "Write about green tea");
		await saidIn(world, tea.session, (text) => text.includes("Started."), "the start");
		const thread = await threadNamed(tea, "Green tea");
		await say(world, tea.session, "Now black tea");
		await saidIn(world, tea.session, (text) => text.includes("No room."), "the refusal");
		await steering(world, world.owner, thread, ({ feed }, ctx) => withTicks(feed, "stop")!.abort(ctx));
		const heard = await saidIn(world, tea.session, (text) => text.includes("Good to know."), "word of room");
		assert.match(heard, /"Green tea" was stopped\. There is room for another thread now/);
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
