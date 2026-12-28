// A proposed change of the instructions as people see it, in the coordinator's chat and in their Inbox: whether it is new
// ones or which ones change (`ProposalDescription`), and the whole new text with what goes from the old one, with Approve
// and Decline for someone who may (`ProposalForm`). Whether the reader may change them in the workspace, and whether they
// still say what they said, is read live: else it can only be declined. The server asks all of it again
// (`proposals.ts`).

import { Button, Notice, Stack } from "@earendil-works/elanor-react";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { CheckIcon, ErrorLine, type RequestFormProps, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { type ChangedLine, changedLines } from "./changed-lines.ts";
import styles from "./coordinator.module.css";
import { useMayMakeIn } from "./makes.ts";
import { messages } from "./messages.ts";
import type { InstructionsChange } from "./proposal.ts";

type Props = RequestFormProps<InstructionsChange, InstructionsChange>;

/** The request's line in the card and the Inbox. */
export function ProposalDescription({ input }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	return t(input.instructions === undefined ? "proposalNew" : "proposalChange", input.name);
}

/** The change and its answer (see the file's head). */
export function ProposalForm(form: Props) {
	const { t } = useMessages(messages);
	const { input, compact, canAnswer, refreshing, status } = form;
	return (
		<Stack align="stretch" gap={compact ? "small" : "medium"}>
			<Change change={input} compact={compact} />
			{canAnswer || refreshing ? <Answer {...form} /> : null}
			{/* Pi's card says only that it was answered. */}
			{status === "resolved" ? (
				<p className={styles.approved} data-coordinator-approved="">
					<CheckIcon />
					{t("proposalApproved")}
				</p>
			) : null}
		</Stack>
	);
}

/** The new text, new ones plain, a changed one line by line. */
function Change({ change, compact }: { readonly change: InstructionsChange; readonly compact: boolean }) {
	const { instructions, before, text } = change;
	const lines = useMemo(
		(): readonly ChangedLine[] =>
			instructions === undefined
				? text.split("\n").map((line) => ({ kind: "same", text: line }))
				: changedLines(before, text),
		[instructions, before, text],
	);
	return (
		<div className={styles.change} data-compact={compact ? "" : undefined} data-coordinator-change="">
			{lines.map((line, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a request's text never changes.
				<Line key={index} line={line} />
			))}
		</div>
	);
}

/** A line, marked as added or removed by its sign too (the stylesheet's), not by its colour alone. */
function Line({ line }: { readonly line: ChangedLine }) {
	const text = line.text === "" ? "\u00a0" : line.text;
	if (line.kind === "same") return <p className={styles.changeLine}>{text}</p>;
	const Mark = line.kind === "added" ? "ins" : "del";
	return (
		<Mark className={styles.changeLine} data-change={line.kind}>
			{text}
		</Mark>
	);
}

const TEXT = ["text"] as const;

/** Why a change can't be approved now, as its message; `loading` while that isn't known, nothing where it can. */
function useHindrance({ workspace, instructions, before }: InstructionsChange) {
	const makes = useMayMakeIn(workspace, InstructionsKind);
	const hold = useThing(InstructionsKind, workspace, instructions, TEXT);
	if (instructions === undefined) return makes ? undefined : "proposalNotYours";
	if (hold.kind === "loading") return "loading";
	if (hold.kind !== "ready") return "proposalGone";
	if (hold.held.can.edit === undefined) return "proposalNotYours";
	return hold.held.data.text === before ? undefined : "proposalStale";
}

/** Approve and Decline, and why it can't be approved. */
function Answer({ input, pending, refreshing, failed, answer, decline }: Props) {
	const { t } = useMessages(messages);
	const hindrance = useHindrance(input);
	const waits = pending || refreshing;
	return (
		<>
			{hindrance !== undefined && hindrance !== "loading" ? (
				<Notice.Root live={false} semantic="warning">
					<Notice.Icon />
					<Notice.Title>{t(hindrance)}</Notice.Title>
				</Notice.Root>
			) : null}
			{failed ? <ErrorLine text={t("proposalFailed")} /> : null}
			<Stack align="end">
				<Stack align="center" direction="row" gap="small" wrap="wrap">
					<Button data-coordinator-decline="" disabled={waits} hierarchy="tertiary" onClick={() => void decline()}>
						{t("decline")}
					</Button>
					<Button
						data-coordinator-approve=""
						disabled={waits || hindrance !== undefined}
						onClick={() => void answer(input)}
					>
						{t("approve")}
					</Button>
				</Stack>
			</Stack>
		</>
	);
}
