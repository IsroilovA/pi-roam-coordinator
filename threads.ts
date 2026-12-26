// What a Coordinator does on the server, as the server: starting a thread, giving one more to do, stopping and reading
// one, listing them, and taking a thread's report. A thread is a session right below the Coordinator's place that isn't
// Private: a session someone made Private is theirs, so the coordinator doesn't list, read or hear of it. Threads are
// made by the plugin, never in a person's name, so a make gives nobody a role: who may use one is the workspace's.
//
// The limit is kept here, by counting before a thread is given work; work given but not under way yet counts too, and
// a thread whose run just ended gets a moment to say so before a start is refused.

import {
	BACKGROUND_CONTEXT,
	type Caller,
	type Ctx,
	epochNow,
	forbidden,
	type Host,
	invalid,
	isChordError,
	type KindName,
	NO_TIME,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	sleep,
	ThingsList,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, RequestOutcomeOf, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, type SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type CoordinatorId,
	type Made,
	type Outcome,
	RESULT_KINDS,
	type Report,
	ReportEntry,
	type Said,
	type ThreadLook,
} from "./contract.ts";
import { MAKER } from "./maker.ts";
import { touched } from "./own-session.ts";
import type { CoordinatorStore } from "./store.ts";
import { answeredLine, briefText, lineOf, reportText, saidText, wroteLine } from "./words.ts";

/** A Coordinator as the server knows it: its id and the store it is kept in. */
export type Known = { readonly store: Reference<typeof CoordinatorStore>; readonly coordinator: CoordinatorId };

/** What acting for a Coordinator needs: it, the server's host and who calls. */
export type Acting = Known & {
	readonly host: () => Pick<Host<PiRoamPrincipal>, "root">;
	readonly caller: Caller;
};

/** How long work given counts as under way before the thread's session says it works. */
const GIVEN_MS = 60_000;

/** How long a start at the limit waits for a thread that just reported to be shown as done. */
const SETTLE_MS = 3_000;

/** How often it looks meanwhile. */
const SETTLE_STEP_MS = 100;

/** The starts and wakes under way of each Coordinator, one after another: each counts what the one before began. */
const turns = new Map<CoordinatorId, Promise<unknown>>();

/** A thread as the server reads it: its session, its name and its run. */
type Live = {
	readonly session: SessionId;
	readonly name: string;
	readonly summary: SessionSummary | null;
	readonly touchedAt: ThreadLook["lastActivityAt"];
};

