// A thread's runs as its history tells them (`RunReader`), pure: entries go in one after another, the oldest first, runs
// come out. A run is what came in and what followed up to a final answer; the last one may have failed or been
// stopped instead, which the conversation's live state says. What people said is read off the entries themselves,
// never from the agent's account of it.

import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { Question, Run, Said } from "./own.ts";
import { keepEnds } from "./words.ts";

/** Roam's own entries for a question: raised, and settled. */
const RAISED = "pi.things.request";
const SETTLED = "pi.things.reply";

/** The longest message of a person's a run carries; of a longer one its start and end, and where the rest is. */
const WROTE_MAX = 20_000;

/** The longest answer a run carries. */
const ANSWER_MAX = 100_000;

/** The conversation's live state as far as a run's end needs it. */
export type Live = { readonly busy: boolean; readonly failure?: { readonly reason: string; readonly detail?: string } };

/** Ends that are nobody's news: a Stop, a fresh context, nothing to answer. */
const STOPPED: ReadonlySet<string> = new Set(["aborted", "reset", "nothing_to_answer"]);

/** A run being read. */
type Open = {
	said: Said[];
	asks: Question[];
	/** The arguments of the calls its scripts made, by the call's id, as the history kept them. */
	calls: Map<string, string>;
	work: boolean;
	closed: boolean;
	toldAt: number;
	last: number;
};

const fresh = (): Open => ({
	said: [],
	asks: [],
	calls: new Map(),
	work: false,
	closed: false,
	toldAt: 0,
	last: 0,
});

/** Reads runs from entries (see the file's head). */
export class RunReader {
	readonly runs: Run[] = [];
	#open = fresh();
	readonly #whole: (call: string) => string | undefined;

	/** `whole`: the whole arguments of a call that asked a question, by its id, where the worker still knows them. */
	constructor(whole: (call: string) => string | undefined) {
		this.#whole = whole;
	}

	/** The next entry. */
	add(entry: EntryRecord): void {
		const open = this.#open;
		open.last = entry.id;
		const message = entry.model?.[0];
		const author = inputAuthor(entry);
		if (message?.role === "toolResult") this.#calls(message);
		else if (entry.kind === RAISED) this.#asked(entry);
		else if (entry.kind === SETTLED) this.#settled(entry);
		else if (author?.kind === "person") {
			const { text, left } = keepEnds(wordsOf(entry), WROTE_MAX);
			open.said.push({ kind: "wrote", name: author.name, text, entry: entry.id, left });
		} else if (author !== undefined || (message?.role === "user" && isInput(entry.kind))) {
			open.work = true;
			if (author?.kind === "agent") open.toldAt = Math.max(open.toldAt, message?.timestamp ?? 0);
		} else if (message?.role === "assistant" && isFinal(message)) this.#close("answered", textOf(message.content));
	}

	/** No more entries for now: what is left is a run that failed or was stopped, unless the conversation works. */
	end({ busy, failure }: Live): void {
		const open = this.#open;
		const begun = open.work || open.said.length > 0;
		if (busy || !begun || failure === undefined) return;
		if (STOPPED.has(failure.reason)) this.#close("stopped", "");
		else this.#close("failed", failure.detail ? `${failure.reason}: ${failure.detail}` : failure.reason);
	}

	#close(outcome: Run["outcome"], text: string): void {
		const { said, asks, work, closed, toldAt, last } = this.#open;
		this.runs.push({
			run: last,
			outcome,
			text: keepEnds(text, ANSWER_MAX).text,
			said,
			asks,
			// A run with no input of its own goes on with work of before.
			work: work || (said.length === 0 && !closed),
			news: work || said.some((one) => one.kind === "wrote" || one.status !== "closed") || !closed,
			toldAt,
		});
		this.#open = fresh();
	}

	#calls(message: { readonly toolCallId: string; readonly details?: unknown }): void {
		// Cast: a script's result lists the calls it made, each with its arguments' start (Durable's `CodeModeDetails`).
		const { calls } = (message.details ?? {}) as {
			calls?: readonly { readonly id: number; readonly args?: string }[];
		};
		for (const { id, args } of calls ?? []) this.#open.calls.set(`${message.toolCallId}/c${id}`, args ?? "");
	}

	#asked(entry: EntryRecord): void {
		// Cast: only the sessions plugin writes this kind, with the request's id and the call that raised it.
		const { request, toolCall } = entry.data as { readonly request: string; readonly toolCall: string };
		const whole = this.#whole(toolCall);
		const kept = whole ?? this.#open.calls.get(toolCall) ?? "";
		this.#open.asks.push({ request, ...questionOf(kept) });
	}

	#settled(entry: EntryRecord): void {
		// Cast: only the sessions plugin writes this kind, with how the request settled and, answered, the answer.
		const { request, status, answer } = entry.data as {
			readonly request: string;
			readonly status: Extract<Said, { readonly kind: "settled" }>["status"];
			readonly answer?: { readonly text: string };
		};
		const open = this.#open;
		// Taken back by the thread, or nobody left to answer: its end alone is no news.
		if (status === "closed") open.closed = true;
		else open.work = true;
		open.said.push({ kind: "settled", request, status, ...(answer === undefined ? {} : { answer: answer.text }) });
	}
}

/**
 * A question's words with its choices from the arguments `args` of the call that asked it; of arguments the history
 * cut, as much of the question as there is.
 */
export function questionOf(args: string): Pick<Question, "text" | "cut"> {
	try {
		// Cast: checked by the ask tool before the call was made.
		const { question, choices } = JSON.parse(args) as { readonly question: string; readonly choices?: string[] };
		return { text: choices === undefined ? question : `${question} [${choices.join(" / ")}]`, cut: false };
	} catch {
		const start = /"question":"((?:[^"\\]|\\.)*)/.exec(args)?.[1] ?? "";
		return {
			text: start
				.replace(/\\n/g, " ")
				.replace(/\\(.)/g, "$1")
				.replace(/\.{3}$/, ""),
			cut: true,
		};
	}
}

/** Entries that carry an input without naming its author: a hook's, and Roam's notices of requests and roles. */
function isInput(kind: string): boolean {
	return kind === "pi.user" || kind.startsWith("pi.things.");
}

type Assistant = Extract<NonNullable<EntryRecord["model"]>[number], { readonly role: "assistant" }>;

/** Whether `message` ends a run: an answer, with no call to run on with. */
function isFinal({ stopReason, content }: Assistant): boolean {
	return (stopReason === "stop" || stopReason === "length") && content.every(({ type }) => type !== "toolCall");
}

/** An input's words, without what the harness put around them. */
export function wordsOf(entry: EntryRecord): string {
	const content = entry.model?.[0]?.content;
	if (content === undefined || typeof content === "string") return content ?? "";
	return textOf(saidParts<(typeof content)[number]>(content, entry));
}

/** The text parts of `parts`, joined. */
function textOf(parts: readonly { readonly type: string; readonly text?: string }[]): string {
	return parts
		.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : []))
		.join("")
		.trim();
}
