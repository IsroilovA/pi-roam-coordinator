// The view's piece of the address (`viewRoute`): what a coordinated workspace shows beside its chat. Every one is a step
// of the browser's Back. An app hosting the view reads its own segments first, so none of these is one of Coding's
// (`~new`, `~thing`, `~side`, `~settings`, `~inbox`, `~c`, `~entry`).

import { type SessionId, sessionOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { RouteShape, Target, ViewRoute } from "@earendil-works/pi-roam/v1/web";

/** What shows beside the chat: one of the lists, a new thread's start, a thread, or a thing. */
export type Beside =
	/** The workspace itself: its chat, the threads beside it where there is room. */
	| { readonly kind: "chat" }
	| { readonly kind: "threads" }
	| { readonly kind: "context" }
	| { readonly kind: "new" }
	| { readonly kind: "thread"; readonly session: SessionId }
	/** Instructions, a document, a widget, a board, seen from `workspace`; the piece after it is its own view's. */
	| { readonly kind: "thing"; readonly workspace: WorkspaceId; readonly thing: ThingId };

/** The view's route, as its parts get it. */
export type Route = ViewRoute<Beside>;

export const CHAT = { kind: "chat" } as const satisfies Beside;
export const THREADS = { kind: "threads" } as const satisfies Beside;
export const CONTEXT = { kind: "context" } as const satisfies Beside;
export const NEW = { kind: "new" } as const satisfies Beside;

const LISTS = new Map<string, Beside>([
	["~threads", THREADS],
	["~context", CONTEXT],
	["~start", NEW],
]);

export const viewRoute: RouteShape<Beside> = {
	parse: (segments) => {
		const [first, id, thing, ...inner] = segments;
		if (first === undefined) return { value: CHAT, inner: [] };
		const list = segments.length === 1 ? LISTS.get(first) : undefined;
		if (list !== undefined) return { value: list, inner: [] };
		// Anything may be typed into an address: an id of nothing is "Not available" where it is looked up.
		if (!id) return undefined;
		const workspace = id as WorkspaceId;
		if (first === "~thread" && segments.length === 2)
			return { value: { kind: "thread", session: sessionOf(workspace) }, inner: [] };
		if (first === "~made" && thing) return { value: { kind: "thing", workspace, thing: thing as ThingId }, inner };
		return undefined;
	},
	format: (value) => {
		switch (value.kind) {
			case "chat":
				return [];
			case "threads":
			case "context":
				return [`~${value.kind}`];
			case "new":
				return ["~start"];
			case "thread":
				return ["~thread", value.session];
			case "thing":
				return ["~made", value.workspace, value.thing];
		}
	},
};

/**
 * Where `target` shows beside the chat: a thing does, and a session that is a thread here (`threads`) or the chat's own;
 * `undefined` for anything else, which opens where the page opens it.
 */
export function besideOf(target: Target, own: SessionId | null, threads: ReadonlySet<SessionId>): Beside | undefined {
	if (target.kind === "thing") return { kind: "thing", workspace: target.workspace, thing: target.thing };
	if (target.kind !== "workspace") return undefined;
	const session = sessionOf(target.workspace);
	if (session === own) return CHAT;
	return threads.has(session) ? { kind: "thread", session } : undefined;
}

/** A link's address of a workspace or a thing alone (page.md, "The address and links"), with no face and no piece. */
const PLAIN = /\/at\/w\/([^/?#]+)(?:\/t\/([^/?#]+))?(?:\?from=[^&#]*)?$/;

/** What a link's `href` names where it names a workspace or a thing and nothing about how it shows. */
export function linkedTarget(href: string): Target | undefined {
	const [, id, thing] = PLAIN.exec(href) ?? [];
	if (id === undefined) return undefined;
	const workspace = id as WorkspaceId;
	return thing === undefined
		? { kind: "workspace", workspace }
		: { kind: "thing", workspace, thing: thing as ThingId };
}
