// What the Context tab's parts are drawn with: a part under its name with Add at its end, for someone who may add
// something (`ContextPart`), and a thing in it, the whole row its link (`ThingRow`).

import { Button } from "@earendil-works/elanor-react";
import type { KindName, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AddIcon, AddThing, useKindIcon, useLinks, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import type { ComponentProps, ReactNode } from "react";
import styles from "./coordinator.module.css";
import { useMayMakeIn } from "./makes.ts";
import { messages } from "./messages.ts";

/** A part of the tab (see the file's head). */
export function ContextPart({
	part,
	title,
	workspace,
	adds,
	start,
	children,
}: {
	/** Its name in the page, which its Add's sheet is open under too. */
	readonly part: string;
	readonly title: string;
	readonly workspace: WorkspaceId;
	/** The kind the reader must be allowed to make for Add. */
	readonly adds: Parameters<typeof useMayMakeIn>[1];
	/** What Add starts on; the choice of everything when left out. */
	readonly start?: ComponentProps<typeof AddThing>["start"];
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const may = useMayMakeIn(workspace, adds);
	return (
		<section className={styles.group} data-coordinator-part={part}>
			<div className={styles.partHead}>
				<h3 className={styles.heading}>{title}</h3>
				{may ? (
					<Button
						aria-label={`${t("add")}: ${title}`}
						data-coordinator-add={part}
						density="compact"
						hierarchy="tertiary"
						iconStart={<AddIcon />}
						onClick={() => sheet.open(part)}
					>
						{t("add")}
					</Button>
				) : null}
			</div>
			{children}
			{may && sheet.isOpen(part) ? (
				<AddThing
					onAdded={sheet.close}
					onClose={sheet.close}
					opens
					workspace={workspace}
					{...(start === undefined ? {} : { start })}
				/>
			) : null}
		</section>
	);
}

/** A thing seen from `workspace`: its kind's icon, its name, `line` under it, and `end` at the row's end. */
export function ThingRow({
	workspace,
	thing,
	kind,
	name,
	line,
	end,
	data,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly kind: KindName;
	readonly name: string;
	readonly line?: string | undefined;
	readonly end?: ReactNode;
	/** The row's marks for the page's tests. */
	readonly data: Readonly<Record<`data-${string}`, string>>;
}) {
	const links = useLinks();
	const Icon = useKindIcon()(kind);
	return (
		<a className={styles.row} href={links.href({ kind: "thing", workspace, thing })} {...data}>
			<span className={styles.mark}>
				<Icon />
			</span>
			<span className={styles.words}>
				<span className={styles.name}>{name}</span>
				{line === undefined ? null : <span className={styles.line}>{line}</span>}
			</span>
			{end}
		</a>
	);
}
