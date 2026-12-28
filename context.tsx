// The Context tab: what every session here works from and with. First the instructions they read (`instructions-part.tsx`),
// then what was made here (`made-part.tsx`). Each opens in the panel.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import styles from "./coordinator.module.css";
import { InstructionsPart } from "./instructions-part.tsx";
import { MadePart } from "./made-part.tsx";

/** The context of `workspace` (see the file's head). */
export function ContextTab({ workspace }: { readonly workspace: WorkspaceId }) {
	return (
		<div className={styles.groups} data-coordinator-context="">
			<InstructionsPart workspace={workspace} />
			<MadePart workspace={workspace} />
		</div>
	);
}
