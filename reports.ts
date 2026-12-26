// How threads' work reaches the coordinator. A thread's history is the only source (`ThreadHistory`): per thread the
// store knows the last run taken from it. Taking the runs after that one and keeping a report of each that is worth one
// happens in one transaction (`takeRuns`); a report goes once the coordinator's session took it (`deliver`), named by
// its run, so one sent again is placed once. Whatever happens in between, the next look goes on from there.
//
// Three things make it look: a run's end (`ended`, from the thread's worker), the plugin's start, and a sweep once a
// minute, which reads only the threads that did something since. The sweep also mends what else can go missing while
// the plugin is off: the coordinator's own session (`own-session.ts`), sessions that left or came back.

import {
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	type FacetHost,
	type Host,
	NO_TIME,
	type PiRoamPrincipal,
	type RequestId,
	reportError,
	type SessionId,
	sleep,
} from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { ReportEntry } from "./contract.ts";
import { madeIn } from "./made.ts";
import { type Question, type Run, type Said, ThreadHistory } from "./own.ts";
import { keepOwnSession, touched } from "./own-session.ts";
import { coordinatorPlugin } from "./plugin.ts";
import { isBusy, isHome, type Known, type Live, type Own, ownOf, placed, rowsOf, sessionsAt } from "./standing.ts";
import { CoordinatorStore, type StoredReport, type StoredThread, UNKNOWN } from "./store.ts";
import { hasRoom } from "./threads.ts";
import type { Turns } from "./turns.ts";
import { lineOf, ROOM_TEXT, reportText, saidText, settledLine, wroteLine } from "./words.ts";

/** How often the sweep looks. */
const SWEEP_MS = 60_000;

/** Sweeps at the plugin's start and once a minute from then on. */
export function serveReports(host: FacetHost<PiRoamPrincipal>, turns: Turns): void {
	contribute(host, coordinatorPlugin.id("reports"), (self) => {
		self.onLive(async (ctx) => {
			for (;;) {
				await sweep(turns, ctx);
				await sleep(SWEEP_MS, ctx);
			}
		});
		return {};
	});
}

/** Looks after every Coordinator once; what fails for one is reported and tried again at the next sweep. */
export async function sweep(turns: Turns, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const store = await ctx.get(CoordinatorStore, {});
	let after: string | undefined;
	do {
		const page = await store.coordinators.all.page({}, 100, ctx, after === undefined ? {} : { after });
		for (const { coordinator } of page.items)
			await tryTo("a sweep", ctx, () => sweepOne({ store, coordinator, turns }, ctx));
		after = page.next;
	} while (after !== undefined);
}

/** Runs `act`; a failure is reported, but not once `ctx` ended. */
async function tryTo(what: string, ctx: Ctx<PiRoamPrincipal>, act: () => Promise<void>): Promise<void> {
	try {
		await act();
	} catch (error) {
		if (ctx.abortSignal?.aborted === true) throw error;
		reportError(`coordinator: ${what}`, error, ctx);
	}
}

/** The sweep of one Coordinator (see the file's head); nothing while its workspace is archived. */
async function sweepOne(known: Known, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const { place } = await ownOf(known, ctx);
	if ((await placed(place, ctx)) === undefined) return;
	await keepOwnSession(known, ctx);
	const live = await sessionsAt(await ownOf(known, ctx), ctx);
	const rows = await rowsOf(
		known,
		live.map(({ session }) => session),
		ctx,
	);
	for (const one of live) await tryTo("reading a thread", ctx, () => lookAt(known, one, rows.get(one.session), ctx));
	await letGoOfAbsent(known, new Set(live.map(({ session }) => session)), ctx);
	await deliver(known, ctx);
}

/** Takes the runs of thread `live` if it did something since they were last taken. */
async function lookAt(known: Known, live: Live, row: StoredThread | undefined, ctx: Ctx<PiRoamPrincipal>) {
	const { store, coordinator } = known;
	const { session, touchedAt } = live;
	// Nothing known of it: its first run from now on makes it known.
	if (row === undefined) return;
	if (live.private) {
		if (row.taken !== UNKNOWN || row.line !== "") await store.letGo({ coordinator, session, here: true }, ctx);
		return;
	}
	if (!row.here) await store.setThread({ coordinator, session, here: true }, ctx);
	if (row.taken === UNKNOWN || isBusy(live) || row.touchedAt === touchedAt) return;
	await takeRuns(known, session, undefined, ctx);
	await store.setThread({ coordinator, session, touchedAt }, ctx);
}

