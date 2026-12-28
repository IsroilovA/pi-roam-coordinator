// `ThreadMessages` on a session's worker: what was said in its main conversation, page by page, for the server alone.

import {
	type Admission,
	allow,
	type Context,
	constant,
	deny,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	until,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import type { Conversation, EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import type { ReadFrom, ThreadWords } from "./contract.ts";
import { type Source, speakerOf, spokenIn, wholeOf } from "./history.ts";
import { ThreadMessages } from "./own.ts";

/** How many messages one answer holds at most, and how much of each. */
const MESSAGES_MAX = 20;
const MESSAGE_PART = 4_000;

/** How many characters a read of one message alone holds. */
const TEXT_PART = 50_000;

/** How many entries one read takes. */
const PAGE = 100;

/** Serves `ThreadMessages` on a session's worker `host`; `whole` as `Source` has it. */
export function serveThreadMessages(host: FacetHost<PiRoamPrincipal>, whole: Source["whole"]): void {
	host.serve(
		ThreadMessages,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const main = async (ctx: Context): Promise<Conversation> => {
				const open = (await until(harness, (value) => value !== undefined, ctx))!;
				const known = await until(settings, (value) => value !== undefined, ctx);
				const found = known?.known ? await open.durable.conversation(conversationId(known.main), ctx) : undefined;
				if (found === undefined) throw invalid("args", "coordinator: no main conversation here");
				return found;
			};
			return {
				read: async (asked, ctx) => read(await main(ctx), asked, whole, ctx),
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER) },
	);
}

const SERVER: Admission<Record<string, never>> = allow({});
const NOT_SERVER: Admission<never> = deny("coordinator: a thread's messages are read by the server only");

/** What `asked` names of `conversation` (see `ReadFrom`). */
async function read(
	conversation: Conversation,
	{ after, entry, from }: ReadFrom,
	whole: Source["whole"],
	ctx: Context,
): Promise<ThreadWords> {
	if (entry !== undefined && after !== undefined)
		throw invalid("args", "coordinator: give `entry` for one message, or `after` for those that follow it, not both");
	if (entry !== undefined) return oneMessage(conversation, entry, from ?? 0, ctx);
	if (from !== undefined) throw invalid("args", "coordinator: `from` is a character of one message: give its `entry`");
	const back: Source["back"] = (last, limit) => entriesOf(conversation, { maxEntryId: last as EntryId }, limit, ctx);
	const source = { back, whole };
	return after === undefined ? latest(conversation, source, ctx) : messagesAfter(conversation, after, source, ctx);
}

/** Message `entry` alone, from character `from` on. */
async function oneMessage(conversation: Conversation, entry: number, from: number, ctx: Context): Promise<ThreadWords> {
	const [found] = await entriesFrom(conversation, entry, 1, ctx);
	if (found?.id !== entry) throw invalid("args", `coordinator: no message ${entry} in that thread`);
	const all = wholeOf(found);
	const text = all.slice(from, from + TEXT_PART);
	const left = Math.max(0, all.length - from - text.length);
	return { messages: [{ entry, by: speakerOf(found), text, left }], more: false };
}

/** The latest messages, in one answer's bounds. */
async function latest(conversation: Conversation, source: Source, ctx: Context): Promise<ThreadWords> {
	const messages: Message[] = [];
	for (let bound: Bound = {}; ; ) {
		const entries = await entriesOf(conversation, bound, PAGE, ctx);
		for (const entry of entries) {
			const message = await messageOf(entry, source);
			if (message === undefined) continue;
			if (messages.length === MESSAGES_MAX) return { messages: messages.reverse(), more: true };
			messages.push(message);
		}
		if (entries.length < PAGE) return { messages: messages.reverse(), more: false };
		bound = { maxEntryId: (entries.at(-1)!.id - 1) as EntryId };
	}
}

/** The messages after entry `after`, in one answer's bounds. */
async function messagesAfter(
	conversation: Conversation,
	after: number,
	source: Source,
	ctx: Context,
): Promise<ThreadWords> {
	const messages: Message[] = [];
	for (let from = after + 1; ; ) {
		const entries = await entriesFrom(conversation, from, PAGE, ctx);
		for (const entry of entries) {
			const message = await messageOf(entry, source);
			if (message === undefined) continue;
			if (messages.length === MESSAGES_MAX) return { messages, more: true };
			messages.push(message);
		}
		if (entries.length < PAGE) return { messages, more: false };
		from = entries.at(-1)!.id + 1;
	}
}

type Message = ThreadWords["messages"][number];

/** What `entry` says, its start where it is long; `undefined` for one that says nothing. */
async function messageOf(entry: EntryRecord, source: Source): Promise<Message | undefined> {
	const spoken = await spokenIn(entry, source);
	if (spoken === undefined) return undefined;
	const text = spoken.text.slice(0, MESSAGE_PART);
	return { entry: entry.id, by: spoken.by, text, left: spoken.text.length - text.length };
}

/** Up to `limit` entries of `conversation` from entry `from` on, the oldest first. */
function entriesFrom(conversation: Conversation, from: number, limit: number, ctx: Context) {
	return entriesOf(conversation, { minEntryId: from as EntryId }, limit, ctx);
}

/** From an entry on, or back from one (the newest when left out). */
type Bound = { readonly minEntryId: EntryId } | { readonly maxEntryId?: EntryId };

/** Up to `limit` entries of `conversation` within `bound`. (Casts above: an entry's id is its number.) */
async function entriesOf(conversation: Conversation, bound: Bound, limit: number, ctx: Context) {
	const query = {
		conversationId: conversation.id,
		...bound,
		order: "minEntryId" in bound ? "ascending" : "descending",
	} as const;
	return conversation.commit(async (tx) => (await tx.scanEntries(query, limit)).items, ctx);
}
