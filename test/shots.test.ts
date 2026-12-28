// The coordinator in Coding, in a browser on a real server with faux models, at desktop and phone width: a coordinator with threads that
// ask, work, are done and resolved. What a person does there goes through the page: a question answered in the overview,
// a thread opened, written to and resolved, and Back from each step. With `COORDINATOR_SHOTS` naming a folder it leaves
// screenshots there. Runs only with `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	MyMarks,
	type SessionId,
	type ViewId,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Browser,
	callAnswer,
	DESKTOP,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	person,
	TEST_MODEL_PROVIDER,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import {
	as,
	coordinating,
	coordinatorAnswering,
	modelAnswering,
	newSession,
	notesOf,
	pluginCopy,
	questionsFor,
	saidIn,
	say,
	script,
	sessionsIn,
	type Tea,
	TOOLS,
	type World,
	worldOf,
} from "./world.ts";

const SHOTS = process.env.COORDINATOR_SHOTS;

const BROWSER = { timeout: 60_000, skip: process.env.CHROMIUM_BIN === undefined ? "no CHROMIUM_BIN" : false };

let plugin: string;
let page: OpenedPage;

beforeEach(async () => {
	plugin = await pluginCopy();
});

afterEach(async () => {
	const { errors } = page.browser;
	await page.close(context);
	await rm(plugin, { recursive: true, force: true });
	assert.deepEqual(errors, []);
});

/** Opens a page as the owner at `viewport`, in `colorScheme`; the world of its server. */
async function opened(viewport: Viewport, colorScheme: "light" | "dark" = "light", more: readonly string[] = []) {
	page = await openPage(
		{ plugins: [plugin, TEST_MODEL_PROVIDER, ...more], as: machineOwner, viewport, colorScheme },
		context,
	);
	return worldOf(page.server);
}

const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A coordinator whose threads ask, work, are done and resolved. */
async function busy(world: World): Promise<Tea & { readonly black: SessionId; readonly green: SessionId }> {
	const green = await modelAnswering(world, [
		script(
			"return await tools.pi__markdown_documents__document__make({ name: 'Green tea', markdown: '# Green tea\\n\\nHeat water to 70-80 °C. Use 2-3 g of leaves per cup. Steep for 2-3 minutes.' });",
		),
		"The green tea note is written, with the three lines.\n\nIt is the document **Green tea**.",
		"Lemon is in the note now.",
	]);
	const black = await modelAnswering(world, [
		script(
			"return await tools.pi__things__workspace__ask({ question: 'Which black tea strength do you prefer?', choices: ['Light (recommended)', 'Strong'], why: 'The note names one amount of leaves.' });",
		),
		"I asked how strong it should be.",
		"The black tea note is written: 2 g, three minutes.",
	]);
	const slow = await modelAnswering(world, [callAnswer("bash", { command: "sleep 240" })]);
	const start = (title: string, brief: string, model: object) =>
		`${TOOLS}start({ title: '${title}', brief: '${brief}', words: 'Notes on green and black tea, and check the shop prices', model: ${JSON.stringify(model)} })`;
	const tea = await coordinatorAnswering(
		world,
		[
			script(
				`return await Promise.all([${start("Write the green tea note", "Write it", green)}, ` +
					`${start("Write the black tea note", "Ask how strong, then write it", black)}, ` +
					`${start("Compare the shop prices", "Compare them", slow)}]);`,
			),
			"Three threads are on it: the green tea note, the black tea note and the shop prices. The black tea one will ask you how strong you like it.",
			"The green tea note is done: the document **Green tea** has the three lines. The black tea note waits for your answer beside this chat.",
		],
		{ goal: "Short brewing notes for the kitchen wall, one per tea" },
	);
	const old = await newSession(world, tea.place, "Pick a font for the wall", {
		model: await modelAnswering(world, ["Set in the serif you liked."]),
	});
	await say(world, old, "Pick a font");
	await notesOf(world, world.owner, tea, ([note]) => (note?.line ?? "") !== "", "the old thread");
	await coordinating(world, world.owner, tea, (ref, ctx) =>
		withTicks(ref, "mark")!.setResolved({ thread: old, resolved: true }, ctx),
	);
	// Read: a resolved thread nobody looked into yet still counts as new.
	await as(world, world.owner, async (ctx) => {
		const marks = await ctx.get(MyMarks, {});
		await marks.set({ workspace: old, row: old, mark: ReadAt.name, value: Date.now() }, ctx);
	});
	await say(world, tea.session, "Notes on green and black tea, and check the shop prices");
	await questionsFor(world, world.owner);
	await saidIn(world, tea.session, (text) => text.includes("The green tea note is done"), "the report");
	const sessions = await sessionsIn(world, world.owner, tea.place, (names) => names.length === 5, "the threads");
	return {
		...tea,
		black: sessions.get("Write the black tea note")!,
		green: sessions.get("Write the green tea note")!,
	};
}