/**
 * Marks the threads that aren't in the workspace any more. An archived one comes back as it was; of one that lives
 * elsewhere now the coordinator hears nothing more, also not of what it did there once it is back.
 */
async function letGoOfAbsent(known: Known, live: ReadonlySet<SessionId>, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const { store, coordinator } = known;
	const absent: SessionId[] = [];
	let after: string | undefined;
	do {
		const page = await store.threads.here.page({ coordinator }, 500, ctx, after === undefined ? {} : { after });
		for (const { session } of page.items) if (!live.has(session)) absent.push(session);
		after = page.next;
	} while (after !== undefined);
	for (const session of absent)
		if ((await placed(session, ctx)) === undefined) await store.setThread({ coordinator, session, here: false }, ctx);
		else await store.letGo({ coordinator, session, here: false }, ctx);
}

/**
 * A run of session `session` ended, `from` its first entry where the worker knows it. Nothing for a session elsewhere;
 * a Private one is let go of; one of the coordinator's own only says that something happened.
 *
 * It takes no context of its caller's: a worker with nothing left to do stops by itself, which may be while the
 * coordinator's is still starting, and must not take this with it.
 */
export function ended(
	host: Pick<Host<PiRoamPrincipal>, "root">,
	known: Known,
	{ session, from }: { readonly session: SessionId; readonly from: number | undefined },
): Promise<null> {
	return host.root(async (root) => {
		const own = await ownOf(known, root);
		const at = await placed(session, root);
		if (at === undefined || at.parent !== own.place) return null;
		if (at.private) {
			await known.store.letGo({ coordinator: known.coordinator, session, here: true }, root);
			// It may have held the limit (`standing`).
			await deliver(known, root);
			return null;
		}
		await touched(own.place, root);
		if (session === own.session) return null;
		await takeRuns(known, session, from, root);
		await deliver(known, root);
		return null;
	}, BACKGROUND_CONTEXT);
}

/**
 * Takes the runs of `session` that ended since the last one taken and keeps their reports. A thread new here is taken
 * from its run beginning at `from` on: what it did before it came is not this workspace's.
 */
async function takeRuns(
	known: Known,
	session: SessionId,
	from: number | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const { store, coordinator, turns } = known;
	await turns.in(`take:${coordinator}:${session}`, async () => {
		for (let more = true; more; ) {
			const row = (await rowsOf(known, [session], ctx)).get(session);
			const taken = row?.taken ?? UNKNOWN;
			if (taken === UNKNOWN && from === undefined) return;
			const after = taken === UNKNOWN ? from! - 1 : taken;
			const history = await ctx.get(ThreadHistory, { session });
			const read = await history.since({ after }, ctx);
			more = read.more;
			if (read.runs.length === 0) return;
			const next = await told(read.runs, row, ctx);
			if (!(await store.take({ coordinator, session, from: taken, ...next }, ctx))) return;
		}
	});
}

/** The most questions kept of a thread until their end shows in its history. */
const QUESTIONS_KEPT = 20;

/** What a thread's row and the reports become with `runs`, the oldest first, after `row`. */
async function told(runs: readonly Run[], row: StoredThread | undefined, ctx: Ctx<PiRoamPrincipal>) {
	const reports: Omit<StoredReport, "coordinator" | "session">[] = [];
	let { said, line, resolved, givenAt, questions, asking: waited } = row ?? NOTHING_KNOWN;
	for (const run of runs) {
		questions = [...questions, ...run.asks];
		said = saidText(said, await Promise.all(run.said.map((one) => lineSaid(one, questions, ctx))));
		const settled = new Set(run.said.flatMap((one) => (one.kind === "settled" ? [one.request] : [])));
		questions = questions.filter(({ request }) => !settled.has(request)).slice(-QUESTIONS_KEPT);
		if (run.toldAt >= givenAt) givenAt = NO_TIME;
		// Work, or a person's words in a thread that waited for an answer: they answer it, with or without its card.
		const worth = run.work || (waited && run.said.some(({ kind }) => kind === "wrote"));
		waited = questions.length > 0;
		if (run.outcome === "stopped" || !run.news) continue;
		resolved = false;
		line = lineOf(run.text) || line;
		// One that ends with a question waits for a person, in their list; the coordinator hears of it with the answer.
		if (!worth || run.asks.some(({ request }) => !settled.has(request))) continue;
		reports.push({ run: run.run, outcome: run.outcome, text: run.text, said });
		said = "";
	}
	const asking = await anyOpen(questions, ctx);
	return { said, line, resolved, givenAt, questions, asking, taken: runs.at(-1)!.run, here: true, reports };
}

