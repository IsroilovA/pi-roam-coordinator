// The coordinator's names, as data every facet imports: the app, the coordinated workspace (opening with the app and
// made with a Coordinator), the Coordinator thing (its goal, its session, how many threads may work at once and what it
// keeps of each thread) and what the page shows of what they made. A thread is an ordinary session right below the workspace, whoever made it: what people may do with it,
// who sees it and where it works are the session's own.

import {
	admin,
	arr,
	bool,
	defineSummary,
	EpochMs,
	editor,
	type IdOf,
	int,
	type KindName,
	listOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	type RequestId,
	SessionId,
	type Static,
	str,
	type ThingId,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ControlAnswer, LocationChoiceInput } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { coordinatorPlugin } from "./plugin.ts";

/** The app: the coordinator's conversation beside the workspace's threads. */
export const CoordinatorApp = coordinatorPlugin.app("app");

/** The longest goal: a paragraph or a page, not a document. */
export const GOAL_MAX = 8_000;

/** The longest line a thread shows of where it stands. */
export const LINE_MAX = 200;

/** The most threads that may be allowed to work at once. */
export const LIMIT_MAX = 20;

/** How many threads work at once in a new workspace. */
export const FIRST_LIMIT = 4;

/** The longest text handed to a thread or back to the coordinator. */
export const TEXT_MAX = 100_000;

/** What the work is for, as its people wrote it. */
export const Goal = str({ max: GOAL_MAX });

/** A thread's line, as its agent gives it. */
export const Line = str({ max: LINE_MAX });

const Text = str({ min: 1, max: TEXT_MAX });

/**
 * What the Coordinator keeps of a thread beyond its session: the line it shows (where it stands, in a sentence; `""`
 * none yet), whether it is resolved, and whether the coordinator started it (a person did otherwise) and
 * whether it waits for a person's answer.
 */
export const ThreadNote = obj({ session: SessionId, line: str(), resolved: bool(), started: bool(), asking: bool() });

/** What the Coordinator keeps of a thread (see `ThreadNote`). */
export type ThreadNote = Static<typeof ThreadNote>;

/** A thread as the coordinator's agent sees it; `said`: what people said in it since its last report. */
export const ThreadLook = obj({
	thread: SessionId,
	name: str(),
	state: oneOf("working", "asking", "idle", "failed", "stopped"),
	line: str(),
	said: str(),
	resolved: bool(),
	startedBy: oneOf("coordinator", "person"),
	lastActivityAt: EpochMs,
});

/** A thread as the coordinator's agent sees it (see `ThreadLook`). */
export type ThreadLook = Static<typeof ThreadLook>;

/** The threads as the coordinator's agent looks at them: how many may work at once, how many do, and each. */
export const Threads = obj({ limit: int(), working: int(), threads: arr(ThreadLook) });

/** What a new thread is started with: its name, what to do, the person's own words and, when asked for, its model. */
export const Brief = {
	title: str({ min: 1, max: 200 }),
	brief: Text,
	words: opt(str({ max: TEXT_MAX })),
	model: opt(ModelChoice),
};

/** How a thread's run ended, as its worker reports it. */
export const Outcome = oneOf("answered", "failed", "stopped");

/** How a thread's run ended (see `Outcome`). */
export type Outcome = Static<typeof Outcome>;

/** The longest text of a person's a report carries. */
export const SAID_MAX = 2_000;

/** What a person said in a thread: a message they wrote there, or their answer to a question it asked. */
export const Said = union([
	obj({ kind: lit("wrote"), name: str({ max: 200 }), text: str({ max: SAID_MAX }) }),
	obj({ kind: lit("answered"), request: str<RequestId>({ max: 200 }), text: str({ max: SAID_MAX }) }),
]);

/** What a person said in a thread (see `Said`). */
export type Said = Static<typeof Said>;

/**
 * The end of a run of a thread's main conversation: the run's id, how it ended, its final answer (what failed, for a
 * failed one), whether it only answered people writing in the thread (`direct`), what people said in it, whether a
 * question of the thread's is open now (`asking`) and whether the run itself asked one that still is (`asked`).
 */
export const Report = obj({
	run: str({ max: 200 }),
	outcome: Outcome,
	text: str({ max: TEXT_MAX }),
	direct: bool(),
	said: arr(Said, { max: 50 }),
	asking: bool(),
	asked: bool(),
});

/** The end of a run of a thread (see `Report`). */
export type Report = Static<typeof Report>;

