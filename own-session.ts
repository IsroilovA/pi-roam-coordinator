// The coordinator's own session: an ordinary session in the workspace, made by the plugin right after its Coordinator,
// and made anew when someone deletes it for good (in the Archive it stays the coordinator's, and comes back with it).

import {
	type Ctx,
	epochNow,
	isChordError,
	type PiRoamPrincipal,
	sessionOf,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import type { SessionRemovedStep } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CoordinatedWorkspace } from "./contract.ts";
import { MAKER } from "./maker.ts";
import { CoordinatorStore, type StoredCoordinator } from "./store.ts";

/** The coordinator's session's name; people rename it as any session. */
const SESSION_NAME = "Coordinator";

/** Makes the session of the Coordinator `row` and records it: once, also when an earlier make stopped in between. */
export async function makeOwnSession(row: StoredCoordinator, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const { coordinator, place } = row;
	const store = await ctx.get(CoordinatorStore, {});
	const earlier = row.making ? await unrecorded(row, ctx) : undefined;
	await store.set({ coordinator, making: true }, ctx);
	const session = earlier ?? (await made(place, ctx));
	await store.set({ coordinator, session, making: false }, ctx);
	const facts = { row: place, touchedAt: epochNow(), summary: { session } };
	await setRowFacts(await ctx.get(Things, {}), CoordinatedWorkspace, facts, ctx);
}

/** Says that something was said or done in the coordinated workspace `place`: lists show when. */
export async function touched(place: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	await setRowFacts(await ctx.get(Things, {}), CoordinatedWorkspace, { row: place, touchedAt: epochNow() }, ctx);
}

/** A session removed for good: what was kept of it as a thread goes, and a coordinator that lost its own gets another. */
export const ownSessionRemoved: SessionRemovedStep = async (session, ctx) => {
	const store = await ctx.get(CoordinatorStore, {});
	const lost = (await store.coordinators.ofSession.page({ session }, 10, ctx)).items;
	await store.forget({ session }, ctx);
	for (const row of lost)
		try {
			await makeOwnSession({ ...row, session: "" }, ctx);
		} catch (error) {
			// Its workspace went with it: nothing to make it in.
			if (!isChordError(error, "forbidden") && !isChordError(error, "invalid")) throw error;
		}
};

/** A new session for the coordinator at `workspace`: shared, so everyone in the workspace talks to it, and nobody's own. */
async function made(workspace: StoredCoordinator["place"], ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(Things, {});
	const args = { workspace, name: SESSION_NAME, input: { shared: true }, by: MAKER };
	return sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
}

/** The session an earlier make left at its place without recording it, if there is one. */
async function unrecorded({ place }: StoredCoordinator, ctx: Ctx<PiRoamPrincipal>) {
	const children = await (await ctx.get(Workspace, { workspace: place })).children.watch(ctx);
	const row = children.value.rows.find(({ kind, name }) => kind === SessionWorkspace.name && name === SESSION_NAME);
	await children.stop();
	return row === undefined ? undefined : sessionOf(row.workspace);
}
