// The instructions of a coordinated workspace on a real server: they are Pi's own, made with it or proposed by its
// coordinator. A proposal is written only once someone who may change them approved it, as they said when it was made;
// the coordinator hears what came of it.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	Request,
	type RequestView,
	type SessionId,
	sleep,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type InstructionsId, InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { type PagePerson, person, TEST_MODEL_PROVIDER, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { changedLines } from "../changed-lines.ts";
import { CoordinatorKind } from "../contract.ts";
import { CoordinatorStore } from "../store.ts";
import {
	as,
	coordinatorAnswering,
	holding,
	installedServer,
	instructionsAt,
	listedFor,
	modelAnswering,
	newSession,
	overridden,
	pluginCopy,
	questionsFor,
	saidIn,
	say,
	script,
	sessionsIn,
	startOn,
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
	plugin = await pluginCopy();
	world = await worldOf(await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context));
});

afterEach(async () => {
	const { errors } = world.t;
	await world.t.close(context);
	await rm(plugin, { recursive: true, force: true });
	assert.deepEqual(errors, []);
});

/** A call proposing `change`; its receipt, or why it was refused, is what the coordinator reads. */
function proposing(change: object): string {
	return script(
		`return await ${TOOLS}propose(${JSON.stringify({ why: "Badlogic asked for it", ...change })}).catch((error) => error.message);`,
	);
}

/** A call proposing `text` in place of what instructions `id` hold. */
const replacing = (text: string, id: string) => proposing({ instructions: id, text });

/** Answers proposal `asked` as `who`: approved as it was asked, or declined. */
function answering(who: PagePerson, asked: RequestView, how: "approve" | "decline"): Promise<unknown> {
	return as(world, who, async (ctx) => {
		const ref = withTicks(await ctx.get(Request, { request: asked.request }), "respond")!;
		return how === "approve" ? ref.answer({ answer: asked.input }, ctx) : ref.decline({ why: "Not now" }, ctx);
	});
}

/** Waits until no change asked for is left to see to. */
function seenTo(): Promise<unknown> {
	return world.t.host.root(async (ctx) => {
		const { proposals } = await ctx.get(CoordinatorStore, {});
		while ((await proposals.all.page({}, 1, ctx)).items.length > 0) await sleep(50, ctx);
	}, context);
}

/** The texts of the instructions living at `place`, by name, once `test` holds of them. */
function textsAt(place: WorkspaceId, test: (texts: Readonly<Record<string, string>>) => boolean = () => true) {
	return instructionsAt(world, world.owner, place, test);
}

/** Has the coordinator of a new workspace answer `answers` to someone asking for a change. */
async function asked(answers: readonly string[]): Promise<{ readonly tea: Tea; readonly request: RequestView }> {
	const tea = await coordinatorAnswering(world, answers, { instructions: "Good tea.\nNo sugar." });
	await say(world, tea.session, "From now on, always name the leaves");
	const [request] = await questionsFor(world, world.owner);
	return { tea, request: request! };
}

/** The id of the instructions living at `place`. */
function idAt(place: WorkspaceId): Promise<InstructionsId> {
	return as(world, world.owner, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: place, kind: InstructionsKind.name, from: "here" });
		const { rows } = await until(things.list, (list) => list.rows.length > 0, within("the instructions", ctx));
		return idOf(InstructionsKind, rows[0]!)!;
	});
}

const NEW = { name: "Leaves", text: "Always name the leaves." };