/**
 * A Coordinator: one per coordinated workspace, made with it and fixed there; the sessions right below the workspace
 * are its threads. `goal` what the work is for, `session` the coordinator's own session (`null` until it is made),
 * `limit` how many threads may work at once (kept by the server, not a request to the agent), `threads` its notes on
 * those the caller sees.
 *
 * Who may do what follows the roles at the place: a Viewer reads, a Participant marks threads resolved (and, by the
 * sessions' own rules, writes to the coordinator and the threads and answers their questions), an Editor configures.
 * Coordinate and Report are the agents': the server lets only the coordinator's own session coordinate and lets a
 * session report only for itself.
 */
export const CoordinatorKind = coordinatorPlugin.thing("coordinator", {
	version: 1,
	override: true,
	state: {
		goal: Goal,
		session: union([SessionId, nul()]),
		limit: int({ min: 1, max: LIMIT_MAX }),
		threads: listOf(ThreadNote),
	},
	methods: {
		setGoal: method(obj({ goal: Goal }), nul()),
		setLimit: method(obj({ limit: int({ min: 1, max: LIMIT_MAX }) }), nul()),
		/** Marks a thread resolved, or opens it again. */
		setResolved: method(obj({ thread: SessionId, resolved: bool() }), nul()),
		/** Starts a thread: a new session in the workspace with `brief` as its first input, `words` the person's own. */
		start: method(obj(Brief), obj({ thread: SessionId })),
		/** Gives a thread more to do or to know; `steer`: into the run under way. */
		tell: method(obj({ thread: SessionId, message: Text, steer: opt(bool()) }), nul()),
		/** Stops what a thread does now. */
		stop: method(obj({ thread: SessionId }), obj({ stopped: bool() })),
		/** The threads as they stand. */
		look: method(obj({}), Threads),
		/** A thread's newest answers. */
		answers: method(obj({ thread: SessionId, entries: opt(int({ min: 1, max: 100 })) }), ControlAnswer),
		/** The calling thread's own line. */
		note: method(obj({ line: Line }), nul()),
		/** The end of the calling session's run. */
		reported: method(Report, nul()),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["goal", "session", "limit", "threads"],
			atLeast: viewer,
		},
		mark: { label: messages.message("tickMark"), gives: ["read", "setResolved"], atLeast: participant },
		coordinate: {
			label: messages.message("tickCoordinate"),
			for: "agents",
			gives: ["mark", "start", "tell", "stop", "look", "answers"],
			atLeast: participant,
		},
		report: {
			label: messages.message("tickReport"),
			for: "agents",
			gives: ["read", "note", "reported"],
			atLeast: participant,
		},
		configure: {
			label: messages.message("tickConfigure"),
			gives: ["mark", "setGoal", "setLimit"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ goal: opt(Goal), limit: opt(int({ min: 1, max: LIMIT_MAX })) }),
});

/** A Coordinator's id. */
export type CoordinatorId = IdOf<typeof CoordinatorKind>;

/** A Coordinator's id as a schema. */
export const CoordinatorId = str<CoordinatorId>();

/**
 * What lists show of a coordinated workspace beside its name: its coordinator's own session (`""` until it is made),
 * which is no thread. Its row's `touchedAt` is when something was last said or done in it.
 */
export const CoordinatedSummary = defineSummary({ version: 1, schema: obj({ session: str() }), fields: [] });

/**
 * A coordinated workspace: opens with the app, wherever it is made or moved; made with its Coordinator, its session
 * defaults (where its sessions work: `location`, the nearest defaults' when left out) and, right after, its
 * coordinator's session. The threads are the other sessions right below it.
 */
export const CoordinatedWorkspace = coordinatorPlugin.workspace("workspace", {
	leaf: false,
	make: { atLeast: editor },
	input: obj({
		goal: opt(Goal),
		location: opt(LocationChoiceInput),
		private: opt(bool()),
	}),
	showsThings: true,
	summary: CoordinatedSummary,
});

/** What agents make for people to read, use or draw on. */
export const RESULT_KINDS = [DocumentKind, WidgetKind, BoardKind];

/** What a workspace and its threads made for people: documents, widgets and boards, the newest first. */
export const Results = coordinatorPlugin.selection("results", {
	kinds: RESULT_KINDS,
	depth: "everything",
	sort: [{ by: "madeAt", dir: "desc" }],
});

/** Something for people that lives in a thread: a document, a widget or a board. */
export type Made = { readonly thing: ThingId; readonly kind: KindName; readonly name: string };

/** A thread's report as its entry holds it (see `ReportEntry`); `made`: what is there to look at in the thread. */
export type ReportData = {
	readonly thread: SessionId;
	readonly outcome: Outcome;
	readonly text: string;
	readonly made?: Made[];
};

/**
 * A thread's report in the coordinator's transcript: which thread, how its run ended and its words, drawn under the
 * thread's name (a changed shape is a new entry kind; the agent reads the text `reportText` makes of it).
 */
export const ReportEntry = coordinatorPlugin.entry<ReportData>("report");
