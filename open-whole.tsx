// What is opened beside the chat, as the whole main area: the way out of a half that is too small for it.

import { IconButton } from "@earendil-works/elanor-react";
import { OpenInFullIcon, type Target, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { Named } from "./named.tsx";

/** Opens `target` where the page opens it, never beside the chat: an empty piece says where it goes. */
export function OpenWhole({ target }: { readonly target: Target }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	return (
		<Named name={t("openWhole")}>
			<IconButton
				aria-label={t("openWhole")}
				data-coordinator-whole=""
				hierarchy="tertiary"
				onClick={() => links.open(target, { kind: "piece", piece: [] })}
			>
				<OpenInFullIcon />
			</IconButton>
		</Named>
	);
}