describe("a coordinated workspace's instructions", () => {
	it("are made with it where given, for people to change, and read by the coordinator and its threads", async () => {
		const none = await coordinatorAnswering(world, ["Hi."]);
		assert.deepEqual(await textsAt(none.place), {});
		const tea = await coordinatorAnswering(world, ["Hi."], { instructions: " Good tea. " });
		assert.deepEqual(await textsAt(tea.place), { Instructions: "Good tea." });
		const thread = await newSession(world, tea.place, "Green tea");
		for (const session of [tea.session, thread])
			assert.deepEqual(await namesIn(session, world.owner), ["Instructions"]);
		// An ordinary thing there: deleted as any.
		await as(world, world.owner, async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: tea.place }), "move")!;
			await place.removeThing({ thing: await idAt(tea.place) }, ctx);
		});
		assert.deepEqual(await textsAt(tea.place, (texts) => Object.keys(texts).length === 0), {});
	});

	it("come down to a guest of one thread, who learns nothing else of the workspace", async () => {
		const tea = await coordinatorAnswering(world, ["Hi."], { instructions: "Good tea." });
		const thread = await newSession(world, tea.place, "Green tea");
		const guest = await person(world.t, { name: "Gil", in: [thread], role: "participant" }, context);
		assert.deepEqual(await namesIn(thread, guest), ["Instructions"]);
		const session = await holding(world, guest, CoordinatorKind, thread, tea.coordinator, (ref, ctx) =>
			until(withTicks(ref, "read")!.session, () => true, within("the coordinator's session", ctx)),
		);
		assert.equal(session, null);
	});

	it("are given by agents only where they are Admin", async () => {
		const make = (name: string, more: object) =>
			script(
				`return await tools.badlogic__coordinator__workspace__make(${JSON.stringify({ workspace: world.pi, name, ...more })}).catch((error) => error.message);`,
			);
		const given = { instructions: "Good tea" };
		await startOn(world, await modelAnswering(world, [make("Tea", given), "Refused.", make("Tea", given), "Made."]));
		const session = await newSession(world, world.pi, "Setup");
		const role = (role: "editor" | "admin") =>
			as(world, world.owner, async (ctx) => {
				const pi = withTicks(await ctx.get(Workspace, { workspace: world.pi }), "share")!;
				await pi.setRole({ party: { kind: "agent", session }, role }, ctx);
			});
		await role("editor");
		await say(world, session, "Set up a coordinator for good tea");
		assert.match(
			await saidIn(world, session, (text) => text.includes("Refused."), "the refusal"),
			/needs Admin there/,
		);
		assert.deepEqual(await listedFor(world, world.owner), []);
		await role("admin");
		await say(world, session, "Now you may");
		await saidIn(world, session, (text) => text.includes("Made."), "the answer");
		assert.deepEqual(await listedFor(world, world.owner), ["Root/Tea"]);
	});
});

