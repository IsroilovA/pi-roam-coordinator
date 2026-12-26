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
import type { Conversation, EntryId } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import type { ThreadWords } from "./contract.ts";
import { spokenIn, wordsOf } from "./history.ts";
import { ThreadMessages } from "./own.ts";
import { cut } from "./words.ts";

/** How many messages one answer holds at most, and how much of each. */
const MESSAGES_MAX = 50;
const MESSAGE_PART = 4_000;

/** How many characters of one message a read of it whole holds. */
const TEXT_PART = 50_000;

/** How many entries one read takes. */
const PAGE = 100;

/** Serves `ThreadMessages` on a session's worker `host`. */
export function serveThreadMessages(host: FacetHost<PiRoamPrincipal>): void {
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
				since: async ({ after }, ctx) => messagesAfter(await main(ctx), after ?? 0, ctx),
				text: async ({ entry, from = 0 }, ctx) => {
					const [found] = await entriesFrom(await main(ctx), entry, 1, ctx);
					if (found?.id !== entry) throw invalid("args", `coordinator: no message ${entry} in that thread`);
					const text = wordsOf(found);
					const part = text.slice(from, from + TEXT_PART);
					return { text: part, more: Math.max(0, text.length - from - part.length) };
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER) },
	);
}

const SERVER: Admission<Record<string, never>> = allow({});
const NOT_SERVER: Admission<never> = deny("coordinator: a thread's messages are read by the server only");

/** What was said in `conversation` after entry `after`, in one answer's bounds. */
async function messagesAfter(conversation: Conversation, after: number, ctx: Context): Promise<ThreadWords> {
	const messages: ThreadWords["messages"][number][] = [];
	for (let from = after + 1; ; ) {
		const entries = await entriesFrom(conversation, from, PAGE, ctx);
		for (const entry of entries) {
			const spoken = spokenIn(entry);
			if (spoken === undefined) continue;
			if (messages.length === MESSAGES_MAX) return { messages, more: true };
			const text = cut(spoken.text, MESSAGE_PART);
			messages.push({ entry: entry.id, by: spoken.by, text, cut: text !== spoken.text });
		}
		if (entries.length < PAGE) return { messages, more: false };
		from = entries.at(-1)!.id + 1;
	}
}

/** Up to `limit` entries of `conversation` from entry `from` on, the oldest first. */
async function entriesFrom(conversation: Conversation, from: number, limit: number, ctx: Context) {
	return conversation.commit(async (tx) => {
		// Cast: an entry's id is its number.
		const minEntryId = from as EntryId;
		const query = { conversationId: conversation.id, minEntryId, order: "ascending" } as const;
		return (await tx.scanEntries(query, limit)).items;
	}, ctx);
}
