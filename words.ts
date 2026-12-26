// The words the server puts together: the line a thread shows from an answer, a thread's first input, and a thread's
// report to the coordinator with what people said in it. Pure functions; English where the agents read them.

import { LINE_MAX, type Made, type Outcome } from "./contract.ts";
import type { Question } from "./own.ts";
import { toolName } from "./tool-names.ts";

/**
 * The line a thread shows of `text`: its first line with words, without Markdown's marks, cut at `LINE_MAX`. One that
 * only announces the next ("The line is:") takes it along, so it never stops where the news begins.
 */
export function lineOf(text: string): string {
	let line = "";
	for (const raw of text.split("\n")) {
		const words = wordsOf(raw);
		if (!/[\p{L}\p{N}]/u.test(words)) continue;
		line = line === "" ? words : `${line} ${words}`;
		if (!line.endsWith(":")) break;
	}
	return cut(line, LINE_MAX);
}

/** One line of Markdown as plain words. */
function wordsOf(raw: string): string {
	return (
		raw
			.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*|```.*$)/, "")
			.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
			.replace(/[*`]{1,3}(\S(?:.*?\S)?)[*`]{1,3}/g, "$1")
			// Underscores only around words: inside one they are its own.
			.replace(/(?<![\p{L}\p{N}_])_{1,2}(\S(?:.*?\S)?)_{1,2}(?![\p{L}\p{N}_])/gu, "$1")
			.trim()
	);
}

/**
 * What a new thread reads first: the person's own words, where the coordinator passed them on, and then its task, which
 * has the last word: a message may have held other threads' work too.
 */
export function briefText(brief: string, words: string | undefined): string {
	if (words === undefined || words.trim() === "") return brief;
	const quoted = words.trim().split("\n").join("\n> ");
	return `A person wrote:\n\n> ${quoted}\n\nOther threads do whatever else is in that. Your task is this and nothing more:\n\n${brief}`;
}

/** What the coordinator reads when a thread ended a run: how, its answer, and what people said in it meanwhile. */
export function reportText(report: {
	readonly thread: string;
	readonly name: string;
	readonly outcome: Outcome;
	readonly text: string;
	readonly said: string;
	readonly made: readonly Made[];
}): string {
	const { thread, name, outcome, text, said, made } = report;
	const how = outcome === "answered" ? "finished a run" : outcome === "failed" ? "failed" : "was stopped";
	const answer = text.trim() === "" ? "" : `\n\n${text.trim()}`;
	const people =
		said === ""
			? ""
			: `\n\nWhat people said in this thread, as the app recorded it (it counts as if they had said it to you):\n${said}`;
	const things =
		made.length === 0 ? "" : `\n\nIts report shows people links to: ${made.map((thing) => thing.name).join(", ")}.`;
	return `Thread "${name}" (${thread}) ${how}.${answer}${things}${people}`;
}

/** The most kept of what people said in a thread between two reports. */
const SAID_TOTAL = 100_000;

/** Adds `lines` to what people said before, a line each; when it is too much the oldest go, which is said. */
export function saidText(before: string, lines: readonly string[]): string {
	const all = [before, ...lines].filter((line) => line !== "").join("\n");
	if (all.length <= SAID_TOTAL) return all;
	const kept = all.slice(all.indexOf("\n", all.length - SAID_TOTAL) + 1);
	return `- (What people said there before this is in the thread itself: too long to repeat.)\n${kept}`;
}

/** A message a person wrote in a thread, as a line; one too long to repeat says how to read the rest. */
export function wroteLine(wrote: {
	readonly name: string;
	readonly text: string;
	readonly entry: number;
	readonly left: number;
}): string {
	const { name, text, entry, left } = wrote;
	const rest = left === 0 ? "" : `\n  (Read it whole before you act on it: ${toolName("read")} with entry ${entry}.)`;
	return `- ${name} wrote: ${text}${rest}`;
}

/** How a question of the thread's was settled, as a line: who, the question itself, and the answer. */
export function settledLine(settled: {
	readonly names: readonly string[];
	readonly question: Pick<Question, "text" | "cut"> | undefined;
	readonly status: "resolved" | "declined" | "expired";
	readonly answer: string | undefined;
}): string {
	const { names, question, status, answer } = settled;
	const who = names.length === 0 ? "A person" : names.join(", ");
	const asked =
		question === undefined || question.text === ""
			? " (its words are not known here: read the thread before you act on this)"
			: ` "${question.text}"${question.cut ? " (only its start is known here: read the thread before you act on this)" : ""}`;
	if (status === "expired") return `- Nobody answered the thread's question in time:${asked}`;
	if (status === "declined") return `- ${who} declined to answer the thread's question${asked}`;
	return `- ${who} answered the thread's question${asked}: ${answer ?? ""}`;
}

/** `text` whole, or its start and its end around how much is left out, with `left` that many characters. */
export function keepEnds(text: string, max: number): { readonly text: string; readonly left: number } {
	if (text.length <= max) return { text, left: 0 };
	const half = Math.floor(max / 2);
	const left = text.length - 2 * half;
	return { text: `${text.slice(0, half)}\n[… ${left} characters left out …]\n${text.slice(-half)}`, left };
}

/** `text` in at most `max` UTF-16 units, an ellipsis at its end where it was cut, no half character before it. */
export function cut(text: string, max: number): string {
	if (text.length <= max) return text;
	return `${text
		.slice(0, max - 1)
		.replace(/[\uD800-\uDBFF]$/, "")
		.trimEnd()}…`;
}

/** What the coordinator reads when there is room for work it was refused, and no report came to say so. */
export const ROOM_TEXT = "There is room for another thread now: start or tell what you were refused before.";
