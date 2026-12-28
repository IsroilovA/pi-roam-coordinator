// The panel beside the chat (where there is no room for both, the screen under its tabs): the threads (`overview.tsx`)
// and their context (`context.tsx`) as two tabs, and what they open in their place: a thread with its session's own
// header, and, each under a bar with its way back, a new thread's start, or instructions, a document, a widget, a board.

import { Button, IconButton, Tabs } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	ArrowBackIcon,
	ErrorLine,
	type Held,
	HostedView,
	type Target,
	useAction,
	useLocate,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame, StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { type ReactNode, useMemo } from "react";
import { ContextTab } from "./context.tsx";
import type { CoordinatorKind } from "./contract.ts";
import styles from "./coordinator.module.css";
import { useMayMakeIn } from "./makes.ts";
import { messages } from "./messages.ts";
import { OpenWhole } from "./open-whole.tsx";
import { Overview } from "./overview.tsx";
import { type Beside, CHAT, CONTEXT, NEW, type Route, THREADS } from "./route.ts";
import { ClosedThread } from "./slots.ts";
import { type ThreadActs, ThreadHead } from "./thread-head.tsx";
import type { ThreadsHeld } from "./threads-held.ts";

/** What the view reads of the Coordinator. */
export const COORDINATOR_READ = ["session", "threads"] as const;

/** The Coordinator as the view holds it. */
export type CoordinatorHeld = Held<typeof CoordinatorKind.contract, typeof COORDINATOR_READ>;

/** What the panel takes. */
export type PanelProps = {
	readonly workspace: WorkspaceId;
	readonly held: CoordinatorHeld;
	readonly threads: ThreadsHeld;
	readonly route: Route;
	/** It stands beside the chat; else it is the screen's own content, its tabs the screen's. */
	readonly both: boolean;
};

/** The panel (see the file's head). */
export function Panel(props: PanelProps) {
	const { t } = useMessages(messages);
	const { workspace, route, both } = props;
	const shown = route.value;
	switch (shown.kind) {
		case "chat":
		case "threads":
		case "context":
			return <Lists {...props} />;
		case "new":
			return (
				<Opened name={t("newThread")} route={route} to={THREADS}>
					<div className={styles.start}>
						<StartComposer
							onStarted={(session) => route.replace({ kind: "thread", session })}
							place={workspace}
						/>
					</div>
				</Opened>
			);
		case "thread":
			return <OpenedThread {...props} session={shown.session} />;
		case "thing": {
			const target: Target = { kind: "thing", workspace: shown.workspace, thing: shown.thing };
			return (
				<Opened name={<TargetName target={target} />} route={route} to={CONTEXT} whole={both ? target : undefined}>
					<div className={styles.hosted}>
						<HostedView
							onPiece={(piece, how) => (how === "push" ? route.go(shown, piece) : route.replace(shown, piece))}
							piece={route.inner}
							target={target}
						/>
					</div>
				</Opened>
			);
		}
	}
}

/** The two lists: beside the chat under tabs of their own, else under the screen's. */
function Lists({ workspace, held, threads, route, both }: PanelProps) {
	const context = route.value.kind === "context";
	const list = context ? (
		<ContextTab workspace={workspace} />
	) : (
		<Overview resolve={held.can.mark} threads={threads} workspace={workspace} />
	);
	if (!both) return list;
	const tab = context ? "context" : "threads";
	return (
		<Tabs.Root className={styles.panel} value={tab}>
			<PanelTabs both route={route} threads={threads} workspace={workspace} />
			<Tabs.Panel className={styles.body} value={tab}>
				{list}
			</Tabs.Panel>
		</Tabs.Root>
	);
}

const TABS_BESIDE = [THREADS, CONTEXT] as const;
const TABS = [CHAT, ...TABS_BESIDE] as const;

