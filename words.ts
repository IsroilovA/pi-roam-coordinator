// The words the server puts together: the line a thread shows from an answer, a thread's first input, and a thread's
// report to the coordinator with what people said in it. Pure functions; English where the agents read them.

import { LINE_MAX, type Made, type Outcome } from "./contract.ts";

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
const SAID_TOTAL = 8_000;

/** What people said, a line each, the newest that fit. */
export function saidText(lines: readonly string[]): string {
	const all = lines.filter((line) => line !== "").join("\n");
	return all.length <= SAID_TOTAL ? all : `…${all.slice(1 - SAID_TOTAL)}`;
}

/** A message a person wrote in a thread, as a line. */
export function wroteLine(name: string, text: string): string {
	return `- ${name} wrote: ${text}`;
}

/** A person's answer to a thread's question, as a line; `asked` the words the thread asked with. */
export function answeredLine(names: readonly string[], asked: string, text: string): string {
	const who = names.length === 0 ? "A person" : names.join(", ");
	return `- ${who} answered the thread's question${asked === "" ? "" : ` ("${asked}")`}: ${text}`;
}

/** `text` in at most `max` UTF-16 units, an ellipsis at its end where it was cut, no half character before it. */
export function cut(text: string, max: number): string {
	if (text.length <= max) return text;
	return `${text
		.slice(0, max - 1)
		.replace(/[\uD800-\uDBFF]$/, "")
		.trimEnd()}…`;
}