describe("the view", () => {
	it("answers a question in the overview, opens, steers and resolves a thread, and goes Back", BROWSER, async () => {
		const world = await opened(DESKTOP);
		const tea = await busy(world);
		const b = page.browser;
		await page.open(`/at/w/${tea.place}`);
		await b.wait(shown(`[data-coordinator-group="waiting"] [data-coordinator-request]`));
		await b.wait(shown(`[data-transcript-session="${tea.session}"]`));
		await b.wait(`document.querySelector("[data-coordinator-waiting]")?.dataset.coordinatorWaiting === "1"`);
		await b.settled("[data-coordinator-request]");
		await b.wait(shown(`[data-coordinator-report="${tea.green}"] [data-coordinator-made]`));
		await shot(b, "1-desktop");
		const groups = await b.evaluate<string[]>(
			`[...document.querySelectorAll("[data-coordinator-group]")].map((group) => group.dataset.coordinatorGroup)`,
		);
		assert.deepEqual(groups, ["waiting", "working", "unread", "resolved"]);

		await b.evaluate(
			`[...document.querySelectorAll("[data-coordinator-request] [role=radio], [data-coordinator-request] input[type=radio]")][0].click()`,
		);
		await b.click("[data-coordinator-request] button[type=submit]");
		await saidIn(world, tea.black, (text) => text.includes("2 g, three minutes"), "the answer taken up");
		await b.wait(`document.querySelector("[data-coordinator-waiting]") === null`);

		await b.click(`[data-coordinator-thread-row="${tea.green}"] a`);
		await b.wait(shown(`[data-coordinator-thread="${tea.green}"] [data-composer]`));
		await b.settled(`[data-coordinator-thread="${tea.green}"]`);
		await shot(b, "2-desktop-thread");
		await b.type(
			`[data-coordinator-thread="${tea.green}"] [data-composer] [contenteditable], [data-coordinator-thread="${tea.green}"] textarea`,
			"Add lemon",
		);
		await b.enter();
		await saidIn(world, tea.green, (text) => text.includes("Lemon is in the note now."), "the thread's answer");
		await b.click("[data-coordinator-resolve]");
		await b.wait(`document.querySelector("[data-coordinator-resolve]")?.dataset.coordinatorResolve === "resolved"`);
		await b.click("[data-coordinator-close]");
		await b.wait(shown("[data-coordinator-overview]"));
		await b.click("[data-coordinator-fold]");
		await b.wait(shown(`[data-coordinator-group="resolved"] [data-coordinator-thread-row="${tea.green}"]`));
		await shot(b, "3-desktop-resolved");

		await b.click(`[data-coordinator-tab="context"]`);
		await b.wait(shown("[data-coordinator-result]"));
		await shot(b, "4-desktop-context");
		await b.click("[data-coordinator-result]");
		await b.wait(`document.body.textContent.includes("Steep for 2-3 minutes")`);
		await shot(b, "5-desktop-document");
		await b.back();
		await b.wait(shown("[data-coordinator-result]"));

		await b.click("[data-coordinator-new]");
		await b.wait(shown(`[data-coordinator-screen] textarea, [data-coordinator-screen] [contenteditable]`));
		await shot(b, "6-desktop-new");
		await b.back();
		await b.click("[data-coordinator-set-up]");
		await b.wait(shown(`[data-coding-place-settings="${tea.place}"]`));
		await b.settled("[data-coding-place-settings]");
		await shot(b, "7-desktop-settings");
		await b.back();
		await b.wait(shown("[data-coordinator-result]"));
	});

	it("is three tabs on a phone, a thread filling the screen", BROWSER, async () => {
		const world = await opened(PHONE);
		const tea = await busy(world);
		const b = page.browser;
		await page.open(`/at/w/${tea.place}`);
		await b.wait(shown(`[data-transcript-session="${tea.session}"] [data-composer]`));
		await b.wait(`document.querySelector("[data-coordinator-waiting]")?.dataset.coordinatorWaiting === "1"`);
		await b.settled("[data-composer]");
		await shot(b, "11-phone-chat");
		await b.click(`[data-coordinator-tab="threads"]`);
		await b.wait(shown("[data-coordinator-request]"));
		await b.settled("[data-coordinator-request]");
		await shot(b, "12-phone-threads");
		await b.click(`[data-coordinator-thread-row="${tea.green}"] a`);
		await b.wait(shown(`[data-coordinator-thread="${tea.green}"] [data-composer]`));
		await b.settled("[data-composer]");
		assert.equal(await b.evaluate(`document.querySelector("[data-coordinator-tab]") === null`), true);
		await shot(b, "13-phone-thread");
		await b.back();
		await b.wait(shown("[data-coordinator-request]"));
		await b.click(`[data-coordinator-tab="context"]`);
		await b.wait(shown("[data-coordinator-result]"));
		await shot(b, "14-phone-context");
	});

	it(
		"stands beside the sidebar, which says what waits; a thread opens beside the chat or, from there, whole",
		BROWSER,
		async () => {
			const world = await opened(DESKTOP, "dark");
			const tea = await busy(world);
			const b = page.browser;
			await page.open(`/at/w/${tea.place}`);
			await b.wait(shown(`[data-coding-row="${tea.place}"]`));
			await b.wait(shown(`[data-coordinator-row-waits="1"]`));
			await b.wait(shown("[data-coordinator-request]"));
			await b.settled("[data-coordinator-request]");
			await shot(b, "21-sidebar-dark");
			// A report's thread opens beside the chat it stands in, and so does what it made.
			await b.click(`[data-coordinator-report="${tea.green}"] a`);
			await b.wait(shown(`[data-coordinator-thread="${tea.green}"] [data-composer]`));
			assert.equal(await b.evaluate(shown(`[data-transcript-session="${tea.session}"]`)), true);
			await b.click("[data-coordinator-made]");
			await b.wait(
				`document.querySelector("[data-coordinator-screen]").textContent.includes("Steep for 2-3 minutes")`,
			);
			await b.back();
			await b.wait(shown(`[data-coordinator-thread="${tea.green}"]`));
			await b.click("[data-coordinator-whole]");
			await b.wait(shown(`[data-coding-session="${tea.green}"] [data-composer]`));
			await b.wait(`document.querySelector("[data-coordinator-screen]") === null`);
			await shot(b, "22-thread-whole-dark");
			await b.back();
			await b.wait(shown(`[data-coordinator-thread="${tea.green}"]`));
			// The coordinator's own session is the chat here, wherever a link to it comes from.
			await page.open(`/at/w/${tea.session}`);
			await b.wait(shown(`[data-coordinator-screen="${tea.place}"] [data-transcript-session="${tea.session}"]`));
		},
	);

	it("keeps the width someone dragged, and takes it back on a double click", BROWSER, async () => {
		const world = await opened(DESKTOP);
		const tea = await coordinatorAnswering(world, ["Hi."], { goal: "Short brewing notes" });
		const b = page.browser;
		const line = `document.querySelector("[data-coordinator-divider]")`;
		const at = () => b.evaluate<number>(`Math.round(${line}.getBoundingClientRect().left)`);
		const mouse = (type: string, x: number, clickCount = 1) =>
			b.call("Input.dispatchMouseEvent", { type, x, y: 400, button: "left", buttons: 1, clickCount });
		await page.open(`/at/w/${tea.place}`);
		await b.wait(shown("[data-coordinator-screen] [data-composer]"));
		await b.wait(shown("[data-coordinator-first]"));
		await shot(b, "23-new");
		const first = await at();
		await mouse("mousePressed", first);
		await mouse("mouseMoved", first - 60);
		await mouse("mouseReleased", first - 60);
		assert.ok(Math.abs((await at()) - (first - 60)) <= 1);
		await page.open(`/at/w/${tea.place}`);
		await b.wait(shown("[data-coordinator-divider]"));
		assert.ok(Math.abs((await at()) - (first - 60)) <= 1, "kept");
		// Neither side gets smaller than it can be read in.
		await mouse("mousePressed", await at());
		await mouse("mouseMoved", 0);
		await mouse("mouseReleased", 0);
		const least = await b.evaluate<number>(`${line}.previousElementSibling.getBoundingClientRect().width`);
		assert.ok(least >= 318, String(least));
		await b.evaluate(`${line}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
		await b.wait(`Math.abs(${line}.getBoundingClientRect().left - ${first}) <= 1`);
	});

	it("is tabs beside the sidebar where both don't fit", BROWSER, async () => {
		const world = await opened({ ...DESKTOP, width: 1000 });
		const tea = await busy(world);
		const b = page.browser;
		await page.open(`/at/w/${tea.place}/-/~threads?app=pi.coding.app`);
		await b.wait(shown(`[data-coordinator-tab="chat"]`));
		await b.wait(shown("[data-coordinator-request]"));
		assert.equal(await b.evaluate(`document.querySelector("[data-coordinator-divider]") === null`), true);
		await b.settled("[data-coordinator-request]");
		await shot(b, "24-small-window");
	});

	it("shows one made to open in the app there was before", BROWSER, async () => {
		const world = await opened(DESKTOP);
		const tea = await coordinatorAnswering(world, ["Hi."]);
		await as(world, world.owner, async (ctx) => {
			const app = "badlogic.coordinator.app" as ViewId;
			const rename = withTicks(await ctx.get(Workspace, { workspace: tea.place }), "rename")!;
			await rename.setOpensWith({ opensWith: { kind: "app", app } }, ctx);
		});
		const b = page.browser;
		await page.open(`/at/w/${tea.place}`);
		await b.wait(shown(`[data-coding-row="${tea.place}"]`));
		await b.wait(shown("[data-coordinator-screen] [data-composer]"));
	});

	const map = process.env.MAP_PLUGIN;
	const withMap = { ...BROWSER, skip: BROWSER.skip || (map === undefined ? "no MAP_PLUGIN" : false) };
	it("sets a coordinator up on the Map where that is installed, Back returning to the chat", withMap, async () => {
		const copy = await pluginCopy(map);
		try {
			const world = await opened(DESKTOP, "light", [copy]);
			const tea = await coordinatorAnswering(world, ["Hi."]);
			const b = page.browser;
			await page.open(`/at/w/${tea.place}`);
			await b.wait(shown("[data-coordinator-screen] [data-composer]"));
			await b.click("[data-coordinator-set-up]");
			await b.wait(`location.search.includes("badlogic.map.app") && document.body.textContent.includes("Tea")`);
			await b.wait(`document.querySelector("[data-coordinator-screen]") === null`);
			await b.evaluate("new Promise((done) => setTimeout(done, 1500))");
			await shot(b, "41-map");
			assert.match(await b.evaluate<string>("location.pathname"), new RegExp(tea.place));
			await b.back();
			await b.wait(shown("[data-coordinator-screen] [data-composer]"));
		} finally {
			await rm(copy, { recursive: true, force: true });
		}
	});

	it("shows a coordinator that stands in another one its own chat and goal", BROWSER, async () => {
		const world = await opened(DESKTOP);
		const outer = await coordinatorAnswering(world, ["Hi."], { goal: "The outer goal" });
		const inner = await coordinatorAnswering(world, ["Hi."], { in: outer.place, goal: "The inner goal" });
		assert.notEqual(inner.coordinator, outer.coordinator);
		const b = page.browser;
		await page.open(`/at/w/${inner.place}`);
		await b.wait(shown(`[data-coordinator-screen] [data-transcript-session="${inner.session}"]`));
		const text = await b.text("[data-coordinator-screen]");
		assert.match(text, /The inner goal/);
		assert.doesNotMatch(text, /The outer goal/);
	});

	it("shows a Viewer how things stand, and nothing they can't do", BROWSER, async () => {
		let at: { readonly tea: Tea; readonly black: SessionId } | undefined;
		page = await openPage(
			{
				plugins: [plugin, TEST_MODEL_PROVIDER],
				as: async (server) => {
					const tea = await busy(await worldOf(server));
					at = { tea, black: tea.black };
					return person(server, { name: "Vic", in: [tea.place], role: "viewer" }, context);
				},
				viewport: DESKTOP,
			},
			context,
		);
		const { tea, black } = at!;
		const b = page.browser;
		await page.open(`/at/w/${tea.place}`);
		await b.wait(shown(`[data-coordinator-thread-row="${black}"] [data-coordinator-state="waitsForAnswer"]`));
		await b.wait(shown(`[data-transcript-session="${tea.session}"]`));
		await shot(b, "32-viewer");
		for (const act of ["new", "row-resolve", "request", "waiting", "goal-link"])
			assert.equal(await b.evaluate(`document.querySelector("[data-coordinator-${act}]") === null`), true, act);
	});

	it("gives a guest of one thread that thread alone, whatever address they come by", BROWSER, async () => {
		let at: { readonly tea: Tea; readonly thread: SessionId } | undefined;
		page = await openPage(
			{
				plugins: [plugin, TEST_MODEL_PROVIDER],
				// Everything is there before the page signs in as the guest.
				as: async (server) => {
					const world = await worldOf(server);
					const tea = await coordinatorAnswering(world, ["Hi."], { goal: "A secret goal" });
					const model = await modelAnswering(world, ["Hello."]);
					const thread = await newSession(world, tea.place, "Green tea", { model });
					await newSession(world, tea.place, "Black tea");
					at = { tea, thread };
					return person(server, { name: "Leo", in: [thread], role: "participant" }, context);
				},
				viewport: DESKTOP,
			},
			context,
		);
		const { tea, thread } = at!;
		const b = page.browser;
		await page.open(`/at/w/${thread}`);
		await b.wait(shown(`[data-coding-session="${thread}"] [data-composer]`));
		await b.settled("[data-composer]");
		await shot(b, "31-guest");
		const text = await b.text("body");
		assert.doesNotMatch(text, /Black tea|secret goal/);
		// The rest of the workspace is Roam's to refuse.
		await page.open(`/at/w/${tea.place}`);
		await b.wait(shown("[data-things-not-available]"));
	});
});

/** Saves the page as `<name>.png` in `COORDINATOR_SHOTS`, where that is given. */
async function shot(b: Browser, name: string): Promise<void> {
	if (SHOTS === undefined) return;
	await mkdir(SHOTS, { recursive: true });
	// At twice its pixels, so an image stays sharp on a high-density screen.
	const clip = await b.evaluate<object>("({ x: 0, y: 0, width: innerWidth, height: innerHeight, scale: 2 })");
	const { data } = (await b.call("Page.captureScreenshot", { format: "png", clip })) as { readonly data: string };
	await writeFile(join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
}
