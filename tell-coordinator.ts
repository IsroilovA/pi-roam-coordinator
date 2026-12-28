// What the plugin says to the coordinator by itself, as an input in its chat (`tellCoordinator`): that there is room again,
// that a proposed change of the instructions isn't written. A thread's report goes with an entry of its own (`reports.ts`).

import type { Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { coordinatorPlugin } from "./plugin.ts";
import type { Own } from "./standing.ts";

/**
 * The plugin as who speaks, under the name its card shows: a report's thread, else the coordinator. Roam keeps a
 * plugin's messages through a Stop, unlike another session's, which it drops on the way.
 */
export function authorNamed(name: string) {
	return { kind: "plugin", plugin: coordinatorPlugin.name, name } as const;
}

/** Says `text` to the coordinator, after what it does now; once per `about`, however often it is sent. */
export async function tellCoordinator(
	{ session }: Own,
	text: string,
	about: string,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const control = await root.get(SessionControl, { session });
	const message = {
		text,
		author: authorNamed("Coordinator"),
		requestId: `coordinator:${about}`,
		whenBusy: "followUp",
	} as const;
	await control.send(message, root);
}
