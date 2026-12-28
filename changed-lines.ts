// A changed text line by line (`changedLines`): what stays, what goes and what comes, in the new text's order, so someone
// approving it reads all of the new text and sees what it changes. Pure.

/** A line of either text: in both, only in the old one, or only in the new one. */
export type ChangedLine = { readonly kind: "same" | "removed" | "added"; readonly text: string };

/** How many pairs of lines are compared at most; beyond that the old text goes and the new one comes, whole. */
const PAIRS_MAX = 4_000_000;

/** The lines of `after`, among them those of `before` it no longer has; every line is new where `before` is empty. */
export function changedLines(before: string, after: string): readonly ChangedLine[] {
	const old = before === "" ? [] : before.split("\n");
	const now = after.split("\n");
	const removed = (text: string): ChangedLine => ({ kind: "removed", text });
	const added = (text: string): ChangedLine => ({ kind: "added", text });
	if (old.length * now.length > PAIRS_MAX) return [...old.map(removed), ...now.map(added)];
	// The longest lines in common of the rest of both texts, from each pair of lines on.
	const width = now.length + 1;
	const common = new Uint32Array((old.length + 1) * width);
	const at = (i: number, j: number) => common[i * width + j]!;
	for (let i = old.length - 1; i >= 0; i--)
		for (let j = now.length - 1; j >= 0; j--)
			common[i * width + j] = old[i] === now[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
	const lines: ChangedLine[] = [];
	let i = 0;
	let j = 0;
	while (i < old.length && j < now.length) {
		if (old[i] === now[j]) {
			lines.push({ kind: "same", text: now[j++]! });
			i++;
		} else if (at(i + 1, j) >= at(i, j + 1)) lines.push(removed(old[i++]!));
		else lines.push(added(now[j++]!));
	}
	return [...lines, ...old.slice(i).map(removed), ...now.slice(j).map(added)];
}