/** Runs `act` as the server for the Coordinator's own session; refused for any other caller. */
function asCoordinator<T>(
	acting: Acting,
	act: (own: Own, root: Ctx<PiRoamPrincipal>) => Promise<T>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<T> {
	return acting.host().root(async (root) => {
		const own = await ownOf(acting, root);
		if (acting.caller.kind !== "agent" || acting.caller.session !== own.session)
			throw forbidden("coordinator: only the workspace's coordinator does this");
		return act(own, root);
	}, ctx);
}

/** A Coordinator's place, session (`""` while it is being made) and limit. */
export type Own = { readonly place: WorkspaceId; readonly session: SessionId; readonly limit: number };

/** The row of `known`. */
export async function ownOf({ store, coordinator }: Known, root: Ctx<PiRoamPrincipal>): Promise<Own> {
	const row = (await store.coordinators.one.page({ coordinator }, 1, root)).items[0];
	if (row === undefined) throw invalid("args", `coordinator: no coordinator ${coordinator}`);
	// `""` while its session is being made: no session's id, so nothing equals it.
	return { place: row.place, session: row.session as SessionId, limit: row.limit };
}

/** Starts a thread (see `CoordinatorKind.start`). */
export function start(
	acting: Acting,
	args: {
		readonly title: string;
		readonly brief: string;
		readonly words?: string;
		readonly model?: ModelChoice;
	},
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ thread: SessionId }> {
	return inTurn(acting.coordinator, () =>
		asCoordinator(
			acting,
			async (own, root) => {
				await roomFor(acting, own, undefined, root);
				const { workspace } = await makeWorkspace(
					await root.get(Things, {}),
					SessionWorkspace,
					{
						workspace: own.place,
						name: args.title,
						// Shared whatever the defaults say: everyone in the workspace sees what the coordinator starts.
						input: { shared: true, ...(args.model === undefined ? {} : { model: args.model }) },
						by: MAKER,
					},
					root,
				);
				const thread = sessionOf(workspace);
				const { coordinator } = acting;
				await acting.store.setThread(
					{ coordinator, session: thread, started: true, givenAt: epochNow(), line: lineOf(args.brief) },
					root,
				);
				try {
					await send(own, thread, briefText(args.brief, args.words), `coordinator:start:${thread}`, false, root);
				} catch (error) {
					await acting.store.setThread({ coordinator, session: thread, givenAt: NO_TIME }, root);
					const why = error instanceof Error ? error.message : String(error);
					throw invalid(
						"args",
						`coordinator: thread ${thread} was made but did not take its brief (${why}): tell it.`,
					);
				}
				return { thread };
			},
			ctx,
		),
	);
}

/** Gives a thread more (see `CoordinatorKind.tell`); one that doesn't work now begins to, so it needs room. */
export function tell(
	acting: Acting,
	{ thread, message, steer }: { readonly thread: SessionId; readonly message: string; readonly steer?: boolean },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<null> {
	return inTurn(acting.coordinator, () =>
		asCoordinator(
			acting,
			async (own, root) => {
				await threadAt(own, thread, root);
				await roomFor(acting, own, thread, root);
				await acting.store.setThread(
					{
						coordinator: acting.coordinator,
						session: thread,
						resolved: false,
						givenAt: epochNow(),
						line: lineOf(message),
					},
					root,
				);
				await send(own, thread, message, `coordinator:tell:${crypto.randomUUID()}`, steer === true, root);
				return null;
			},
			ctx,
		),
	);
}

/** Stops what a thread does now. */
export function stop(acting: Acting, thread: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<{ stopped: boolean }> {
	return asCoordinator(
		acting,
		async (own, root) => {
			await threadAt(own, thread, root);
			return (await root.get(SessionControl, { session: thread })).stop({}, root);
		},
		ctx,
	);
}

/** A thread's newest answers. */
export function answers(
	acting: Acting,
	{ thread, entries }: { readonly thread: SessionId; readonly entries?: number },
	ctx: Ctx<PiRoamPrincipal>,
) {
	return asCoordinator(
		acting,
		async (own, root) => {
			await threadAt(own, thread, root);
			const control = await root.get(SessionControl, { session: thread });
			return control.answer(entries === undefined ? {} : { entries }, root);
		},
		ctx,
	);
}

/** The threads as they stand, the last active first. */
export function look(
	acting: Acting,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ limit: number; working: number; threads: ThreadLook[] }> {
	return asCoordinator(
		acting,
		async (own, root) => {
			const { live, notes, working } = await standing(acting, own, root);
			const threads = live
				.map(({ session, name, summary, touchedAt }): ThreadLook => {
					const note = notes.get(session);
					return {
						thread: session,
						name,
						state: working.has(session) ? "working" : note?.asking === true ? "asking" : stateOf(summary),
						line: note?.line ?? "",
						said: note?.said ?? "",
						resolved: note?.resolved ?? false,
						startedBy: note?.started === true ? "coordinator" : "person",
						lastActivityAt: touchedAt,
					};
				})
				.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
			return { limit: own.limit, working: working.size, threads };
		},
		ctx,
	);
}

/** A thread's own line; refused for a session that is no thread of this Coordinator. */
export function note(acting: Acting, line: string, ctx: Ctx<PiRoamPrincipal>): Promise<null> {
	return acting.host().root(async (root) => {
		const { caller, store, coordinator } = acting;
		const own = await ownOf(acting, root);
		if (caller.kind !== "agent" || caller.session === own.session)
			throw forbidden("coordinator: a thread notes where it stands");
		await threadAt(own, caller.session, root);
		await store.setThread({ coordinator, session: caller.session, line: lineOf(line) }, root);
		return null;
	}, ctx);
}

/**
 * Marks a thread resolved, or opens it again: a person's to do, and among the agents the coordinator's alone (each
 * thread's agents hold the same tick).
 */
export function resolve(
	acting: Acting,
	{ thread, resolved }: { readonly thread: SessionId; readonly resolved: boolean },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<null> {
	const { caller, coordinator, store } = acting;
	return acting.host().root(async (root) => {
		const own = await ownOf(acting, root);
		if (caller.kind === "agent" && caller.session !== own.session)
			throw forbidden("coordinator: only the workspace's coordinator resolves threads");
		const at = await placed(thread, root);
		if (
			thread === own.session ||
			at === undefined ||
			at.parent !== own.place ||
			(caller.kind === "agent" && at.private)
		)
			throw notThread(thread);
		return store.setThread({ coordinator, session: thread, resolved }, root);
	}, ctx);
}

/**
 * Takes the end of a run of the calling session: its line, its work done, and, unless it only answered people writing
 * in the thread itself (`direct`) or was stopped, its words to the coordinator. A thread that ran on is no longer
 * resolved; one stopped stays as it was. A run of the coordinator's own only says that something happened; nothing for a
 * session elsewhere, or a Private one, whose line goes too.
 *
 * It takes no context of its caller's: a worker with nothing left to do stops by itself, which may be while the
 * coordinator's is still starting, and what was told by then must not be lost with it.
 */
export function reported(acting: Acting, end: Report): Promise<null> {
	return acting.host().root(async (root) => {
		const { caller, store, coordinator } = acting;
		const own = await ownOf(acting, root);
		if (caller.kind !== "agent") return null;
		const session = caller.session;
		const at = await placed(session, root);
		if (at === undefined || at.parent !== own.place) return null;
		if (session === own.session) {
			await touched(own.place, root);
			return null;
		}
		if (at.private) {
			const gone = { givenAt: NO_TIME, line: "", asking: false, said: "" };
			return store.setThread({ coordinator, session, ...gone }, root);
		}
		await touched(own.place, root);
		const row = (await standing(acting, own, root)).notes.get(session);
		const said = saidText([row?.said ?? "", ...(await Promise.all(end.said.map((one) => saidLine(one, row, root))))]);
		const line = end.outcome === "stopped" ? "" : lineOf(end.text);
		// A person who writes in a thread that waits for an answer answers it, with or without its card.
		const answered = row?.asking === true && end.said.length > 0;
		// Nothing to tell, or nobody: kept for the next report. A thread that just asked a person is in their overview; the
		// coordinator hears of it with their answer.
		const quiet = end.outcome === "stopped" || end.asked || (end.direct && !answered);
		const tells = !quiet && own.session !== "" && (await placed(own.session, root)) !== undefined;
		await store.setThread(
			{
				coordinator,
				session,
				asking: end.asking,
				said,
				...(tells ? {} : { givenAt: NO_TIME }),
				...(end.outcome === "stopped" ? {} : { resolved: false }),
				...(line === "" ? {} : { line }),
			},
			root,
		);
		if (!tells) return null;
		// The mark of work given goes only once the coordinator has the report: one that fails here is made up for
		// (`late-reports.ts`).
		await hand(own, { session, name: at.name }, { ...end, said, id: end.run }, root);
		await store.setThread({ coordinator, session, givenAt: NO_TIME, said: "" }, root);
		return null;
	}, BACKGROUND_CONTEXT);
}

/** `one` as a line for the coordinator: who said what, an answer with the words the thread asked with. */
async function saidLine(one: Said, row: ThreadRow | undefined, root: Ctx<PiRoamPrincipal>): Promise<string> {
	if (one.kind === "wrote") return wroteLine(one.name, one.text);
	const { outcome } = await root.get(RequestOutcomeOf, { request: one.request });
	const settled = outcome.value;
	const names = settled.kind === "resolved" ? settled.answers.flatMap(({ name }) => name ?? []) : [];
	return answeredLine(names, row?.asking === true ? row.line : "", one.text);
}

/** A thread's row as the store gives it. */
type ThreadRow = Awaited<ReturnType<typeof standing>>["notes"] extends Map<SessionId, infer R> ? R : never;

/** Puts what thread `thread` came to before the coordinator, with what people said in it, once per `id`. */
export async function hand(
	own: Own,
	thread: { readonly session: SessionId; readonly name: string },
	end: { readonly outcome: Outcome; readonly text: string; readonly said: string; readonly id: string },
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const { session, name } = thread;
	const { outcome, text, said, id } = end;
	const made = await madeIn(session, root);
	await (await root.get(SessionControl, { session: own.session })).send(
		{
			text: reportText({ thread: session, name, outcome, text, said, made }),
			entry: { kind: ReportEntry.kind, data: { thread: session, outcome, text, made } },
			author: { kind: "agent", session, name },
			requestId: `coordinator:report:${session}:${id}`,
			whenBusy: "followUp",
		},
		root,
	);
}

/** The most things a report links: beyond that the Context tab is the place. */
const MADE_MAX = 5;

/** A things list's filter for every kind. */
const ANY_KIND = "" as KindName;

/** What people can open of what lives in `session`: its documents, widgets and boards, the newest first. */
async function madeIn(session: SessionId, root: Ctx<PiRoamPrincipal>): Promise<Made[]> {
	const things = await root.get(ThingsList, { workspace: placeOf(session), kind: ANY_KIND, from: "here" });
	const listed = await things.list.watch(root);
	const { rows } = listed.value;
	await listed.stop();
	const kinds = new Set<string>(RESULT_KINDS.map((kind) => kind.name));
	return rows
		.filter(({ kind }) => kinds.has(kind))
		.sort((a, b) => (a.thing < b.thing ? 1 : -1))
		.slice(0, MADE_MAX)
		.map(({ thing, kind, name }) => ({ thing, kind, name }));
}

/** Session `session` as the workspace it is, by the same id. */
function placeOf(session: SessionId): WorkspaceId {
	return session as unknown as WorkspaceId;
}

/** Runs `act` after the Coordinator's starts and wakes before it, so each counts what they began. */
async function inTurn<T>(coordinator: CoordinatorId, act: () => Promise<T>): Promise<T> {
	const before = turns.get(coordinator);
	const mine = (before ?? Promise.resolve()).then(act, act);
	const settled = mine.catch(() => undefined);
	turns.set(coordinator, settled);
	try {
		return await mine;
	} finally {
		if (turns.get(coordinator) === settled) turns.delete(coordinator);
	}
}

/** Refuses when giving `thread` (none: a new one) work now would have more threads work than the limit allows. */
async function roomFor(acting: Acting, own: Own, thread: SessionId | undefined, root: Ctx<PiRoamPrincipal>) {
	const until = epochNow() + SETTLE_MS;
	let { working } = await standing(acting, own, root);
	while (working.size >= own.limit) {
		if (thread !== undefined && working.has(thread)) return;
		if (epochNow() >= until) throw full(working.size, own.limit);
		// A report comes before the thread's session is shown as idle: the start it leads to waits for that.
		await sleep(SETTLE_STEP_MS, root);
		({ working } = await standing(acting, own, root));
	}
}

/** The refusal at the limit, telling the agent what to do. */
function full(working: number, limit: number) {
	return invalid(
		"args",
		`coordinator: ${working} threads work now, and this workspace allows ${limit} at once (a person changes ` +
			"it in the Coordinator's settings). Wait for a report, then start this one.",
	);
}

/** The threads now, the notes on them, and which of them work (a run under way, or work just given). */
export async function standing({ store, coordinator }: Known, own: Own, root: Ctx<PiRoamPrincipal>) {
	const live = await threadsOf(own, root);
	const noted = (await store.threads.ofCoordinator.page({ coordinator }, NOTES_MAX, root)).items;
	const notes = new Map(noted.map((row) => [row.session, row]));
	const since = epochNow() - GIVEN_MS;
	const working = new Set(
		live
			.filter(({ session, summary }) => {
				const givenAt = notes.get(session)?.givenAt ?? NO_TIME;
				return summary?.run === "busy" || givenAt > since;
			})
			.map(({ session }) => session),
	);
	return { live, notes, working };
}

/** The most notes read at once: far above the sessions a workspace holds unarchived. */
const NOTES_MAX = 1_000;

/** The sessions right below the place, but the coordinator's and Private ones. */
async function threadsOf({ place, session: own }: Own, root: Ctx<PiRoamPrincipal>): Promise<readonly Live[]> {
	const children = await (await root.get(Workspace, { workspace: place })).children.watch(root);
	const { rows } = children.value;
	await children.stop();
	return rows.flatMap((row): Live[] => {
		if (row.kind !== SessionWorkspace.name || row.presence.kind !== "present" || row.presence.access.private)
			return [];
		const session = sessionOf(row.workspace);
		if (session === own) return [];
		// Cast: the things layer checks a session's summary against its kind's in use, `SessionSummary`.
		const summary = row.presence.summary as SessionSummary | null;
		return [{ session, name: row.name, summary, touchedAt: row.presence.touchedAt }];
	});
}

/** Refuses a session that is no thread of the Coordinator: elsewhere, archived, the coordinator's own, or Private. */
async function threadAt(own: Own, thread: SessionId, root: Ctx<PiRoamPrincipal>): Promise<void> {
	const at = await placed(thread, root);
	if (thread === own.session || at === undefined || at.parent !== own.place) throw notThread(thread);
	// Its id was given to the coordinator while it was shared, so this says nothing it didn't know.
	if (at.private)
		throw forbidden(
			`coordinator: someone made thread ${thread} Private: you can't see or message it. Tell people so and ask how to ` +
				"go on; start no other thread on the same work by yourself.",
		);
}

/** The refusal of a session that is no thread. */
function notThread(thread: SessionId) {
	return invalid("args", `coordinator: ${thread} is no thread of this workspace (look lists them)`);
}

/** Where session `session` is, its name and whether it is Private; `undefined` when it is archived or gone. */
async function placed(session: SessionId, root: Ctx<PiRoamPrincipal>) {
	try {
		const info = (await root.get(Workspace, { workspace: placeOf(session) })).info.value;
		return { parent: info.parent, name: info.name, private: info.present && info.private };
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

/** Sends `text` to `thread` as the coordinator's agent. */
async function send(
	own: Own,
	thread: SessionId,
	text: string,
	requestId: string,
	steer: boolean,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	await (await root.get(SessionControl, { session: thread })).send(
		{
			text,
			author: { kind: "agent", session: own.session, name: "Coordinator" },
			requestId,
			whenBusy: steer ? "steer" : "followUp",
		},
		root,
	);
}

/** A session's run as the agents read it. */
function stateOf(summary: SessionSummary | null): ThreadLook["state"] {
	if (summary === null) return "idle";
	return summary.run === "busy" ? "working" : summary.run;
}
