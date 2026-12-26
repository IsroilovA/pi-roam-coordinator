// The coordinator's store on the server (`CoordinatorStore`): one row per Coordinator (its place, goal, session and
// limit), one per thread it knows something of beyond the session itself (what the list shows, how far its history was
// taken), and one per report not delivered yet. Taking runs from a history and keeping their reports is one
// transaction, so each run becomes one report. Server code of this plugin only: it checks no caller.

import {
	and,
	arr,
	bool,
	EpochMs,
	eq,
	evolveTable,
	type FacetHost,
	inArray,
	int,
	invalid,
	json,
	method,
	NO_TIME,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	type Tx,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CoordinatorId, Outcome } from "./contract.ts";
import { Question } from "./own.ts";
import { coordinatorPlugin } from "./plugin.ts";

/** A Coordinator as stored: `session` is `""` until it is made (columns are never optional). */
export const StoredCoordinator = obj({
	coordinator: CoordinatorId,
	place: WorkspaceId,
	goal: str(),
	session: str(),
	/** Set before its session is made: a make that stopped before recording it finds that session again. */
	making: bool(),
	limit: int(),
	/** When a start or a message was refused for want of room, until the coordinator heard of room (`NO_TIME`: none). */
	refusedAt: EpochMs,
});

/** A Coordinator as stored (see `StoredCoordinator`). */
export type StoredCoordinator = Static<typeof StoredCoordinator>;

/** How far a thread's history was taken where that isn't known: it is new here, or was Private or elsewhere. */
export const UNKNOWN = -1;

/**
 * A thread as stored, of the Coordinator `coordinator`. What the list shows: `line`, `resolved`, `asking` (it waits for
 * a person's answer) and `here` (its session is right below the workspace, live). What the server needs: `started`
 * (the coordinator did), `givenAt` (work given that didn't begin yet, `NO_TIME`: none), `taken` (the last run taken from
 * its history, 0: none yet, `UNKNOWN`), `touchedAt` (its session's last activity when that was done), `said` (what
 * people said since its last report, as lines) and `questions` (those open).
 */
const StoredThread = obj({
	coordinator: CoordinatorId,
	session: SessionId,
	line: str(),
	resolved: bool(),
	started: bool(),
	givenAt: EpochMs,
	asking: bool(),
	said: str(),
	taken: int(),
	touchedAt: EpochMs,
	here: bool(),
	questions: arr(Question),
});

/** A thread as stored (see `StoredThread`). */
export type StoredThread = Static<typeof StoredThread>;

/** A report not delivered yet: the run it is of, how that ended, its answer and what people said until then. */
const StoredReport = obj({
	coordinator: CoordinatorId,
	session: SessionId,
	run: int(),
	outcome: Outcome,
	text: str(),
	said: str(),
});

/** A report not delivered yet (see `StoredReport`). */
export type StoredReport = Static<typeof StoredReport>;

/** What a thread's row may change to. */
const THREAD_CHANGES = {
	line: opt(str()),
	resolved: opt(bool()),
	started: opt(bool()),
	givenAt: opt(EpochMs),
	asking: opt(bool()),
	said: opt(str()),
	taken: opt(int()),
	touchedAt: opt(EpochMs),
	here: opt(bool()),
	questions: opt(arr(Question)),
};

const One = obj({ coordinator: CoordinatorId });
const OfThread = { coordinator: CoordinatorId, session: SessionId };

