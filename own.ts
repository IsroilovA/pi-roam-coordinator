// What the server and a session's worker say to each other about a thread (`ThreadHistory`): its runs since one the
// server knows, read off the session's own history, and an entry's whole text. The history is what happened: a worker
// that dies, a server that is down or a plugin switched off loses nothing of it, so the server asks again.

import {
	arr,
	bool,
	int,
	lit,
	method,
	obj,
	oneOf,
	opt,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Outcome } from "./contract.ts";
import { coordinatorPlugin } from "./plugin.ts";

/** A question a thread asked: its request and its words with the choices, `cut` when the history kept only their start. */
export const Question = obj({ request: str(), text: str(), cut: bool() });

/** A question a thread asked (see `Question`). */
export type Question = Static<typeof Question>;

/**
 * What a person did in a run: a message they wrote in the thread (`entry` where it stands, `left` how many characters
 * the text leaves out), or how a question of the thread's was settled (`answer` in the person's words).
 */
export const Said = union([
	obj({ kind: lit("wrote"), name: str(), text: str(), entry: int(), left: int() }),
	obj({
		kind: lit("settled"),
		request: str(),
		status: oneOf("resolved", "declined", "expired", "closed"),
		answer: opt(str()),
	}),
]);

/** What a person did in a run (see `Said`). */
export type Said = Static<typeof Said>;

/**
 * A run of a thread's main conversation, named by its last entry (`run`: the same however often it is read): how it
 * ended, its final answer or what failed, what people did in it, the questions it asked, whether anyone but people
 * gave it something to do (`work`), whether anything did at all but a question's end (`news`), and when an agent last
 * wrote in it (`toldAt`, 0: none did).
 */
export const Run = obj({
	run: int(),
	outcome: Outcome,
	text: str(),
	said: arr(Said),
	asks: arr(Question),
	work: bool(),
	news: bool(),
	toldAt: int(),
});

/** A run of a thread (see `Run`). */
export type Run = Static<typeof Run>;

/** A session's history for the coordinator's server code, served on the session's worker for the server alone. */
export const ThreadHistory = coordinatorPlugin.remote("thread-history", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** The runs that ended after entry `after`, the oldest first; `more`: ask again after the last one. */
		since: method(obj({ after: int({ min: 0 }) }), obj({ runs: arr(Run), more: bool() })),
		/** The text of entry `entry` from character `from` on; `more`: how many characters follow. */
		text: method(obj({ entry: int({ min: 1 }), from: int({ min: 0 }) }), obj({ text: str(), more: int() })),
	},
});
