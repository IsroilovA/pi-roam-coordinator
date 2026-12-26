// Reports that never came: a thread's worker tells the coordinator of a run's end once, right after it, so a worker that
// dies in that moment (or a server going down) loses the report, and the coordinator would wait for good. Work given is
// marked until its report clears it; a thread that has such a mark, does nothing and answered or failed a while ago is
// one of those, and its newest answer is handed over instead. A sweep looks for them once a minute: one read of the
// marks, nothing more while there are none.

import {
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	NO_TIME,
	type PiRoamPrincipal,
	sleep,
} from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import type { CoordinatorId } from "./contract.ts";
import { coordinatorPlugin } from "./plugin.ts";
import { CoordinatorStore } from "./store.ts";
import { hand, type Known, ownOf, standing } from "./threads.ts";

/** How often the sweep looks, and how long after its end a run's report counts as lost. */
const SWEEP_MS = 60_000;

/** The most marks read at once: more threads than work at a time in a Pi. */
const MARKS_MAX = 500;

/** Keeps sweeping while the plugin runs. */
export function serveLateReports(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, coordinatorPlugin.id("late-reports"), (self) => {
		// A sweep that throws runs again after the backoff.
		self.onLive(async (ctx) => {
			for (;;) {
				await sleep(SWEEP_MS, ctx);
				await sweep(SWEEP_MS, ctx);
			}
		});
		return {};
	});
}

/** Hands over what threads finished more than `after` ms ago without a report. */
export async function sweep(after: number, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const store = await ctx.get(CoordinatorStore, {});
	const marks = (await store.threads.given.page({}, MARKS_MAX, ctx)).items;
	const coordinators = new Set<CoordinatorId>(marks.map(({ coordinator }) => coordinator));
	for (const coordinator of coordinators) await makeUp({ store, coordinator }, after, ctx);
}

/** The same for the threads of the Coordinator `known`. */
async function makeUp(known: Known, after: number, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const { store, coordinator } = known;
	const own = await ownOf(known, ctx);
	if (own.session === "") return;
	const { live, notes } = await standing(known, own, ctx);
	for (const { session, name, summary } of live) {
		const note = notes.get(session);
		const givenAt = note?.givenAt ?? NO_TIME;
		if (givenAt === NO_TIME || summary === null || summary.run === "busy") continue;
		const failed = summary.run === "failed" && epochNow() - givenAt >= after;
		if (!failed && (summary.answeredAt < givenAt || epochNow() - summary.answeredAt < after)) continue;
		const { answers } = await (await ctx.get(SessionControl, { session })).answer({ entries: 20 }, ctx);
		const text = failed ? (summary.reason ?? "") : (answers.at(-1)?.text ?? "");
		await hand(
			own,
			{ session, name },
			{ outcome: failed ? "failed" : "answered", text, said: note?.said ?? "", id: `late:${givenAt}` },
			ctx,
		);
		await store.setThread({ coordinator, session, givenAt: NO_TIME, said: "" }, ctx);
	}
}