export const CoordinatorStore = coordinatorPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		coordinators: queries(StoredCoordinator, { one: One, ofSession: obj({ session: str() }), all: obj({}) }),
		/** `here`: a Coordinator's live ones, the newest first; `of`: those of the sessions named. */
		threads: queries(StoredThread, { here: One, of: obj({ coordinator: CoordinatorId, sessions: arr(SessionId) }) }),
		/** A Coordinator's undelivered reports, each thread's in the order of its runs. */
		reports: queries(StoredReport, { ofCoordinator: One }),
		put: method(obj({ coordinator: CoordinatorId, place: WorkspaceId, goal: str(), limit: int() }), nul()),
		/** Changes the fields given of a Coordinator. */
		set: method(
			obj({
				coordinator: CoordinatorId,
				goal: opt(str()),
				limit: opt(int()),
				session: opt(str()),
				making: opt(bool()),
				refusedAt: opt(EpochMs),
			}),
			nul(),
		),
		/** Changes the fields given of a thread's row, made at its first change. */
		setThread: method(obj({ ...OfThread, ...THREAD_CHANGES }), nul()),
		/**
		 * Takes runs up to `taken`, with the row's other changes and their reports, if the row still stands at `from`;
		 * `false`, and nothing written, when someone else took them.
		 */
		take: method(
			obj({
				...OfThread,
				...THREAD_CHANGES,
				from: int(),
				reports: arr(obj({ run: int(), outcome: Outcome, text: str(), said: str() })),
			}),
			bool(),
		),
		/** A report reached the coordinator. */
		delivered: method(obj({ ...OfThread, run: int() }), nul()),
		/** Forgets how far a thread's history was taken and what of it was still to be told: it isn't the coordinator's now. */
		letGo: method(obj({ ...OfThread, here: bool() }), nul()),
		/** Drops what is kept of a session removed for good, as a thread and as a coordinator's own. */
		forget: method(obj({ session: SessionId }), nul()),
		clear: method(One, nul()),
	},
});

/**
 * One row per coordinated workspace, keyed by its Coordinator; by its session, for a session removed for good. The
 * tables' names are not the queries': `coordinators` and `threads` were an unpublished version's, and a store may still
 * hold them. A version once stored somewhere is never edited: a change is the next version, a step of its own.
 */
export const CoordinatorsV1 = coordinatorPlugin.table("workspaces", {
	version: 1,
	columns: {
		coordinator: CoordinatorId,
		place: WorkspaceId,
		goal: str(),
		session: str(),
		making: bool(),
		limit: int(),
	},
	key: ["coordinator"],
	indexes: { by_session: ["session"] },
});

/** Version 2: when something was refused for want of room. */
const Coordinators = evolveTable(CoordinatorsV1, (table) => table.add("refusedAt", int<EpochMs>({ default: NO_TIME })));

/** One row per thread; the key finds a Coordinator's, `by_session` a session's wherever it was a thread. */
export const ThreadsV1 = coordinatorPlugin.table("notes", {
	version: 1,
	columns: {
		coordinator: CoordinatorId,
		session: SessionId,
		line: str(),
		resolved: bool(),
		started: bool(),
		givenAt: EpochMs,
		asking: bool(),
		said: str(),
	},
	key: ["coordinator", "session"],
	indexes: { by_session: ["session"], by_given: ["givenAt"] },
});

/**
 * Version 2: how far its history was taken (unknown for the rows there are), whether its session is here, its open
 * questions; the live ones by an index, so those archived long ago never crowd them out.
 */
const Threads = evolveTable(ThreadsV1, (table) =>
	table
		.add("taken", int({ default: UNKNOWN }))
		.add("touchedAt", int<EpochMs>({ default: NO_TIME }))
		.add("here", bool({ default: true }))
		.add("questions", opt(json(arr(Question), { version: 1 })))
		.dropIndex("by_given")
		.index("by_here", ["coordinator", "here", "session"]),
);

/** One row per report not delivered yet. */
const Reports = coordinatorPlugin.table("reports", {
	version: 1,
	columns: { coordinator: CoordinatorId, session: SessionId, run: int(), outcome: str(), text: str(), said: str() },
	key: ["coordinator", "session", "run"],
	indexes: { by_session: ["session"] },
});

type CoordinatorRow = Readonly<StoredCoordinator>;

