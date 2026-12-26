// The coordinator's store on the server (`CoordinatorStore`): one row per Coordinator (its place, goal, session
// and limit) and one per thread it knows something of beyond the session itself (its line, whether it
// is resolved, who started it, when it was last given work). Server code of this plugin only: it checks no caller (the
// things layer admits them).

import {
	bool,
	EpochMs,
	eq,
	type FacetHost,
	gt,
	int,
	invalid,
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
import { CoordinatorId } from "./contract.ts";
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
});

/** A Coordinator as stored (see `StoredCoordinator`). */
export type StoredCoordinator = Static<typeof StoredCoordinator>;

/** A thread as stored, of the Coordinator `coordinator`: `givenAt` when it was last given work that no report or run answered yet (`NO_TIME`: none),
 * `asking` whether it waits for a person's answer, `said` what people said in it since its last report, as lines. */
const StoredThread = obj({
	coordinator: CoordinatorId,
	session: SessionId,
	line: str(),
	resolved: bool(),
	started: bool(),
	givenAt: EpochMs,
	asking: bool(),
	said: str(),
});

const One = obj({ coordinator: CoordinatorId });
const OfThread = { coordinator: CoordinatorId, session: SessionId };

export const CoordinatorStore = coordinatorPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		coordinators: queries(StoredCoordinator, { one: One, ofSession: obj({ session: str() }) }),
		threads: queries(StoredThread, { ofCoordinator: One, given: obj({}) }),
		put: method(obj({ coordinator: CoordinatorId, place: WorkspaceId, goal: str(), limit: int() }), nul()),
		/** Changes the fields given of a Coordinator. */
		set: method(
			obj({
				coordinator: CoordinatorId,
				goal: opt(str()),
				limit: opt(int()),
				session: opt(str()),
				making: opt(bool()),
			}),
			nul(),
		),
		/** Changes the fields given of a thread's row, made at its first change. */
		setThread: method(
			obj({
				...OfThread,
				line: opt(str()),
				resolved: opt(bool()),
				started: opt(bool()),
				givenAt: opt(EpochMs),
				asking: opt(bool()),
				said: opt(str()),
			}),
			nul(),
		),
		/** Drops what is kept of a session removed for good, as a thread and as a coordinator's own. */
		forget: method(obj({ session: SessionId }), nul()),
		clear: method(One, nul()),
	},
});

/**
 * One row per coordinated workspace, keyed by its Coordinator; by its session, for a session removed for good. A
 * version once stored somewhere is never edited: a change is the next version, a step of its own (`evolveTable`).
 */
const Coordinators = coordinatorPlugin.table("workspaces", {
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

/**
 * One row per thread; the key lists a Coordinator's, `by_session` finds a session's wherever it was a thread, `by_given`
 * those with work given.
 */
const Threads = coordinatorPlugin.table("notes", {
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

/** Serves `CoordinatorStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CoordinatorStore, (_params, self) => {
		const coordinators = self.table(Coordinators);
		const threads = self.table(Threads);
		/** The Coordinator's row; refused once it is gone, so nothing is written for one deleted meanwhile. */
		const must = async (tx: Tx, coordinator: CoordinatorId) => {
			const row = await tx.get(coordinators, { coordinator });
			if (row === undefined) throw invalid("args", `coordinator: no coordinator ${coordinator}`);
			return row;
		};
		return {
			coordinators: self.queries(
				coordinators,
				{
					map: ({ coordinator, place, goal, session, making, limit }) => ({
						coordinator,
						place,
						goal,
						session,
						making,
						limit,
					}),
					reads: ["coordinator", "place", "goal", "session", "making", "limit"],
				},
				{
					// The key.
					one: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Coordinators).where((row) => eq(row.coordinator, coordinator)),
					// Index `by_session`.
					ofSession: ({ session }: { session: string }) =>
						query(Coordinators).where((row) => eq(row.session, session)),
				},
			),
			threads: self.queries(
				threads,
				{
					map: ({ coordinator, session, line, resolved, started, givenAt, asking, said }) => ({
						coordinator,
						session,
						line,
						resolved,
						started,
						givenAt,
						asking,
						said,
					}),
					reads: ["coordinator", "session", "line", "resolved", "started", "givenAt", "asking", "said"],
				},
				// The key's first column; sessions' ids sort by when they were made, so the newest come first.
				{
					ofCoordinator: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Threads)
							.where((row) => eq(row.coordinator, coordinator))
							.orderBy((row) => row.session, "desc"),
					// Index `by_given`: those with work given and not reported.
					given: (_args: Record<never, never>) => query(Threads).where((row) => gt(row.givenAt, NO_TIME)),
				},
			),
			put: ({ coordinator, place, goal, limit }, ctx) =>
				self.tx(async (tx) => {
					tx.put(coordinators, { coordinator, place, goal, session: "", making: false, limit });
					return null;
				}, ctx),
			set: ({ coordinator, goal, limit, session, making }, ctx) =>
				self.tx(async (tx) => {
					const row = await must(tx, coordinator);
					tx.put(coordinators, {
						...row,
						goal: goal ?? row.goal,
						limit: limit ?? row.limit,
						session: session ?? row.session,
						making: making ?? row.making,
					});
					return null;
				}, ctx),
			setThread: ({ coordinator, session, line, resolved, started, givenAt, asking, said }, ctx) =>
				self.tx(async (tx) => {
					await must(tx, coordinator);
					const row = (await tx.get(threads, { coordinator, session })) ?? {
						coordinator,
						session,
						line: "",
						resolved: false,
						started: false,
						givenAt: NO_TIME,
						asking: false,
						said: "",
					};
					tx.put(threads, {
						...row,
						line: line ?? row.line,
						resolved: resolved ?? row.resolved,
						started: started ?? row.started,
						givenAt: givenAt ?? row.givenAt,
						asking: asking ?? row.asking,
						said: said ?? row.said,
					});
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					// Both by index `by_session`.
					tx.updateWhere(coordinators, (row) => eq(row.session, session), { session: "" });
					tx.deleteWhere(threads, (row) => eq(row.session, session));
					return null;
				}, ctx),
			clear: ({ coordinator }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(threads, (row) => eq(row.coordinator, coordinator));
					tx.delete(coordinators, { coordinator });
					return null;
				}, ctx),
		};
	});
}
