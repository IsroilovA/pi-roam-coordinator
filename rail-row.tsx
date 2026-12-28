// A coordinator's row in Coding's sidebar says how it stands, so the reader need neither open nor unfold it: how many of
// its threads wait for them, else that something is at work there, the coordinator or a thread.

import { sessionOf, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeldEach, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { useMemo } from "react";
import styles from "./coordinator.module.css";
import { messages } from "./messages.ts";
import { StatusMark } from "./status-mark.tsx";
import { useWaiting } from "./waiting.ts";

const INFO = ["info"] as const;

/** The row's end: the badge while something waits, the comet while something works, else nothing. */
export function CoordinatorRowEnd({ row }: { readonly row: RailRow }) {
	const { t } = useMessages(messages);
	const waiting = useWaiting();
	const sessions = useMemo(() => [...waiting.keys()].map((session) => ({ workspace: session })), [waiting]);
	// Only sessions that ask something are read, for the place each is in: nothing at all while nobody asks.
	const places = useHeldEach(Workspace, sessions, INFO);
	// Cast: the things layer checks a workspace's summary against its kind's in use, `CoordinatedSummary`.
	const presence = row.kind === "workspace" && row.presence.kind === "present" ? row.presence : undefined;
	const summary = (presence?.summary ?? null) as { session: string } | null;
	// The coordinator's own session is no thread: what it asks stands in the chat, and in the Inbox.
	const count = places.filter(
		(place) =>
			place.kind === "ready" &&
			place.held.data.info.parent === row.workspace &&
			sessionOf(place.held.data.info.workspace) !== summary?.session,
	).length;
	if (presence === undefined) return null;
	return count === 0 ? (
		<Working workspace={row.workspace} />
	) : (
		<span
			aria-label={t("waitCount", count)}
			className={styles.badge}
			data-coordinator-row-waits={count}
			role="img"
			title={t("waitCount", count)}
		>
			{count}
		</span>
	);
}

const CHILDREN = ["children"] as const;

/** The comet while a session right below `workspace` works. */
function Working({ workspace }: { readonly workspace: WorkspaceId }) {
	const hold = useWorkspace(workspace, CHILDREN);
	const works =
		hold.kind === "ready" &&
		hold.held.data.children.rows.some(
			({ kind, presence }) =>
				kind === SessionWorkspace.name && presence.kind === "present" && markOf(presence) === "working",
		);
	return works ? (
		<span className={styles.rowMark} data-coordinator-row-works="">
			<StatusMark reason={undefined} status="working" />
		</span>
	) : null;
}