describe("a proposed change", () => {
	it("is written once an Editor approves it, and starts no run of the coordinator's", async () => {
		const { tea, request } = await asked([proposing(NEW), "It waits for approval.", "Hello."]);
		assert.equal(request.conversation?.session, tea.session);
		await saidIn(world, tea.session, (text) => text.includes("It waits for approval."), "the coordinator's answer");
		assert.deepEqual(await textsAt(tea.place), { Instructions: "Good tea.\nNo sugar." }, "nothing yet");
		const ann = await person(world.t, { name: "Ann", in: [tea.place], role: "editor" }, context);
		// Someone who joined later isn't asked: the owner is.
		await assert.rejects(answering(ann, request, "approve"));
		await answering(world.owner, request, "approve");
		assert.deepEqual(await textsAt(tea.place, ({ Leaves }) => Leaves !== undefined), {
			Instructions: "Good tea.\nNo sugar.",
			Leaves: NEW.text,
		});
		await seenTo();
		// Nothing was said to it: what it reads next is a person's.
		await say(world, tea.session, "Hello");
		const said = await saidIn(world, tea.session, (text) => text.endsWith("Hello."), "its answer");
		assert.match(said, /It waits for approval\.\nuser: <sender [^\n]*>Hello\nsystem: \nassistant: Hello\.$/);
	});

	it("replaces the text it names, and nothing when declined", async () => {
		const tea = await coordinatorAnswering(world, [], { instructions: "Good tea.\nNo sugar." });
		const id = await idAt(tea.place);
		await answersNow(tea, [
			replacing("Good tea.\nHoney.", id),
			"Asked.",
			"Declined, then.",
			replacing("Good tea.\nMilk.", id),
			"Asked again.",
		]);
		await say(world, tea.session, "Honey from now on");
		const [first] = await questionsFor(world, world.owner);
		assert.deepEqual(first!.input, {
			workspace: tea.place,
			instructions: id,
			name: "Instructions",
			before: "Good tea.\nNo sugar.",
			text: "Good tea.\nHoney.",
		});
		await answering(world.owner, first!, "decline");
		const heard = await saidIn(world, tea.session, (text) => text.includes("Declined, then."), "the decline");
		assert.match(heard, / declined the proposed change .*nothing changed\. They say: Not now/);
		assert.deepEqual(await textsAt(tea.place), { Instructions: "Good tea.\nNo sugar." });
		await say(world, tea.session, "Milk, then");
		await answering(world.owner, (await questionsFor(world, world.owner))[0]!, "approve");
		assert.deepEqual(await textsAt(tea.place, ({ Instructions }) => Instructions?.includes("Milk") === true), {
			Instructions: "Good tea.\nMilk.",
		});
	});

	it("is no Participant's or Viewer's to approve", async () => {
		const tea = await coordinatorAnswering(world, [proposing(NEW), "Asked."]);
		const all = await Promise.all(
			(["viewer", "participant", "editor"] as const).map((role) =>
				person(world.t, { name: role, in: [tea.place], role }, context),
			),
		);
		const [viewer, participant, editor] = all as [PagePerson, PagePerson, PagePerson];
		await say(world, tea.session, "Always name the leaves", participant);
		const [request] = await questionsFor(world, editor);
		for (const who of [viewer, participant]) await assert.rejects(answering(who, request!, "approve"));
		assert.deepEqual(await textsAt(tea.place), {});
		await answering(editor, request!, "approve");
		assert.deepEqual(await textsAt(tea.place, ({ Leaves }) => Leaves !== undefined), { Leaves: NEW.text });
	});

	it("is not written for someone who may answer in the chat's session but change nothing in the workspace", async () => {
		const tea = await coordinatorAnswering(world, [proposing(NEW), "Asked.", "Then not."]);
		const guest = await person(world.t, { name: "Gil", in: [tea.session], role: "editor" }, context);
		await say(world, tea.session, "Always name the leaves", guest);
		const [request] = await questionsFor(world, guest);
		await answering(guest, request!, "approve");
		const heard = await saidIn(world, tea.session, (text) => text.includes("Then not."), "the refusal");
		assert.match(heard, /Gil approved .* not written: whoever approved it may not change them here/);
		assert.deepEqual(await textsAt(tea.place), {});
	});

	it("is refused when the instructions were changed or deleted meanwhile", async () => {
		const tea = await coordinatorAnswering(world, [], { instructions: "Good tea." });
		const id = await idAt(tea.place);
		await answersNow(tea, [
			replacing("Milk.", id),
			"Asked.",
			"Changed meanwhile.",
			replacing("Milk.", id),
			"Asked again.",
			"Gone meanwhile.",
		]);
		await say(world, tea.session, "Milk from now on");
		const [first] = await questionsFor(world, world.owner);
		await holding(world, world.owner, InstructionsKind, tea.place, id, (ref, ctx) =>
			withTicks(ref, "edit")!.set({ text: "Honey." }, ctx),
		);
		await answering(world.owner, first!, "approve");
		const changed = await saidIn(world, tea.session, (text) => text.includes("Changed meanwhile."), "the refusal");
		assert.match(changed, /not written: they were changed after it was proposed/);
		assert.deepEqual(await textsAt(tea.place), { Instructions: "Honey." });
		await say(world, tea.session, "Milk all the same");
		const [second] = await questionsFor(world, world.owner);
		await as(world, world.owner, async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: tea.place }), "move")!;
			await place.removeThing({ thing: id }, ctx);
		});
		await answering(world.owner, second!, "approve");
		const gone = await saidIn(world, tea.session, (text) => text.includes("Gone meanwhile."), "the refusal");
		assert.match(gone, /not written: they aren't here any more/);
		assert.deepEqual(await textsAt(tea.place), {});
	});

	it("is not even asked of instructions from above, nor by a thread", async () => {
		const above = await overridden(world, world.pi, InstructionsKind, "House rules", { text: "Be kind." });
		const typed = `return typeof ${TOOLS}propose;`;
		const tea = await coordinatorAnswering(world, [replacing("Be rude.", above), "It is not ours."]);
		await say(world, tea.session, "Change the house rules");
		const said = await saidIn(world, tea.session, (text) => text.includes("It is not ours."), "the refusal");
		assert.match(said, /are no instructions of this workspace/);
		assert.deepEqual(await textsAt(PI_WORKSPACE), { "House rules": "Be kind." });
		const model = await modelAnswering(world, [script(typed), "Looked."]);
		const thread = await newSession(world, tea.place, "Green tea", { model });
		await say(world, thread, "Can you?");
		assert.match(
			await saidIn(world, thread, (text) => text.includes("Looked."), "the look"),
			/propose does not exist/,
		);
		assert.equal((await sessionsIn(world, world.owner, tea.place, () => true, "both")).size, 2);
	});
});

