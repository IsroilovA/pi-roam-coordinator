// The Context tab's part "Made here": the documents, widgets and boards made in the workspace and its threads, the
// newest first, each with the thread it is from.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ErrorLine, useAction, useMessages, useSelection, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { ContextPart, ThingRow } from "./context-part.tsx";
import { Results } from "./contract.ts";
import styles from "./coordinator.module.css";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";

/** What was made in `workspace` and its threads (see the file's head). */
export function MadePart({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	return (
		<ContextPart adds={DocumentKind} part="made" title={t("madeHere")} workspace={workspace}>
			<Made workspace={workspace} />
		</ContextPart>
	);
}

/** The list, or what it is for while it is empty. */
function Made({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const results = useSelection(Results, { workspace });
	const names = useTargetNames({
		workspaces: results.kind === "ready" ? results.rows.map(({ parent }) => parent) : [],
	});
	const action = useAction();
	if (results.kind !== "ready") return <HoldState hold={results} />;
	if (results.rows.length === 0) return <p className={styles.use}>{t("noResults")}</p>;
	return (
		<>
			{results.rows.map((row) => (
				<ThingRow
					data={{ "data-coordinator-result": row.row }}
					end={<TimeAgo at={row.touchedAt} className={styles.time} />}
					key={row.row}
					kind={row.kind}
					line={row.parent === workspace ? undefined : names.workspaces.get(row.parent)?.name}
					name={row.name}
					thing={row.row}
					workspace={row.parent}
				/>
			))}
			{results.moreAfter ? (
				<Button
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => results.more(ctx))}
					pending={action.pending}
				>
					{t("more")}
				</Button>
			) : null}
			<ErrorLine text={action.error} />
		</>
	);
}
