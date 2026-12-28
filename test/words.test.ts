// The words the server puts together: a thread's line from its answer, a brief, a report.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { epochOf, type ThingId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { LINE_MAX } from "../contract.ts";
import { NO_ANSWER } from "../run.ts";
import {
	briefText,
	cut,
	keepEnds,
	lineOf,
	missedText,
	reportText,
	saidText,
	settledLine,
	wroteLine,
} from "../words.ts";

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

it("gives a new thread its brief alone, after where it works when that is a worktree", () => {
	assert.equal(briefText("Write it."), "Write it.");
	const worktree = { folder: ids.folder("/w/tea"), branch: "coordinator/tea", base: "HEAD" };
	assert.equal(
		briefText("Write it.", worktree),
		"You work in your own git worktree: /w/tea, branch coordinator/tea, from HEAD. Name the branch in your report " +
			"and anything left uncommitted.\n\nWrite it.",
	);
});

describe("a report", () => {
	const TEA = { thread: "s1", name: "Tea", answer: 9 };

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

	it("has an answer up to 4,000 characters whole, and of a longer one its ends and where the rest is", () => {
		const report = (text: string, answer = 9) =>
			reportText({ ...TEA, answer, outcome: "answered", text, said: "", made: [] });
		assert.ok(report("a".repeat(4_000)).endsWith(`\n\n${"a".repeat(4_000)}`));
		const long = `${"a".repeat(3_000)}${"b".repeat(3_000)}`;
		assert.match(report(long), /\n\na{2000}\n\[… 2000 characters left out; read with `entry: 9` …\]\nb{2000}$/);
		assert.match(report(long, NO_ANSWER), /\[… 2000 characters left out …\]/);
	});

	it("says when something happened unseen, and from where to read it", () => {
		const text = (after: number, from: number) => missedText({ after, from: epochOf(from), to: epochOf(86_400_000) });
		assert.equal(
			reportText({ ...TEA, outcome: "missed", text: text(7, 60_000), said: "", made: [] }),
			'Thread "Tea" (s1):\n\nSomething happened in this thread between 1970-01-01 00:01 UTC and 1970-01-02 00:00 UTC ' +
				"that wasn't reported to you. Read it with `after: 7` before acting on it.",
		);
		assert.equal(
			text(-1, 1),
			"Something happened in this thread until 1970-01-02 00:00 UTC that wasn't reported to you. Read it before " +
				"acting on it.",
		);
	});

	it("names what people can open from it", () => {
		const made = [{ thing: "d1" as ThingId, kind: DocumentKind.name, name: "Green tea" }];
		assert.match(
			reportText({ ...TEA, outcome: "answered", text: "Done.", said: "", made }),
			/Done\.\n\nMade: Green tea$/,
		);
	});

	it("ends with what people said there, a line each", () => {
		const question = { text: "Which language?", cut: false };
		const said = saidText("", [
			wroteLine({ name: "Ann", text: "In blue", entry: 3, left: 0 }),
			settledLine({ entry: 5, names: ["Badlogic"], question, status: "resolved", answer: "Italian" }),
		]);
		assert.match(
			reportText({ ...TEA, outcome: "answered", text: "Done.", said, made: [] }),
			/Done\.\n\nPeople said in this thread:\n- \[3\] Ann wrote: In blue\n- \[5\] Badlogic answered the thread's question "Which language\?": Italian$/,
		);
	});
});

describe("what people said", () => {
	it("says to read the thread first where the question isn't known whole", () => {
		const settled = { entry: 5, names: [], status: "resolved", answer: "Yes" } as const;
		assert.match(
			settledLine({ ...settled, question: undefined }),
			/^- \[5\] A person answered .*before acting on this: read the thread\): Yes$/,
		);
		assert.match(
			settledLine({ ...settled, question: { text: "May I del", cut: true } }),
			/"May I del…" \(not known whole here/,
		);
	});

	it("tells a declined and an unanswered question apart from an answer", () => {
		const question = { text: "Delete it?", cut: false };
		assert.match(
			settledLine({ entry: 5, names: ["Ann"], question, status: "declined", answer: undefined }),
			/^- \[5\] Ann declined/,
		);
		assert.match(
			settledLine({ entry: 5, names: [], question, status: "expired", answer: undefined }),
			/^- \[5\] Nobody answered/,
		);
	});

	it("keeps the start and the end of a message too long to repeat, and says how to read it whole", () => {
		const { text, left } = keepEnds(`${"a".repeat(60)}${"b".repeat(60)}`, 40);
		assert.equal(left, 80);
		assert.match(text, /^a{20}\n\[… 80 characters left out …\]\nb{20}$/);
		assert.match(wroteLine({ name: "Ann", text, entry: 7, left }), /Read it in full before acting on it: `entry: 7`/);
	});

	it("names where to read the oldest of it when it is too much to repeat", () => {
		const line = (entry: number, text: string) => wroteLine({ name: "Ann", text, entry, left: 0 });
		let said = saidText("", [line(7, "Do not publish")]);
		for (let entry = 10; entry < 80; entry += 1) said = saidText(said, [line(entry, "tea ".repeat(500))]);
		assert.ok(said.length < 101_000);
		assert.match(
			said,
			/^- \(Left out here, the oldest: read with `after: 6` before acting on this\.\)\n- \[\d+\] Ann/,
		);
		assert.match(said, /\n- \[79\] Ann wrote/);
	});
});
