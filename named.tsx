// An icon button with its name as its tooltip.

import { Tooltip } from "@earendil-works/elanor-react";
import type { ReactElement } from "react";

export function Named({ name, children }: { readonly name: string; readonly children: ReactElement }) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner side="bottom">
					<Tooltip.Popup>{name}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
