// The coordinator's own session has one home: its chat with the threads beside it. Wherever a link names the session
// alone (its row in the sidebar, a notification, the Inbox), Coding would show the chat without them, so the page goes on
// to the workspace, in place. An address of something in the session (a message, a view beside it, its Settings) stays.

import { sessionOf } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { useLinks, usePageView, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { CoordinatedWorkspace } from "./contract.ts";

const ACTIVITY = ["activity"] as const;

/** Goes on from a coordinator's own session to its workspace (see the file's head); draws nothing. */
export function OwnSessionHome() {
	const page = usePageView();
	const links = useLinks();
	const at = page.kind === "app" && page.app.id === CodingApp && page.piece.length === 0 ? page : undefined;
	const place = at?.path.at(-2);
	const coordinated =
		at?.target?.kind === "workspace" && place?.kind === CoordinatedWorkspace.name && place.present
			? place.workspace
			: undefined;
	const session = coordinated === undefined ? undefined : at?.path.at(-1)?.workspace;
	const hold = useWorkspace(coordinated, ACTIVITY);
	// Cast: the things layer checks a workspace's summary against its kind's in use, `CoordinatedSummary`.
	const summary = hold.kind === "ready" ? (hold.held.data.activity.summary as { session: string } | null) : null;
	const own = session !== undefined && summary?.session === sessionOf(session);
	useEffect(() => {
		if (own && coordinated !== undefined) links.replace({ kind: "workspace", workspace: coordinated });
	}, [own, coordinated, links]);
	return null;
}
