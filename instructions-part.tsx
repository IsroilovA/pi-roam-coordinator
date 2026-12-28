// The Context tab's part "Instructions": Pi's own Instructions, which every session here reads. This workspace's stand
// open, each a link to Pi's editor; those that come down from the places above are folded and say where they are from,
// as they aren't this workspace's to change. Any that are disabled here are no part of it: nobody here reads them.

import { Collapsible } from "@earendil-works/elanor-react";
import { compareNames, type ThingListRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import {
	ExpandLessIcon,
	ExpandMoreIcon,
	useLocate,
	useMessages,
	useNames,
	usePageSlot,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { ContextPart, ThingRow } from "./context-part.tsx";
import styles from "./coordinator.module.css";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";
import { AboveOpen } from "./slots.ts";

const INSTRUCTIONS = { kind: InstructionsKind } as const;
const START = { kind: InstructionsKind.name } as const;

/** The instructions in effect in `workspace` (see the file's head). */
export function InstructionsPart({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const things = useThings(workspace, INSTRUCTIONS);
	const rows = things.kind === "ready" ? things.rows.filter((row) => !row.hidden) : [];
	const own = rows.filter((row) => row.from === null).sort(compareNames);
	const above = rows.filter((row) => row.from !== null);
	return (
		<ContextPart
			adds={InstructionsKind}
			part="instructions"
			start={START}
			title={t("instructions")}
			workspace={workspace}
		>
			{things.kind !== "ready" ? (
				<HoldState hold={things} />
			) : own.length === 0 ? (
				<p className={styles.use} data-coordinator-no-instructions="">
					{t("instructionsUse")}
				</p>
			) : (
				own.map((row) => <InstructionsRow key={row.thing} row={row} workspace={workspace} />)
			)}
			{above.length === 0 ? null : <Above rows={above} workspace={workspace} />}
		</ContextPart>
	);
}

/** Those from the places above, the nearest place's first, folded until the reader opens them. */
function Above({ workspace, rows }: { readonly workspace: WorkspaceId; readonly rows: readonly ThingListRow[] }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const [open, setOpen] = usePageSlot(AboveOpen, workspace);
	const located = useLocate({ kind: "workspace", workspace });
	if (located.kind !== "ready") return null;
	const placeOf = new Map(located.path.map((step) => [step.workspace, names.place(step.kind, step.name)]));
	const nearest = [...rows].sort((a, b) => b.level - a.level || compareNames(a, b));
	const places = new Set(nearest.flatMap(({ from }) => (from === null ? [] : [placeOf.get(from) ?? ""])));
	return (
		<Collapsible.Root data-coordinator-above="" onOpenChange={(next: boolean) => setOpen(next)} open={open}>
			<Collapsible.Trigger className={styles.above} data-coordinator-above-fold="">
				{t("instructionsAbove", rows.length, [...places].join(", "))}
				{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
			</Collapsible.Trigger>
			<Collapsible.Panel className={styles.group}>
				{nearest.map((row) => (
					<InstructionsRow
						key={row.thing}
						line={t("instructionsFrom", row.from === null ? "" : (placeOf.get(row.from) ?? ""))}
						row={row}
						workspace={workspace}
					/>
				))}
				<p className={styles.use}>{t("instructionsAboveUse")}</p>
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/** One of them, `line` where it is from. */
function InstructionsRow({
	workspace,
	row,
	line,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ThingListRow;
	readonly line?: string;
}) {
	return (
		<ThingRow
			data={{ "data-coordinator-instructions": row.thing }}
			kind={row.kind}
			line={line}
			name={row.name}
			thing={row.thing}
			workspace={workspace}
		/>
	);
}
