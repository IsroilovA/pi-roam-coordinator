// Changes of the workspace's instructions the coordinator asks people for, on the server: what one would change, checked
// before anyone is asked (`proposal`), the ones asked for followed until a person answers (`serveProposals`), and what
// comes of each (`settleProposals`): an approved one is written, which every session here then reads by itself; the
// coordinator is told only of one that isn't.
//
// An approval may come long after the asking, and Pi's rules at that moment count: the approver must still be allowed
// what they approved, and instructions that say something else by now stay as they are. Both are asked right before the
// write; Pi's Instructions take no condition with it, so a change in the very same moment is overwritten, as between two
// people saving at once.
//
// What came of it is kept before it is told, so nothing is written twice: a coordinator that is away hears of it later.

import {
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	type Host,
	invalid,
	mayMake,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type RequestId,
	reportError,
	type ThingId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type InstructionsId, InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { callerKey, makeThing, RequestOutcomeOf, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { coordinatorPlugin } from "./plugin.ts";
import { InstructionsChange } from "./proposal.ts";
import { valueOnce } from "./read-once.ts";
import { isHome, type Known, ownOf } from "./standing.ts";
import { CoordinatorStore, type StoredProposal } from "./store.ts";
import { tellCoordinator } from "./tell-coordinator.ts";
import type { Turns } from "./turns.ts";
import { proposalText } from "./words.ts";

/** What the coordinator asks for: new instructions `name`, or another text for `instructions`. */
export type Proposed = { readonly instructions?: InstructionsId; readonly name?: string; readonly text: string };

/** What `proposed` would change at `place`; refused when it can't be asked for. */
export async function proposal(
	{ instructions, name, text }: Proposed,
	place: WorkspaceId,
	root: Ctx<PiRoamPrincipal>,
): Promise<InstructionsChange> {
	if (text.trim() === "") throw invalid("args", "coordinator: instructions need a text");
	if (instructions === undefined) {
		if (name === undefined) throw invalid("args", "coordinator: new instructions need a `name`");
		return { workspace: place, name, before: "", text };
	}
	const own = await ownInstructions(instructions, place, root);
	if (own === undefined)
		throw invalid(
			"args",
			`coordinator: ${instructions} are no instructions of this workspace. Those from a place above hold for ` +
				"everything there, and a person changes them in that place's settings: propose new ones for here instead, " +
				"or tell the person so.",
		);
	if (own.text === text) throw invalid("args", "coordinator: these instructions say exactly that already");
	return { workspace: place, instructions, name: own.name, before: own.text, text };
}

/** Instructions living at `place`, by name and text, and the way to change them; `undefined` for any others. */
async function ownInstructions(thing: ThingId, place: WorkspaceId, root: Ctx<PiRoamPrincipal>) {
	const things = await root.get(ThingsList, { workspace: place, kind: InstructionsKind.name, from: "here" });
	const row = (await valueOnce(things.list, root)).rows.find((one) => one.thing === thing);
	if (row === undefined) return undefined;
	const edit = withTicks(await root.get(InstructionsKind.contract, { workspace: place, thing: row.thing }), "edit");
	return edit === undefined ? undefined : { name: row.name, text: edit.text.value, edit };
}

/** The most changes followed at once; the sweep sees to any more. */
const FOLLOWED_MAX = 500;

/** Follows every change asked for, so an answer is carried out right away; one that fails is the sweep's to repeat. */
export function serveProposals(host: FacetHost<PiRoamPrincipal>, turns: Turns): void {
	contribute(host, coordinatorPlugin.id("proposals"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const asked = self.liveQuery(self.get(CoordinatorStore, {}).proposals.all, {}, { first: FOLLOWED_MAX });
		self.onLive(async (ctx) => {
			const followed = new Set<RequestId>();
			for (;;) {
				const { rows } = await until(asked, (now) => now.rows.some((row) => !followed.has(row.request)), ctx);
				for (const row of rows) {
					if (followed.has(row.request)) continue;
					followed.add(row.request);
					void follow(runtime.value.host, row, turns, ctx);
				}
			}
		});
	});
}

/** Waits until people answered one, then sees to it. */
async function follow(
	host: Pick<Host<PiRoamPrincipal>, "root">,
	{ coordinator, request }: StoredProposal,
	turns: Turns,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	try {
		await host.root(async (root) => {
			const { outcome } = await root.get(RequestOutcomeOf, { request });
			await until(outcome, ({ kind }) => kind !== "open", root);
		}, ctx);
		// In a scope of its own: nothing it reaches is held longer than it takes.
		await host.root(
			async (root) => settleProposals({ store: await root.get(CoordinatorStore, {}), coordinator, turns }, root),
			ctx,
		);
	} catch (error) {
		if (ctx.abortSignal?.aborted !== true) reportError("coordinator: an answered change of instructions", error, ctx);
	}
}

/** Carries out what people answered of the changes a Coordinator asked for, and tells it of those not written, once. */
export async function settleProposals(known: Known, root: Ctx<PiRoamPrincipal>): Promise<void> {
	const { store, coordinator, turns } = known;
	await turns.in(`proposals:${coordinator}`, async () => {
		const { items } = await store.proposals.ofCoordinator.page({ coordinator }, FOLLOWED_MAX, root);
		for (const { request, news: kept } of items) {
			const outcome = (await root.get(RequestOutcomeOf, { request })).outcome.value;
			if (kept === "" && outcome.kind === "open") continue;
			const news = kept === "" ? await cameOf(outcome, known, request, root) : kept;
			if (news !== undefined) {
				await store.settled({ coordinator, request, news }, root);
				const own = await ownOf(known, root);
				if (!(await isHome(own, root))) continue;
				await tellCoordinator(own, news, `proposal:${request}`, root);
			}
			await store.dropProposal({ coordinator, request }, root);
		}
	});
}

/**
 * Sees to `request`, which ended with `outcome`, and says what the coordinator is told: nothing of a change that is
 * written now, or of one taken back or gone with its session.
 */
async function cameOf(
	outcome: Outcome,
	known: Known,
	request: RequestId,
	root: Ctx<PiRoamPrincipal>,
): Promise<string | undefined> {
	switch (outcome.kind) {
		case "open":
		case "gone":
		case "closed":
			return undefined;
		case "expired":
			return proposalText({ kind: "expired" });
		case "declined":
			return proposalText({ kind: "declined", by: outcome.name, why: outcome.why });
		case "resolved": {
			const [approval] = outcome.answers;
			// Pi forgets the answer of someone removed since: nobody stands behind it any more.
			if (approval === undefined || checkValue(InstructionsChange, outcome.result) !== undefined)
				return proposalText({ kind: "refused", why: "right" });
			// Cast: checked right above.
			const change = outcome.result as InstructionsChange;
			const { place } = await ownOf(known, root);
			const refused = await written(change, { place, request, person: approval.person }, root);
			const { name } = change;
			return refused === undefined
				? undefined
				: proposalText({ kind: "refused", by: approval.name, name, why: refused });
		}
	}
}

/** How a request stands. */
type Outcome = Reference<typeof RequestOutcomeOf>["outcome"]["value"];

/** Why an approved change isn't made: its approver may not any more, or the instructions changed or went. */
export type Refused = "right" | "changed" | "gone";

/** Writes `change`, which `person` approved, at `place`; or why not. */
async function written(
	{ instructions, name, before, text }: InstructionsChange,
	{ place, request, person }: { readonly place: WorkspaceId; readonly request: RequestId; readonly person: PersonId },
	root: Ctx<PiRoamPrincipal>,
): Promise<Refused | undefined> {
	const things = await root.get(Things, {});
	const by = { kind: "person", person } as const;
	const given = (thing: ThingId | WorkspaceId) =>
		things.answerOf({ workspace: place, thing, callerKey: callerKey({ ...by, name: "" }) }, root);
	if (instructions === undefined) {
		if (!mayMake((await given(place))?.makes ?? [], InstructionsKind)) return "right";
		// Keyed: should this be done again, the same ones are found.
		const key = `coordinator:${request}`;
		await makeThing(things, InstructionsKind, { workspace: place, name, input: { text }, by, key }, root);
		return undefined;
	}
	const own = await ownInstructions(instructions, place, root);
	if (own === undefined) return "gone";
	// Done already, by a try that stopped before it was kept.
	if (own.text === text) return undefined;
	if (own.text !== before) return "changed";
	if ((await given(instructions))?.ticks.includes("edit") !== true) return "right";
	await own.edit.set({ text }, root);
	return undefined;
}
