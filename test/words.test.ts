// The words the server puts together: a thread's line from its answer, a brief with the person's own words, a report.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { LINE_MAX } from "../contract.ts";
import { answeredLine, briefText, cut, lineOf, reportText, saidText, wroteLine } from "../words.ts";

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

it("quotes the person's words before the task, which has the last word", () => {
	assert.match(
		briefText("Write it.", "Do not restrict it\nto green"),
		/^A person wrote:\n\n> Do not restrict it\n> to green\n\n[^\n]*nothing more:\n\nWrite it\.$/,
	);
	assert.equal(briefText("Write it.", "  "), "Write it.");
});

describe("a report", () => {
	const TEA = { thread: "s1", name: "Tea" };

	it("names the thread and how its run ended", () => {
		assert.equal(
			reportText({ ...TEA, outcome: "answered", text: " Done. ", said: "", made: [] }),
			'Thread "Tea" (s1) finished a run.\n\nDone.',
		);
		assert.equal(
			reportText({ ...TEA, outcome: "failed", text: "", said: "", made: [] }),
			'Thread "Tea" (s1) failed.',
		);
	});

	it("names what people can open from it", () => {
		const made = [{ thing: "d1" as ThingId, kind: DocumentKind.name, name: "Green tea" }];
		assert.match(
			reportText({ ...TEA, outcome: "answered", text: "Done.", said: "", made }),
			/Done\.\n\n[^\n]*Green tea\.$/,
		);
	});

	it("ends with what people said there, a line each", () => {
		const said = saidText([
			"",
			wroteLine("Ann", "In blue"),
			answeredLine(["Badlogic"], "Which language?", "Italian"),
		]);
		assert.match(
			reportText({ ...TEA, outcome: "answered", text: "Done.", said, made: [] }),
			/recorded it[^\n]*\n- Ann wrote: In blue\n- Badlogic answered the thread's question \("Which language\?"\): Italian$/,
		);
		assert.equal(answeredLine([], "", "Yes"), "- A person answered the thread's question: Yes");
	});
});