/**
 * The tabs, each a step of its own: the chat (unless it stands beside them), the threads with how many wait for the
 * reader, the context; and New thread at their end for someone who may start one.
 */
export function PanelTabs({ both, route, threads, workspace }: Omit<PanelProps, "held">) {
	const { t } = useMessages(messages);
	const starts = useMayMakeIn(workspace, SessionWorkspace);
	const waiting = threads.kind === "ready" ? threads.groups.get("waiting")!.length : 0;
	return (
		<div className={styles.tabs}>
			<Tabs.List>
				{(both ? TABS_BESIDE : TABS).map((tab) => (
					<Tabs.Tab data-coordinator-tab={tab.kind} key={tab.kind} onClick={() => route.go(tab)} value={tab.kind}>
						{t(tab.kind)}
						{tab.kind === "threads" && waiting > 0 ? (
							<span
								aria-label={t("waitCount", waiting)}
								className={styles.badge}
								data-coordinator-waiting={waiting}
								role="img"
							>
								{waiting}
							</span>
						) : null}
					</Tabs.Tab>
				))}
				<Tabs.Indicator />
			</Tabs.List>
			{!starts ? null : !both ? (
				<IconButton
					aria-label={t("newThread")}
					data-coordinator-new=""
					hierarchy="tertiary"
					onClick={() => route.go(NEW)}
				>
					<AddIcon />
				</IconButton>
			) : (
				<Button data-coordinator-new="" hierarchy="tertiary" iconStart={<AddIcon />} onClick={() => route.go(NEW)}>
					{t("newThread")}
				</Button>
			)}
		</div>
	);
}

/** What one of the lists opened, under its bar: back to the list `to`, its name, and `whole`, the way to it alone. */
function Opened({
	route,
	to,
	name,
	whole,
	children,
}: {
	readonly route: Route;
	readonly to: Beside;
	readonly name: ReactNode;
	readonly whole?: Target | undefined;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.panel}>
			<div className={styles.bar}>
				{/* Up to its list, in place: the browser's Back never returns to what was left. */}
				<IconButton
					aria-label={t("back")}
					data-coordinator-back=""
					hierarchy="tertiary"
					onClick={() => route.replace(to)}
				>
					<ArrowBackIcon />
				</IconButton>
				<span className={styles.barName}>{name}</span>
				{whole === undefined ? null : <OpenWhole target={whole} />}
			</div>
			{children}
		</div>
	);
}

/** The name of what is opened, once known. */
function TargetName({ target }: { readonly target: Target }) {
	const located = useLocate(target);
	if (located.kind !== "ready") return null;
	return located.placement === "workspace" ? located.path.at(-1)?.name : located.row.name;
}

/** A thread: its session as Coding shows it, its buttons in the session's own header (`thread-head.tsx`). */
function OpenedThread({ workspace, held, route, both, session }: PanelProps & { readonly session: SessionId }) {
	const mark = held.can.mark;
	const action = useAction(held);
	const [, setClosed] = usePageSlot(ClosedThread, workspace);
	const resolved = held.data.threads.rows.some((note) => note.session === session && note.resolved);
	const { run, pending } = action;
	const acts = useMemo<ThreadActs>(
		() => ({
			resolve:
				mark === undefined
					? undefined
					: {
							resolved,
							pending,
							toggle: () => void run((ctx) => mark.setResolved({ thread: session, resolved: !resolved }, ctx)),
						},
			// Without the chat beside it, it is as large already.
			whole: both ? { kind: "workspace", workspace: session } : undefined,
			close: () => {
				setClosed(session);
				route.replace(THREADS);
			},
		}),
		[mark, resolved, pending, run, session, route, both, setClosed],
	);
	return (
		<ThreadHead.Provider value={acts}>
			<div className={styles.frame} data-coordinator-thread={session}>
				<ErrorLine text={action.error} />
				<SessionFrame session={session} />
			</div>
		</ThreadHead.Provider>
	);
}
