// A thread's run read off its entries (`readRun`), and what an entry says (`spokenIn`), pure. What people said is read
// off the entries themselves, never from the agent's account of it.

import { type EpochMs, epochOf, NO_TIME } from "@earendil-works/pi-roam/v1";
import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { Question, Run, Said } from "./run.ts";
import { keepEnds } from "./words.ts";

/** Roam's own entries for a question: raised, and settled. */
const RAISED = "pi.things.request";
const SETTLED = "pi.things.reply";

/** The longest message of a person's a run carries; of a longer one its start and end. */
const WROTE_MAX = 20_000;

/** The longest answer a run carries. */
const ANSWER_MAX = 100_000;

/** What `readRun` finds in a run's entries. */
export type Read = Pick<Run, "said" | "asks" | "work" | "news"> & { readonly text: string };

/**
 * Reads a run's `entries`, the oldest first. `whole`: the whole arguments of a call that asked a question, by its id,
 * where the worker still knows them; the history keeps their start.
 */
export function readRun(entries: readonly EntryRecord[], whole: (call: string) => string | undefined): Read {
	const said: Said[] = [];
	const asks: Question[] = [];
	const calls = new Map<string, string>();
	let text = "";
	let worked = false;
	for (const entry of entries) {
		const message = entry.model?.[0];
		const author = inputAuthor(entry);
		if (message?.role === "toolResult") callsOf(message, calls);
		else if (entry.kind === RAISED) asks.push(askedIn(entry, whole, calls));
		else if (entry.kind === SETTLED) said.push(settledIn(entry));
		else if (author?.kind === "person") {
			const kept = keepEnds(wordsOf(entry), WROTE_MAX);
			said.push({ kind: "wrote", entry: entry.id, name: author.name, ...kept });
		} else if (author !== undefined || isInput(entry)) worked = true;
		else if (message?.role === "assistant") text = textOf(message.content);
	}
	// A question's end is work to go on with, but one taken back by the thread, or that nobody is left to answer.
	const closed = said.some((one) => one.kind === "settled" && one.status === "closed");
	const work = worked || said.some((one) => one.kind === "settled" && one.status !== "closed");
	return {
		text: keepEnds(text, ANSWER_MAX).text,
		said,
		asks,
		// A run with no input of its own goes on with work of before.
		work: work || said.length === 0,
		news: work || !closed || said.some(({ kind }) => kind === "wrote"),
	};
}

function callsOf(
	message: { readonly toolCallId: string; readonly details?: unknown },
	calls: Map<string, string>,
): void {
	// Cast: a script's result lists the calls it made, each with its arguments' start (Durable's `CodeModeDetails`).
	const details = (message.details ?? {}) as { calls?: readonly { readonly id: number; readonly args?: string }[] };
	for (const { id, args } of details.calls ?? []) calls.set(`${message.toolCallId}/c${id}`, args ?? "");
}

function askedIn(
	entry: EntryRecord,
	whole: (call: string) => string | undefined,
	calls: ReadonlyMap<string, string>,
): Question {
	// Cast: only the sessions plugin writes this kind, with the request's id and the call that raised it.
	const { request, toolCall } = entry.data as { readonly request: string; readonly toolCall: string };
	return { request, ...questionOf(whole(toolCall) ?? calls.get(toolCall) ?? "") };
}

function settledIn(entry: EntryRecord): Said {
	// Cast: only the sessions plugin writes this kind, with how the request settled and, answered, the answer.
	const { request, status, answer } = entry.data as {
		readonly request: string;
		readonly status: Extract<Said, { readonly kind: "settled" }>["status"];
		readonly answer?: { readonly text: string };
	};
	return {
		kind: "settled",
		entry: entry.id,
		request,
		status,
		...(answer === undefined ? {} : { answer: answer.text }),
	};
}

/**
 * A question's words with its choices from the arguments `args` of the call that asked it; of arguments the history
 * cut, as much of the question as there is.
 */
function questionOf(args: string): Pick<Question, "text" | "cut"> {
	try {
		// Cast: checked by the ask tool before the call was made.
		const { question, choices } = JSON.parse(args) as { readonly question: string; readonly choices?: string[] };
		return { text: choices === undefined ? question : `${question} [${choices.join(" / ")}]`, cut: false };
	} catch {
		const start = /"question":"((?:[^"\\]|\\.)*)/.exec(args)?.[1] ?? "";
		const text = start.replace(/\\n/g, " ").replace(/\\(.)/g, "$1");
		return { text: text.replace(/\.{3}$/, ""), cut: true };
	}
}

/** Whether `entry` carries an input: a person's, an agent's, a plugin's, or Roam's own of a request or a role. */
function isInput(entry: EntryRecord): boolean {
	if (inputAuthor(entry) !== undefined) return true;
	return entry.model?.[0]?.role === "user" && (entry.kind === "pi.user" || entry.kind.startsWith("pi.things."));
}

/** When `entry` was said, by a person, an agent or the thread itself; `NO_TIME` for one that says nothing. */
export function saidAt(entry: EntryRecord): EpochMs {
	const message = entry.model?.[0];
	if (message?.role !== "assistant" && !isInput(entry)) return NO_TIME;
	return epochOf(message?.timestamp ?? 0);
}

/** Who says what in `entry`; `undefined` for one that carries no words of a person, an agent or the thread. */
export function spokenIn(entry: EntryRecord): { readonly by: string; readonly text: string } | undefined {
	const text = wordsOf(entry);
	if (text === "") return undefined;
	const author = inputAuthor(entry);
	if (author !== undefined) return { by: `${author.kind} ${author.name}`, text };
	if (entry.model?.[0]?.role === "assistant") return { by: "the thread", text };
	return isInput(entry) ? { by: "app", text } : undefined;
}

/** An entry's words; an input's without what the harness put around them. */
export function wordsOf(entry: EntryRecord): string {
	const message = entry.model?.[0];
	const content = message?.content;
	if (content === undefined || typeof content === "string") return content ?? "";
	if (message?.role === "assistant") return textOf(content);
	return textOf(saidParts<(typeof content)[number]>(content, entry));
}

/** The text parts of `parts`, joined. */
function textOf(parts: readonly { readonly type: string; readonly text?: string }[]): string {
	return parts
		.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : []))
		.join("")
		.trim();
}
