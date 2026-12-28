// Whether the screen has room for the chat and the panel side by side (`useRoom`): its own width decides, not the
// window's, as the app around it has a sidebar people resize.

import { type RefCallback, useCallback, useState } from "react";

/** The least width both fit in: below it each would be narrower than a phone's screen. */
const BOTH_REM = 44;

/** A ref for the screen's box, and whether both fit in it; `undefined` until it was measured, before the first paint. */
export function useRoom(): readonly [ref: RefCallback<HTMLElement>, both: boolean | undefined] {
	const [both, setBoth] = useState<boolean>();
	const ref = useCallback((element: HTMLElement | null) => {
		if (element === null) return;
		const measure = () => {
			// Hidden (a tab kept mounted), it has no width: how it was last drawn stays.
			if (element.clientWidth === 0) return;
			const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
			setBoth(element.clientWidth >= BOTH_REM * rem);
		};
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		measure();
		return () => observer.disconnect();
	}, []);
	return [ref, both];
}
