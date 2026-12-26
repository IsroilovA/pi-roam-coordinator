// `ThreadHistory` on a session's worker: its main conversation's entries read page by page, each page in one commit with
// the live state, so a run is never called failed that only just began.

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
import { type Conversation, type EntryId, LiveDoc } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Live, RunReader, wordsOf } from "./history.ts";
import { ThreadHistory } from "./own.ts";

/** How many runs one answer holds at most: the server asks again for more. */
const RUNS_MAX = 20;

/** How many entries one read takes. */
const PAGE = 100;

/** How many characters of an entry one answer holds. */
const TEXT_PART = 50_000;

/** Serves `ThreadHistory` on a session's worker `host`; `whole`: the whole arguments of a call that asked something, by its id. */
export function serveThreadHistory(
	host: FacetHost<PiRoamPrincipal>,
	whole: (call: string) => string | undefined,
): void {
	host.serve(
		ThreadHistory,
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
				since: async ({ after }, ctx) => {
					const { runs, more } = await readSince(await main(ctx), after, whole, ctx);
					return { runs: [...runs], more };
				},
				text: async ({ entry, from }, ctx) => {
					const conversation = await main(ctx);
					const text = await conversation.commit(async (tx) => {
						const query = {
							conversationId: conversation.id,
							minEntryId: entry as EntryId,
							maxEntryId: entry as EntryId,
						};
						const [found] = (await tx.scanEntries({ ...query, order: "ascending" }, 1)).items;
						if (found === undefined) throw invalid("args", `coordinator: no entry ${entry} in that thread`);
						return wordsOf(found);
					}, ctx);
					const part = text.slice(from, from + TEXT_PART);
					return { text: part, more: Math.max(0, text.length - from - part.length) };
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER) },
	);
}

const SERVER: Admission<Record<string, never>> = allow({});
const NOT_SERVER: Admission<never> = deny("coordinator: a thread's history is read by the server only");

/** The runs of `conversation` that ended after entry `after`. */
async function readSince(
	conversation: Conversation,
	after: number,
	whole: (call: string) => string | undefined,
	ctx: Context,
) {
	const reader = new RunReader(whole);
	// Entries are never changed or removed, so pages read one after another are one history.
	for (let from = after + 1; ; ) {
		const page = await conversation.commit(async (tx) => {
			const live = await tx.doc(LiveDoc, conversation.id);
			const query = { conversationId: conversation.id, minEntryId: from as EntryId, order: "ascending" } as const;
			const { items, next } = await tx.scanEntries(query, PAGE);
			const { run, runFailure } = live;
			const now: Live = {
				busy: run !== undefined,
				...(runFailure === undefined ? {} : { failure: { reason: runFailure.reason, ...detailOf(runFailure) } }),
			};
			return { items, last: next === undefined, now };
		}, ctx);
		for (const entry of page.items) {
			reader.add(entry);
			if (reader.runs.length === RUNS_MAX) return { runs: reader.runs, more: true };
		}
		if (page.last) {
			reader.end(page.now);
			return { runs: reader.runs, more: false };
		}
		from = page.items.at(-1)!.id + 1;
	}
}

/** A failure's detail, where it has one. */
function detailOf({ detail }: { readonly detail?: string }): { readonly detail?: string } {
	return detail === undefined ? {} : { detail };
}
