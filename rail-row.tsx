// A coordinator's row in Coding's sidebar: how many of its threads wait for the reader, so they need not open it to know.

import { sessionOf, Workspace } from "@earendil-works/pi-roam/v1";
import { useHeldEach, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { useMemo } from "react";
import styles from "./coordinator.module.css";
import { messages } from "./messages.ts";
import { useWaiting } from "./waiting.ts";

const INFO = ["info"] as const;

/** The row's end: the badge while something waits, else nothing. */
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
	return count === 0 ? null : (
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
