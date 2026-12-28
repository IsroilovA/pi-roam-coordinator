// A new coordinated workspace's make form: its first instructions, where its threads work (the place's own default until
// picked) and Private. Its name is the make step's own field.

import { Field, TextArea } from "@earendil-works/elanor-react";
import type { LocationChoice, LocationChoiceInput } from "@earendil-works/pi-roam/v1/sessions";
import {
	type MakeProps,
	PrivateChoice,
	RowList,
	useMakeState,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import styles from "./coordinator.module.css";
import { messages } from "./messages.ts";

/** A new coordinated workspace's make input, as the form gives it. */
export type CoordinatorInput = { instructions?: string; location?: LocationChoiceInput; private?: boolean };

/** The make form (see the file's head). */
export function CoordinatorMake({ workspace, onState }: MakeProps<CoordinatorInput>) {
	const { t } = useMessages(messages);
	const nearest = useNearestDefaults(workspace);
	const [instructions, setInstructions] = useState("");
	const [location, setLocation] = useState<LocationChoice>();
	const [hidden, setHidden] = useState(false);
	useMakeState(
		onState,
		() => ({
			kind: "ready",
			input: {
				...(instructions.trim() === "" ? {} : { instructions: instructions.trim() }),
				...(location === undefined ? {} : { location }),
				...(hidden ? { private: true } : {}),
			},
		}),
		[instructions, location, hidden],
	);
	const inherited = nearest.kind === "ready" ? (nearest.defaults?.location ?? null) : null;
	return (
		<div className={styles.make} data-coordinator-make="">
			<Field.Root>
				<Field.Label>{t("instructions")}</Field.Label>
				<TextArea data-coordinator-instructions="" onValueChange={setInstructions} rows={3} value={instructions} />
				<Field.Description>{t("instructionsHint")}</Field.Description>
			</Field.Root>
			<RowList>
				<ValueRow
					control={
						<LocationPicker
							look="row"
							onChange={setLocation}
							takes="choice"
							value={location ?? inherited}
							workspace={workspace}
						/>
					}
					data={{ "data-coordinator-where": "" }}
					label={t("where")}
				/>
				<PrivateChoice checked={hidden} onChange={setHidden} />
			</RowList>
		</div>
	);
}
