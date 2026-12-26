// What a thread's worker tells the coordinator when a run of its main conversation ends (`reportOf`): how it ended, its
// final answer (or what failed), whether it only answered people writing in the thread itself, and what people said in
// it: their messages and their answers to its questions, read off the entries, never the agent's account of them.

import type { Context, RequestId } from "@earendil-works/pi-roam/v1";
import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId, EntryRecord, RunEnd, RunEndApi } from "@earendil-works/pi-roam/v1/worker";
import { type Report, SAID_MAX, type Said, TEXT_MAX } from "./contract.ts";
import { cut } from "./words.ts";

/** Ends that are nobody's news: a Stop, a fresh context, nothing to answer. */
const STOPPED: ReadonlySet<string> = new Set(["aborted", "reset", "nothing_to_answer"]);

/** How many pages of a run's entries are read at most (a page is 100). */
const PAGES_MAX = 50;

/** The most of people's words one report carries: the newest. */
const SAID_COUNT = 20;

/** The entry of an answered question: Roam's own kind, its data the request's id, status and answer. */
const REPLY = "pi.things.reply";

/** What a run's end says by itself: all of a report but its questions, and when the run began. */
export type Ended = Omit<Report, "asking" | "asked"> & { readonly startedAt: number };

/** What run end `end` reports, read through `api`; its open questions are the server's to know. */
export async function reportOf(end: RunEnd, api: RunEndApi, context: Context): Promise<Ended> {
	const run = String(end.taskId);
	const inputs =
		end.first === undefined || end.last === undefined ? NONE : await inputsOf(api, end.first, end.last, context);
	if (end.kind === "answered")
		return {
			run,
			outcome: "answered",
			text: cut(answerText(await api.entry(end.answer, context)), TEXT_MAX),
			...inputs,
		};
	if (STOPPED.has(end.reason)) return { run, outcome: "stopped", text: "", ...inputs };
	const detail = end.detail === undefined || end.detail === "" ? "" : `: ${end.detail}`;
	return { run, outcome: "failed", text: cut(`${end.reason}${detail}`, TEXT_MAX), ...inputs };
}

/** What a report says of the run's inputs, and when the first of its messages was made. */
type Inputs = Pick<Ended, "direct" | "said" | "startedAt">;

const NONE: Inputs = { direct: false, said: [], startedAt: 0 };

/**
 * The inputs of the run from entry `first` to `last`. It is `direct` when every one is a message a person wrote in the
 * thread: the coordinator's words, a subagent's report, a plugin's input or an answered question make it work to
 * report, and so does a run with no input of its own (a resumed one) or one too long to read whole.
 */
async function inputsOf(api: RunEndApi, first: EntryId, last: EntryId, context: Context): Promise<Inputs> {
	let cursor: Parameters<RunEndApi["entries"]>[2];
	let others = false;
	let startedAt = 0;
	const said: Said[] = [];
	for (let page = 0; page < PAGES_MAX; page++) {
		const read = await api.entries({ minEntryId: first, maxEntryId: last, order: "ascending" }, 100, cursor, context);
		for (const entry of read.items) {
			startedAt ||= entry.model?.[0]?.timestamp ?? 0;
			const author = inputAuthor(entry);
			if (author?.kind === "person")
				said.push({ kind: "wrote", name: author.name, text: cut(wordsOf(entry), SAID_MAX) });
			else if (author !== undefined || entry.model?.[0]?.role === "user") {
				others = true;
				const answer = answerOf(entry);
				if (answer !== undefined) said.push(answer);
			}
		}
		cursor = read.next;
		if (cursor === undefined) return { direct: !others && said.length > 0, said: said.slice(-SAID_COUNT), startedAt };
	}
	return { direct: false, said: said.slice(-SAID_COUNT), startedAt };
}

/** A person's message as they wrote it, without what the harness put around it. */
function wordsOf(entry: EntryRecord): string {
	const content = entry.model?.[0]?.content;
	if (content === undefined || typeof content === "string") return content ?? "";
	return textOf(saidParts<(typeof content)[number]>(content, entry));
}

/** An answered question; `undefined` for any other entry, and for one declined or closed. */
function answerOf(entry: EntryRecord): Said | undefined {
	if (entry.kind !== REPLY) return undefined;
	// Cast: only the sessions plugin writes this kind, with the request's id and, once answered, the answer.
	const { request, answer } = entry.data as {
		readonly request: RequestId;
		readonly answer?: { readonly text: string };
	};
	return answer === undefined ? undefined : { kind: "answered", request, text: cut(answer.text, SAID_MAX) };
}

/** An answer's words: its assistant message's text parts, joined; `""` for none. */
function answerText(entry: EntryRecord | undefined): string {
	const message = entry?.model?.[0];
	return message?.role === "assistant" ? textOf(message.content) : "";
}

/** The text parts of `parts`, joined. */
function textOf(parts: readonly { readonly type: string; readonly text?: string }[]): string {
	return parts
		.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : []))
		.join("")
		.trim();
}
