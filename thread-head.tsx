// A thread's own buttons in the panel, in its session's header beside its name: Resolve or Reopen, the thread
// as the whole screen, and Close, back to the list. The header is Coding's, for whoever places a session; the buttons show only where the
// panel says what they do (`ThreadHead`), so nowhere else.

import { IconButton } from "@earendil-works/elanor-react";
import { CloseIcon, RestartAltIcon, type Target, TaskAltIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext } from "react";
import { messages } from "./messages.ts";
import { Named } from "./named.tsx";
import { OpenWhole } from "./open-whole.tsx";

/** What the panel's thread offers in its header. */
export type ThreadActs = {
	/** Resolved now, and the way to change that; none for a reader who may not. */
	readonly resolve: { readonly resolved: boolean; readonly pending: boolean; readonly toggle: () => void } | undefined;
	/** The thread, to open it as the whole screen; none where it is that already. */
	readonly whole: Target | undefined;
	readonly close: () => void;
};

/** The thread the panel shows; none in any other session. */
export const ThreadHead = createContext<ThreadActs | undefined>(undefined);

/** The buttons, in every session's header (`SessionParts`): nothing outside the panel. */
export function ThreadHeadItem() {
	const { t } = useMessages(messages);
	const acts = useContext(ThreadHead);
	if (acts === undefined) return null;
	const { resolve, whole, close } = acts;
	return (
		<>
			{resolve === undefined ? null : (
				<Named name={t(resolve.resolved ? "reopen" : "resolve")}>
					<IconButton
						aria-label={t(resolve.resolved ? "reopen" : "resolve")}
						data-coordinator-resolve={resolve.resolved ? "resolved" : "open"}
						disabled={resolve.pending}
						hierarchy="tertiary"
						onClick={resolve.toggle}
					>
						{resolve.resolved ? <RestartAltIcon /> : <TaskAltIcon />}
					</IconButton>
				</Named>
			)}
			{whole === undefined ? null : <OpenWhole target={whole} />}
			<Named name={t("closeThread")}>
				<IconButton aria-label={t("closeThread")} data-coordinator-close="" hierarchy="tertiary" onClick={close}>
					<CloseIcon />
				</IconButton>
			</Named>
		</>
	);
}
