// How the server shortens what threads and people say: a thread's line from its answer, and what is too long to repeat.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_MAX } from "../contract.ts";
import { cut, keepEnds, lineOf, saidText, wroteLine } from "../words.ts";

describe("a thread's line", () => {
	it("is the first line with words, without Markdown's marks", () => {
		assert.equal(lineOf("\n---\n## The **note** is in `tea/`\n\nMore."), "The note is in tea/");
		assert.equal(lineOf("- [green-tea.md](tea/green-tea.md) written"), "green-tea.md written");
		assert.equal(lineOf("2. snake_case_name stays"), "snake_case_name stays");
		assert.equal(lineOf("---\n\n"), "");
	});

	it("takes the next line along after one that only announces it", () => {
		assert.equal(lineOf("The line is:\n\n> Moon over tea\n\nMore."), "The line is: Moon over tea");
		assert.equal(lineOf("Done:"), "Done:");
	});

	it("is cut at its bound, never inside a character", () => {
		assert.equal(lineOf("a".repeat(500)).length, LINE_MAX);
		assert.equal(cut("ab😀cd", 4), "ab…");
	});
});

describe("a text too long to repeat", () => {
	it("keeps its start and its end, and says how much is left out", () => {
		const { text, left } = keepEnds(`${"a".repeat(60)}${"b".repeat(60)}`, 40);
		assert.equal(left, 80);
		assert.match(text, /^a{20}\n[^\n]*80[^\n]*\nb{20}$/);
		assert.deepEqual(keepEnds("a".repeat(40), 40), { text: "a".repeat(40), left: 0 });
	});

	it("loses its oldest first where many are too much together, and names where to read them", () => {
		const line = (entry: number, text: string) => wroteLine({ name: "Ann", text, entry, left: 0 });
		let said = saidText("", [line(7, "Do not publish")]);
		for (let entry = 10; entry < 80; entry += 1) said = saidText(said, [line(entry, "tea ".repeat(500))]);
		assert.ok(said.length < 101_000);
		assert.match(said, /`after: 6`/);
		assert.ok(said.includes("[79]") && !said.includes("Do not publish"));
	});
});