/** What a thread new here starts from. */
const NOTHING_KNOWN: Pick<StoredThread, "said" | "line" | "resolved" | "givenAt" | "questions" | "asking"> = {
	said: "",
	line: "",
	resolved: false,
	givenAt: NO_TIME,
	questions: [],
	asking: false,
};

/** Whether one of `questions` still waits for a person. */
async function anyOpen(questions: readonly Question[], ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const outcomes = await Promise.all(questions.map(({ request }) => outcomeOf(request, ctx)));
	return outcomes.some(({ kind }) => kind === "open");
}

/** How request `request` stands. */
async function outcomeOf(request: string, ctx: Ctx<PiRoamPrincipal>) {
	// Cast: a request's id, as Roam wrote it into the history.
	return (await ctx.get(RequestOutcomeOf, { request: request as RequestId })).outcome.value;
}

/** What a person did in a thread, as a line for the coordinator; `""` for a question taken back. */
async function lineSaid(one: Said, questions: readonly Question[], ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	if (one.kind === "wrote") return wroteLine(one);
	if (one.status === "closed") return "";
	const outcome = await outcomeOf(one.request, ctx);
	const names =
		outcome.kind === "resolved"
			? outcome.answers.flatMap(({ name }) => name ?? [])
			: outcome.kind === "declined"
				? [outcome.name ?? ""].filter((name) => name !== "")
				: [];
	const question = questions.find(({ request }) => request === one.request);
	return settledLine({ names, question, status: one.status, answer: one.answer });
}

/**
 * Delivers the reports kept, each thread's in order, then tells of room for work that was refused. Only while the
 * coordinator's session is in its workspace: one that was moved, archived or is being made anew gets nothing, and the
 * reports stay.
 */
export async function deliver(known: Known, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const { store, coordinator, turns } = known;
	await turns.in(`deliver:${coordinator}`, async () => {
		const own = await ownOf(known, ctx);
		if (!(await isHome(own, ctx))) return;
		for (;;) {
			const { items, next } = await store.reports.ofCoordinator.page({ coordinator }, 50, ctx);
			for (const report of items) {
				await send(own, report, ctx);
				const { session, run } = report;
				await store.delivered({ coordinator, session, run }, ctx);
				// A report makes the coordinator look at what is left anyway.
				if (own.refusedAt !== NO_TIME) await store.set({ coordinator, refusedAt: NO_TIME }, ctx);
			}
			if (next === undefined) break;
		}
		await tellRoom(known, ctx);
	});
}

/**
 * Puts a thread's report before the coordinator, once per run. Nothing of a thread that was made Private or moved away
 * since; one archived meanwhile did its work all the same.
 */
async function send(own: Own, { session, run, outcome, text, said }: StoredReport, ctx: Ctx<PiRoamPrincipal>) {
	const at = await placed(session, ctx);
	if (at !== undefined && (at.private || at.parent !== own.place)) return;
	const name = at?.name ?? "An archived thread";
	const made = at === undefined ? [] : await madeIn(session, ctx);
	await (await ctx.get(SessionControl, { session: own.session })).send(
		{
			text: reportText({ thread: session, name, outcome, text, said, made }),
			entry: { kind: ReportEntry.kind, data: { thread: session, outcome, text, made } },
			author: { kind: "agent", session, name },
			requestId: `coordinator:report:${session}:${run}`,
			whenBusy: "followUp",
		},
		ctx,
	);
}

/** Tells the coordinator once that there is room, when it was refused some and no report told it to look again. */
async function tellRoom(known: Known, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const own = await ownOf(known, ctx);
	if (own.refusedAt === NO_TIME) return;
	if (!(await hasRoom(known, own, undefined, ctx))) return;
	await (await ctx.get(SessionControl, { session: own.session })).send(
		{
			text: ROOM_TEXT,
			author: { kind: "plugin", plugin: coordinatorPlugin.name, name: "Coordinator" },
			requestId: `coordinator:room:${own.refusedAt}`,
			whenBusy: "followUp",
		},
		ctx,
	);
	await known.store.set({ coordinator: known.coordinator, refusedAt: NO_TIME }, ctx);
}
