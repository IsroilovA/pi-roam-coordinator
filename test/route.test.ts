// The view's piece of the address, read back as it was written, and which links open beside the chat.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sessionOf, type ThingId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type Beside, besideOf, CHAT, CONTEXT, linkedTarget, NEW, THREADS, viewRoute } from "../route.ts";

const own = sessionOf(ids.workspace("coordinator"));
const thread = sessionOf(ids.workspace("thread"));
const place = ids.workspace("place");
const note = ids.workspace("note") as string as ThingId;

const THREAD: Beside = { kind: "thread", session: thread };
const THING: Beside = { kind: "thing", workspace: thread, thing: note };

describe("the piece", () => {
	it("reads back what it writes", () => {
		for (const value of [CHAT, THREADS, CONTEXT, NEW, THREAD, THING])
			assert.deepEqual(viewRoute.parse(viewRoute.format(value)), { value, inner: [] });
	});

	it("hands on what a thing's own view wrote", () => {
		assert.deepEqual(viewRoute.parse([...viewRoute.format(THING), "edit"]), { value: THING, inner: ["edit"] });
	});

	it("refuses what it doesn't know", () => {
		for (const piece of [
			["edit"],
			["~threads", "a"],
			["~thread"],
			["~thread", ""],
			["~made", place],
			["~made", place, ""],
		])
			assert.equal(viewRoute.parse(piece), undefined, piece.join("/"));
	});

	it("writes none of Coding's own segments, which would never reach the view", () => {
		const taken = ["~new", "~thing", "~side", "~settings", "~inbox", "~c", "~entry"];
		for (const value of [CHAT, THREADS, CONTEXT, NEW, THREAD, THING])
			assert.equal(taken.includes(viewRoute.format(value)[0] ?? ""), false, value.kind);
	});
});

describe("a link", () => {
	it("names its target only where it says nothing about how it shows", () => {
		const at = "https://pi.example/at/w";
		assert.deepEqual(linkedTarget(`${at}/${thread}?from=pi.coding.app`), { kind: "workspace", workspace: thread });
		assert.deepEqual(linkedTarget(`${at}/${thread}/t/${note}`), { kind: "thing", workspace: thread, thing: note });
		assert.equal(linkedTarget(`${at}/${thread}/settings?from=pi.coding.app`), undefined);
		assert.equal(linkedTarget(`${at}/${thread}/-/~settings?app=pi.coding.app`), undefined);
		assert.equal(linkedTarget("https://example.com/"), undefined);
	});

	it("opens a thread and a thing beside the chat, and nothing else", () => {
		const threads = new Set([thread]);
		const open = (workspace: typeof place) => besideOf({ kind: "workspace", workspace }, own, threads);
		assert.deepEqual(open(thread), THREAD);
		assert.deepEqual(open(own), CHAT);
		assert.equal(open(place), undefined);
		assert.deepEqual(besideOf({ kind: "thing", workspace: thread, thing: note }, own, threads), THING);
	});
});