it("is followed again once the plugin is back", async () => {
	const { t, plugin: folder } = await installedServer();
	const other = await worldOf(t);
	try {
		const tea = await coordinatorAnswering(other, [proposing(NEW), "Asked."]);
		await say(other, tea.session, "Always name the leaves");
		const [request] = await questionsFor(other, other.owner);
		await saidIn(other, tea.session, (text) => text.includes("Asked."), "the coordinator's answer");
		await switchPlugin(other, false);
		await switchPlugin(other, true);
		await as(other, other.owner, async (ctx) => {
			const ref = withTicks(await ctx.get(Request, { request: request!.request }), "respond")!;
			await ref.answer({ answer: request!.input }, ctx);
		});
		await instructionsAt(other, other.owner, tea.place, (texts) => texts.Leaves === NEW.text);
		assert.deepEqual(t.errors, []);
	} finally {
		await t.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});

/** Has `tea`'s coordinator answer `answers` from now on. */
async function answersNow(tea: Tea, answers: readonly string[]): Promise<void> {
	const model = await modelAnswering(world, answers);
	await steering(world, world.owner, tea.session, async ({ agent }, ctx) => {
		await withTicks(agent, "configure")!.setModel({ conversation: ROOT_MAIN, model }, ctx);
	});
}

/** The instructions `who` reads in session `session`, by name. */
async function namesIn(session: SessionId, who: PagePerson): Promise<readonly string[]> {
	return as(world, who, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: InstructionsKind.name, from: "" });
		const { rows } = await until(things.list, (list) => list.rows.length > 0, within("the instructions", ctx));
		for (const row of rows) {
			const at = { workspace: session, thing: idOf(InstructionsKind, row)! };
			assert.equal(withTicks(await ctx.get(InstructionsKind.contract, at), "read")!.text.value, "Good tea.");
		}
		return rows.map(({ name }) => name);
	});
}

it("shows a changed text line by line", () => {
	const shown = (before: string, after: string) =>
		changedLines(before, after).map(({ kind, text }) => `${{ same: " ", added: "+", removed: "-" }[kind]}${text}`);
	assert.deepEqual(shown("a\nb\nc", "a\nx\nc\nd"), [" a", "-b", "+x", " c", "+d"]);
	assert.deepEqual(shown("", "a"), ["+a"]);
	assert.deepEqual(shown("a", "a"), [" a"]);
});
