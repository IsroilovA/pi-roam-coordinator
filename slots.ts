// What the page keeps of the reader's: how much room the panel has beside the chat, and in a workspace whether its
// resolved threads and its instructions from above are unfolded and the thread they just closed, where the focus returns.

import { bool, nullable, num, type SessionId } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { coordinatorPlugin } from "./plugin.ts";

const web = plugin(coordinatorPlugin.name);

/** Whether a workspace's resolved threads show, per workspace, person and device. */
export const ResolvedOpen = web.pageSlot<boolean>("resolved-open", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** Whether the instructions from the places above a workspace show. */
export const AboveOpen = web.pageSlot<boolean>("above-open", { initial: false });

/** The thread closed last in a workspace, until its row has the focus. */
export const ClosedThread = web.pageSlot<SessionId | undefined>("closed-thread", { initial: undefined });

/** The panel's share of the width beside the chat, as the reader dragged it; `null`: as it is at first. */
export const PanelShare = web.pageSlot<number | null>("panel-share", {
	initial: null,
	stored: { version: 1, schema: nullable(num()) },
});