/** Serves `CoordinatorStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CoordinatorStore, (_params, self) => {
		const coordinators = self.table(Coordinators);
		const threads = self.table(Threads);
		const reports = self.table(Reports);
		/** The thread's row for a change, a new one where there is none; refused once its Coordinator is gone. */
		const threadRow = async (tx: Tx, { coordinator, session }: Of) => {
			if ((await tx.get(coordinators, { coordinator })) === undefined)
				throw invalid("args", `coordinator: no coordinator ${coordinator}`);
			return (await tx.get(threads, { coordinator, session })) ?? { coordinator, session, ...NEW_THREAD };
		};
		return {
			coordinators: self.queries(
				coordinators,
				{
					map: (row): CoordinatorRow => row,
					reads: ["coordinator", "place", "goal", "session", "making", "limit", "refusedAt"],
				},
				{
					// The key.
					one: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Coordinators).where((row) => eq(row.coordinator, coordinator)),
					// Index `by_session`.
					ofSession: ({ session }: { session: string }) =>
						query(Coordinators).where((row) => eq(row.session, session)),
					// The key.
					all: (_args: Record<never, never>) => query(Coordinators).orderBy((row) => row.coordinator),
				},
			),
			threads: self.queries(
				threads,
				{ map: (row) => ({ ...row, questions: row.questions ?? [] }), reads: THREAD_COLUMNS },
				{
					// Index `by_here`; sessions' ids sort by when they were made.
					here: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Threads)
							.where((row) => and(eq(row.coordinator, coordinator), eq(row.here, true)))
							.orderBy((row) => row.session, "desc"),
					// The key.
					of: ({ coordinator, sessions }: { coordinator: CoordinatorId; sessions: SessionId[] }) =>
						query(Threads)
							.where((row) => and(eq(row.coordinator, coordinator), inArray(row.session, sessions)))
							.orderBy((row) => row.session),
				},
			),
			reports: self.queries(
				reports,
				// Cast: written by `take` alone, whose schema checked it.
				{ map: (row) => ({ ...row, outcome: row.outcome as Outcome }), reads: REPORT_COLUMNS },
				{
					// The key.
					ofCoordinator: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Reports)
							.where((row) => eq(row.coordinator, coordinator))
							.orderBy((row) => row.session)
							.orderBy((row) => row.run),
				},
			),
			put: ({ coordinator, place, goal, limit }, ctx) =>
				self.tx(async (tx) => {
					tx.put(coordinators, {
						coordinator,
						place,
						goal,
						session: "",
						making: false,
						limit,
						refusedAt: NO_TIME,
					});
					return null;
				}, ctx),
			set: ({ coordinator, ...changes }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(coordinators, { coordinator })) === undefined)
						throw invalid("args", `coordinator: no coordinator ${coordinator}`);
					tx.update(coordinators, { coordinator }, changes);
					return null;
				}, ctx),
			setThread: ({ coordinator, session, ...changes }, ctx) =>
				self.tx(async (tx) => {
					tx.put(threads, { ...(await threadRow(tx, { coordinator, session })), ...changes });
					return null;
				}, ctx),
			take: ({ coordinator, session, from, reports: made, ...changes }, ctx) =>
				self.tx(async (tx) => {
					const row = await threadRow(tx, { coordinator, session });
					if (row.taken !== from) return false;
					tx.put(threads, { ...row, ...changes });
					for (const report of made) tx.put(reports, { coordinator, session, ...report });
					return true;
				}, ctx),
			delivered: (key, ctx) =>
				self.tx(async (tx) => {
					tx.delete(reports, key);
					return null;
				}, ctx),
			letGo: ({ coordinator, session, here }, ctx) =>
				self.tx(async (tx) => {
					const row = await threadRow(tx, { coordinator, session });
					tx.put(threads, { ...row, ...NOT_OURS, here });
					tx.deleteWhere(reports, (report) =>
						and(eq(report.coordinator, coordinator), eq(report.session, session)),
					);
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					// Each by its index `by_session`.
					tx.updateWhere(coordinators, (row) => eq(row.session, session), { session: "" });
					tx.deleteWhere(threads, (row) => eq(row.session, session));
					tx.deleteWhere(reports, (row) => eq(row.session, session));
					return null;
				}, ctx),
			clear: ({ coordinator }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(reports, (row) => eq(row.coordinator, coordinator));
					tx.deleteWhere(threads, (row) => eq(row.coordinator, coordinator));
					tx.delete(coordinators, { coordinator });
					return null;
				}, ctx),
		};
	});
}

type Of = { readonly coordinator: CoordinatorId; readonly session: SessionId };

/** What a thread's row says of a session that isn't the coordinator's to read now. */
const NOT_OURS = {
	line: "",
	asking: false,
	said: "",
	questions: [] as Question[],
	givenAt: NO_TIME,
	taken: UNKNOWN,
	touchedAt: NO_TIME,
};

/** A new thread's row. */
const NEW_THREAD = { ...NOT_OURS, resolved: false, started: false, here: true };

const THREAD_COLUMNS = [
	"coordinator",
	"session",
	"line",
	"resolved",
	"started",
	"givenAt",
	"asking",
	"said",
	"taken",
	"touchedAt",
	"here",
	"questions",
] as const;

const REPORT_COLUMNS = ["coordinator", "session", "run", "outcome", "text", "said"] as const;
