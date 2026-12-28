// Links and moves inside the screen: a thread or something made here opens beside the chat, everything else where the
// page opens it. It covers what other plugins draw in the chat too (a document's card, a mention), as each is a link to
// its target or a move through the nearest view host. A click for a new tab stays the browser's: there a thread is the
// whole screen.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useLinks, type ViewHost, ViewHostProvider } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type MouseEvent, type ReactNode, useMemo } from "react";
import { besideOf, linkedTarget, type Route } from "./route.ts";

/** Opens what the parts below link to beside the chat (see the file's head), `className` and `style` its box. */
export function OpensBeside({
	own,
	threads,
	route,
	className,
	style,
	children,
}: {
	/** The chat's own session. */
	readonly own: SessionId | null;
	readonly threads: ReadonlySet<SessionId>;
	readonly route: Route;
	readonly className: string | undefined;
	readonly style?: CSSProperties | undefined;
	readonly children: ReactNode;
}) {
	const outer = useLinks();
	const host = useMemo<ViewHost>(
		() => ({
			open: (target, to) => {
				const beside = to === undefined ? besideOf(target, own, threads) : undefined;
				if (beside === undefined) outer.open(target, to);
				else route.go(beside);
			},
		}),
		[outer, own, threads, route],
	);
	const follow = (event: MouseEvent) => {
		if (event.defaultPrevented || event.button !== 0) return;
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const link = event.target instanceof Element ? event.target.closest("a") : null;
		if (link === null || link.target !== "" || link.hasAttribute("download")) return;
		const target = linkedTarget(link.href);
		const beside = target === undefined ? undefined : besideOf(target, own, threads);
		if (beside === undefined) return;
		event.preventDefault();
		route.go(beside);
	};
	return (
		<ViewHostProvider value={host}>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: it only redirects the links inside, which are the controls. */}
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: Enter on a link is a click. */}
			<div className={className} onClick={follow} style={style}>
				{children}
			</div>
		</ViewHostProvider>
	);
}
