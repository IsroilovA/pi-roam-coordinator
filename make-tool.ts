// The make tool every session's agents have: a coordinated workspace, made as the agents right below a place where they
// may make one, so someone can ask for it instead of clicking it.

import { bool, obj, opt, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { LocationChoiceInput } from "@earendil-works/pi-roam/v1/sessions";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	MAKER_NOTE,
	makeWorkspaceAsAgents,
	type SessionObjects,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { CoordinatedWorkspace, Goal } from "./contract.ts";

/** `make`: a coordinated workspace. */
export function makeTool(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a coordinator right below a place (${WORKSPACE_FROM}): people write to it in one conversation and it ` +
			"starts a thread for each piece of work. `goal` what the work is for, in the person's words; `location` where " +
			'its sessions work: `{ kind: "folder", location: { machine, folder } }`, or `{ kind: "scratch", machine }`, a ' +
			"new folder for each (the nearest session defaults' when left out); `private: true` hides it from people " +
			`above. Answers \`{ workspace }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: WorkspaceId,
			name: str({ min: 1, max: 200 }),
			goal: opt(Goal),
			location: opt(LocationChoiceInput),
			private: opt(bool()),
		}),
		structuredOutputSchema: obj({ workspace: WorkspaceId }),
		execute: async ({ workspace, name, ...input }, _api, context) =>
			answered({
				workspace: await chord(
					(ctx) => makeWorkspaceAsAgents(here, workspace, CoordinatedWorkspace, { name, input }, ctx),
					context,
				),
			}),
	});
}
