// The line between the chat and the panel, dragged to give one of them more room (`useDivided`): by the pointer, or the
// arrow keys while it has the focus; a double click gives it back its first place. The panel's share of the width is
// kept, not its pixels, so it holds in a window of another size; kept once a drag ends, per person on this device, for
// every coordinator. How small either may get is the stylesheet's (`.columns`).

import { useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type PointerEvent, useState } from "react";
import styles from "./coordinator.module.css";
import { messages } from "./messages.ts";
import { PanelShare } from "./slots.ts";

/** The panel's share of the width until someone drags the line: the chat is where people read and write most. */
const FIRST_SHARE = 0.44;

/** How far an arrow key moves the line, as a share of the width. */
const KEY_STEP = 0.02;

/** The columns' style (the panel's share, for the stylesheet) and the line between them. */
export function useDivided() {
	const { t } = useMessages(messages);
	const [kept, keep] = usePageSlot(PanelShare);
	// While a drag moves the line: the share it is at, kept once it ends.
	const [dragged, setDragged] = useState<number>();
	const share = dragged ?? kept ?? FIRST_SHARE;
	const start = (event: PointerEvent<HTMLElement>) => {
		const line = event.currentTarget;
		const columns = line.parentElement;
		if (event.button !== 0 || columns === null) return;
		event.preventDefault();
		line.setPointerCapture(event.pointerId);
		const at = shareAt(columns);
		const move = (moved: globalThis.PointerEvent) => setDragged(at(moved.clientX));
		const end = (ended: globalThis.PointerEvent) => {
			line.removeEventListener("pointermove", move);
			line.removeEventListener("pointerup", end);
			line.removeEventListener("pointercancel", end);
			// A press without a move, as each of a double click's, sets nothing.
			if (ended.clientX !== event.clientX) keep(at(ended.clientX));
			setDragged(undefined);
		};
		line.addEventListener("pointermove", move);
		line.addEventListener("pointerup", end);
		line.addEventListener("pointercancel", end);
	};
	const line = (
		// biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a splitter; <hr> takes no focus.
		<div
			aria-label={t("resize")}
			aria-orientation="vertical"
			aria-valuemax={100}
			aria-valuemin={0}
			aria-valuenow={Math.round((1 - share) * 100)}
			className={styles.divider}
			data-coordinator-divider=""
			onDoubleClick={() => keep(null)}
			onKeyDown={(event) => {
				const step = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[event.key];
				const columns = event.currentTarget.parentElement;
				if (step === undefined || columns === null) return;
				event.preventDefault();
				// From where the line is drawn: the stylesheet may have stopped it before the share kept.
				const { left, width } = event.currentTarget.getBoundingClientRect();
				keep(shareAt(columns)(left + width / 2 + step * columns.clientWidth));
			}}
			onPointerDown={start}
			role="separator"
			tabIndex={0}
			title={t("resize")}
		/>
	);
	// A custom property: React sets it as given; CSSProperties has no field for it.
	return { line, style: { "--panel-share": share } as CSSProperties };
}

/** The panel's share with the line at `x`, a pointer's place, in `columns` as they are laid out now. */
function shareAt(columns: Element): (x: number) => number {
	const { left, right, width } = columns.getBoundingClientRect();
	const mirrored = getComputedStyle(columns).direction === "rtl";
	return (x) => Math.min(1, Math.max(0, (mirrored ? x - left : right - x) / width));
}
