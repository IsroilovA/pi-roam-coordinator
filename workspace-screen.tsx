// A coordinated workspace's own view, drawn where the reader is: in Coding, beside its sidebar. Where there is room, the
// chat with its coordinator under the workspace's name and goal, and beside it the panel (`panel.tsx`): Threads and
// Context, or what they open. Where there isn't (a phone, a small window), Chat, Threads and Context are three tabs, and
// what one opens fills the screen.

import { IconButton, Tabs } from "@earendil-works/elanor-react";
import { idOf, type ViewId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionView } from "@earendil-works/pi-roam/v1/transcript";
import {
	Apps,
	HostedView,
	ManageDialog,
	PersonAddIcon,
	SettingsIcon,
	useLinks,
	useMessages,
	useRegistry,
	useSheet,
	useThing,
	useThings,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";
import { OpensBeside } from "./beside.tsx";
import { type CoordinatorId, CoordinatorKind } from "./contract.ts";
import styles from "./coordinator.module.css";
import { useDivided } from "./divider.tsx";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";
import { COORDINATOR_READ, type CoordinatorHeld, Panel, PanelTabs } from "./panel.tsx";
import { useRoom } from "./room.ts";
import type { Beside, Route } from "./route.ts";
import { useThreads } from "./threads-held.ts";

/** What the view reads of its workspace: its name. */
export const WORKSPACE_READ = ["info"] as const;

/** Its own: a coordinated workspace may stand in another, whose Coordinator comes down to it. */
const OWN = { kind: CoordinatorKind, from: "here" } as const;

/** The view (see the file's head). */
export function WorkspaceScreen({ workspace, held, route }: WorkspaceViewProps<typeof WORKSPACE_READ, Beside>) {
	const things = useThings(workspace, OWN);
	const coordinator =
		things.kind === "ready"
			? things.rows.map((row) => idOf(CoordinatorKind, row)).find((id) => id !== undefined)
			: undefined;
	const hold = useThing(CoordinatorKind, workspace, coordinator, COORDINATOR_READ);
	if (things.kind !== "ready") return <HoldState hold={things} />;
	if (coordinator === undefined) return null;
	if (hold.kind !== "ready") return <HoldState hold={hold} />;
	return (
		<Ready
			coordinator={coordinator}
			held={hold.held}
			name={held.data.info.name}
			route={route}
			workspace={workspace}
		/>
	);
}

/** The view once its Coordinator is held. */
function Ready({
	workspace,
	name,
	route,
	held,
	coordinator,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly route: Route;
	readonly held: CoordinatorHeld;
	readonly coordinator: CoordinatorId;
}) {
	const [screen, both] = useRoom();
	const divided = useDivided();
	const threads = useThreads(workspace, held);
	const { goal, session } = held.data;
	const shown = route.value;
	const list = shown.kind === "chat" || shown.kind === "threads" || shown.kind === "context";
	const panel = <Panel both={both === true} held={held} route={route} threads={threads} workspace={workspace} />;
	const chat = <Chat fresh={threads.kind === "ready" && threads.fresh} held={held} />;
	return (
		<div className={styles.screen} data-coordinator-screen={workspace} ref={screen}>
			<OpensBeside
				className={both ? styles.columns : styles.panel}
				own={session}
				route={route}
				style={both ? divided.style : undefined}
				threads={threads.kind === "ready" ? threads.sessions : NO_SESSIONS}
			>
				{both === undefined ? null : both ? (
					<>
						<div className={styles.main}>
							<Head coordinator={coordinator} goal={goal ?? ""} held={held} name={name} workspace={workspace} />
							{chat}
						</div>
						{divided.line}
						<div className={styles.side}>{panel}</div>
					</>
				) : list ? (
					<Tabs.Root className={styles.panel} value={shown.kind}>
						<PanelTabs both={false} route={route} threads={threads} workspace={workspace} />
						{/* One panel, its content the tab's: a panel per tab lingers a frame beside the next, which jumps. */}
						<Tabs.Panel className={shown.kind === "chat" ? styles.chat : styles.body} value={shown.kind}>
							{shown.kind === "chat" ? chat : panel}
						</Tabs.Panel>
					</Tabs.Root>
				) : (
					panel
				)}
			</OpensBeside>
		</div>
	);
}

const NO_SESSIONS: ReadonlySet<never> = new Set();

/** The chat with the coordinator, its session's own view; what this place is for above it while nobody said anything. */
function Chat({ held, fresh }: { readonly held: CoordinatorHeld; readonly fresh: boolean }) {
	const { t } = useMessages(messages);
	const { session } = held.data;
	if (session === null) return <p className={styles.quiet}>{t("preparing")}</p>;
	return (
		<div className={styles.chat}>
			{fresh ? (
				<p className={styles.first} data-coordinator-first="">
					{t("firstWords")}
				</p>
			) : null}
			<HostedView
				onPiece={noPiece}
				piece={NO_PIECE}
				target={{ kind: "workspace", workspace: session }}
				view={SessionView}
			/>
		</div>
	);
}

/** A session's view keeps no piece of its own. */
const NO_PIECE: readonly string[] = [];
const noPiece = () => {};

/** The chat's head: the workspace's name, its goal, Share and Set up. */
function Head({
	workspace,
	name,
	goal,
	held,
	coordinator,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly goal: string;
	readonly held: CoordinatorHeld;
	readonly coordinator: CoordinatorId;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const sheet = useSheet();
	const setUp = useSetUp(workspace);
	return (
		<div className={styles.head} data-coordinator-title="">
			<h2 className={styles.title}>{name}</h2>
			{held.can.configure !== undefined ? (
				<a
					className={styles.goal}
					data-coordinator-goal-link=""
					href={links.href({ kind: "thing", workspace, thing: coordinator }, { kind: "settings" })}
					title={goal === "" ? undefined : goal}
				>
					{goal === "" ? t("goalAdd") : goal}
				</a>
			) : (
				<span className={styles.goal} title={goal}>
					{goal}
				</span>
			)}
			<IconButton
				aria-label={t("share")}
				data-coordinator-share=""
				density="compact"
				hierarchy="tertiary"
				onClick={() => sheet.open(SHARE)}
				title={t("share")}
			>
				<PersonAddIcon />
			</IconButton>
			<IconButton
				aria-label={t("setUp")}
				data-coordinator-set-up=""
				density="compact"
				hierarchy="tertiary"
				onClick={setUp}
				title={t("setUp")}
			>
				<SettingsIcon />
			</IconButton>
			{sheet.isOpen(SHARE) ? <ManageDialog onClose={sheet.close} workspace={workspace} /> : null}
		</div>
	);
}

const SHARE = "share";

/** The Map plugin's app, by its id: where it is installed, a place's things are arranged there. */
const MAP_APP = "badlogic.map.app" as ViewId;

/** Opens where `workspace` is set up: on the Map where that app is installed, else its Settings. */
function useSetUp(workspace: WorkspaceId): () => void {
	const links = useLinks();
	const map = useRegistry(Apps)?.byId.has(MAP_APP) === true;
	return useCallback(() => {
		links.open({ kind: "workspace", workspace }, map ? { kind: "app", app: MAP_APP } : { kind: "settings" });
	}, [links, workspace, map]);
}
