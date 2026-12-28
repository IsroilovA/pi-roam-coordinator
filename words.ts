// The words the server puts together: the line a thread shows from an answer, a thread's first input, and a thread's
// report to the coordinator with what people said in it. Pure functions; English where the agents read them.

import { type EpochMs, epochOf } from "@earendil-works/pi-roam/v1";
import { LINE_MAX, type Made, type Outcome, type Worktree } from "./contract.ts";
import type { Refused } from "./proposals.ts";
import { NO_ANSWER, type Question, type Said } from "./run.ts";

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

/** What a new thread reads first: the worktree made for it, if there is one, and its task. */
export function briefText(brief: string, worktree?: Worktree): string {
	if (worktree === undefined) return brief;
	const { folder, branch, base } = worktree;
	return (
		`You work in your own git worktree: ${folder}, branch ${branch}, from ${base}. Name the branch in your report and ` +
		`anything left uncommitted.\n\n${brief}`
	);
}

/** What follows a thread's name at the head of its report. */
const HOW: Readonly<Record<Outcome, string>> = {
	answered: " finished a run.",
	failed: " failed.",
	stopped: " was stopped.",
	missed: ":",
};

/** The longest answer the coordinator reads whole; of a longer one its start and end, the rest a read away. */
const REPORT_MAX = 4_000;

/** What the coordinator reads when a thread ended a run: how, its answer, and what people said in it meanwhile. */
export function reportText(report: {
	readonly thread: string;
	readonly name: string;
	readonly outcome: Outcome;
	readonly text: string;
	/** The entry that has the answer whole (`NO_ANSWER`: none). */
	readonly answer: number;
	readonly said: string;
	readonly made: readonly Made[];
}): string {
	const { thread, name, outcome, text, answer, said, made } = report;
	const rest = answer === NO_ANSWER ? "" : `; read with \`entry: ${answer}\``;
	return [
		`Thread "${name}" (${thread})${HOW[outcome]}`,
		keepEnds(text.trim(), REPORT_MAX, rest).text,
		made.length === 0 ? "" : `Made: ${made.map((thing) => thing.name).join(", ")}`,
		said === "" ? "" : `People said in this thread:\n${said}`,
	]
		.filter((part) => part !== "")
		.join("\n\n");
}

/** The most kept of what people said in a thread between two reports. */
const SAID_TOTAL = 100_000;

/**
 * Adds `lines` to what people said before, a line each, named by its entry (`[12]`). When it is too much the oldest go,
 * and a line in their place says where to read them.
 */
export function saidText(before: string, lines: readonly string[]): string {
	const all = [before, ...lines].filter((line) => line !== "").join("\n");
	if (all.length <= SAID_TOTAL) return all;
	const oldest = Number(/^- \[(\d+)\]/m.exec(all)?.[1] ?? 1);
	const from = Number(/^- \(Left out[^\n]*`after: (\d+)`/.exec(all)?.[1] ?? oldest - 1);
	const kept = all.slice(all.indexOf("\n- [", all.length - SAID_TOTAL) + 1);
	return `- (Left out here, the oldest: read with \`after: ${from}\` before acting on this.)\n${kept}`;
}

/** A message a person wrote in a thread, as a line; one too long to repeat says how to read the rest. */
export function wroteLine({ name, text, entry, left }: Omit<Extract<Said, { kind: "wrote" }>, "kind">): string {
	const rest = left === 0 ? "" : `\n  (Read it in full before acting on it: \`entry: ${entry}\`.)`;
	return `- [${entry}] ${name} wrote: ${text}${rest}`;
}

/** What a report says of something that happened unseen: when, and where to read it. */
export function missedText({
	after,
	from,
	to,
}: {
	readonly after: number;
	readonly from: EpochMs;
	readonly to: EpochMs;
}) {
	const since = from <= BEFORE_ALL ? `until ${timeText(to)}` : `between ${timeText(from)} and ${timeText(to)}`;
	const where = after < 0 ? "" : ` with \`after: ${after}\``;
	return `Something happened in this thread ${since} that wasn't reported to you. Read it${where} before acting on it.`;
}

/** Up to when a thread was seen that just began. */
export const BEFORE_ALL: EpochMs = epochOf(1);

function timeText(at: EpochMs): string {
	return `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** A question's words, `cut` when only their start; `entry`: the message that has the whole. */
type Quotable = Pick<Question, "text" | "cut"> & { readonly entry?: number };

/** A question in quotes; one not known whole says where to read it. */
export function quoted(question: Quotable | undefined): string {
	if (question !== undefined && !question.cut) return `"${question.text}"`;
	const where = question?.entry === undefined ? "read the thread" : `read with \`entry: ${question.entry}\``;
	const start = question === undefined || question.text === "" ? "" : `"${question.text}…" `;
	return `${start}(not known whole here; before acting on this: ${where})`;
}

/** How a question of the thread's was settled, as a line: who, the question itself, and the answer. */
export function settledLine(settled: {
	readonly entry: number;
	readonly names: readonly string[];
	readonly question: Quotable | undefined;
	readonly status: "resolved" | "declined" | "expired";
	readonly answer: string | undefined;
}): string {
	const { entry, names, question, status, answer } = settled;
	const who = names.length === 0 ? "A person" : names.join(", ");
	const asked = ` ${quoted(question)}`;
	if (status === "expired") return `- [${entry}] Nobody answered the thread's question in time:${asked}`;
	if (status === "declined") return `- [${entry}] ${who} declined to answer the thread's question${asked}`;
	return `- [${entry}] ${who} answered the thread's question${asked}: ${answer ?? ""}`;
}

/**
 * `text` whole, or its start and its end around how much is left out (`rest`: where that is), with `left` that many
 * characters.
 */
export function keepEnds(text: string, max: number, rest = ""): { readonly text: string; readonly left: number } {
	if (text.length <= max) return { text, left: 0 };
	const half = Math.floor(max / 2);
	const left = text.length - 2 * half;
	return { text: `${text.slice(0, half)}\n[… ${left} characters left out${rest} …]\n${text.slice(-half)}`, left };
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
export const ROOM_TEXT = "There is room for another thread. Start or tell what was refused.";

/** How a change of the instructions ended that isn't written; `name` the instructions', `by` who answered. */
export type ProposalEnd =
	| { readonly kind: "declined"; readonly by: string | undefined; readonly why: string | undefined }
	| { readonly kind: "expired" }
	| { readonly kind: "refused"; readonly why: Refused; readonly by?: string | undefined; readonly name?: string };

const NOT_WRITTEN: Readonly<Record<Refused, string>> = {
	right: "whoever approved it may not change them here",
	changed: "they were changed after it was proposed, and stay as they are",
	gone: "they aren't here any more",
};

/** What the coordinator reads when a change of the instructions it proposed isn't written. */
export function proposalText(end: ProposalEnd): string {
	if (end.kind === "expired")
		return "Nobody answered the proposed change of the instructions in time: nothing changed.";
	const who = end.by ?? "A person";
	switch (end.kind) {
		case "declined": {
			const why = end.why === undefined || end.why.trim() === "" ? "" : ` They say: ${end.why.trim()}`;
			return `${who} declined the proposed change of the instructions: nothing changed.${why}`;
		}
		case "refused": {
			const which = end.name === undefined ? "" : ` "${end.name}"`;
			return `${who} approved the change of the instructions${which}, but it was not written: ${NOT_WRITTEN[end.why]}.`;
		}
	}
}
