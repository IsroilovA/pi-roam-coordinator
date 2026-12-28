// A change of the workspace's instructions as the coordinator asks people for it (`InstructionsProposal`): agents change
// instructions only at Admin, so its own never do. A person at Editor or above approves or declines it, on its card in the
// chat or in their Inbox, and the server carries out what they approved (`proposals.ts`).
//
// It is asked in the coordinator's own session, the only place where its agents may ask people for something. So Pi lets
// the Editors of that session answer; they are the workspace's, but for someone the session alone was shared with, whose
// approval the server refuses, as they may not change the workspace's instructions.
//
// An approval carries the change itself, checked against what was asked: what is written is what that person read.

import { editor, invalid, obj, opt, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { InstructionsId, InstructionsText } from "@earendil-works/pi-roam/v1/prompt";
import { messages } from "./messages.ts";
import { coordinatorPlugin } from "./plugin.ts";

/**
 * In `workspace`, new instructions `name` holding `text`, or, with `instructions`, `text` in place of what those hold, `before`: they are
 * left as they are when they say something else by then.
 */
export const InstructionsChange = obj({
	workspace: WorkspaceId,
	instructions: opt(InstructionsId),
	name: str(),
	before: str(),
	text: InstructionsText,
});

/** A change of the instructions (see `InstructionsChange`). */
export type InstructionsChange = Static<typeof InstructionsChange>;

/** Whether two changes are the same. */
function sameChange(a: InstructionsChange, b: InstructionsChange): boolean {
	const where = a.workspace === b.workspace && a.instructions === b.instructions;
	return where && a.name === b.name && a.before === b.before && a.text === b.text;
}

/** May the workspace's instructions be changed so? The first answer settles it. */
export const InstructionsProposal = coordinatorPlugin.request("instructions", {
	version: 1,
	input: InstructionsChange,
	answer: InstructionsChange,
	validateAnswer: (asked, approved) => {
		if (!sameChange(asked, approved)) throw invalid("args", "coordinator: the approval is of another change");
	},
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	workerRaise: true,
	// The coordinator hears what came of it, which an approval alone doesn't say.
	notice: false,
	title: messages.message("proposalTitle"),
	describe: ({ instructions, name }) =>
		instructions === undefined ? `New instructions "${name}"` : `Change the instructions "${name}"`,
});
