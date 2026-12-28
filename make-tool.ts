// The agents' make tool, where a place's switches leave it on: a coordinated workspace, made as the agents right below a
// place where they may make one, so someone can ask for it instead of clicking it.

import {
	agentTool,
	bool,
	type Ctx,
	described,
	obj,
	opt,
	type PiRoamPrincipal,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { InstructionsText } from "@earendil-works/pi-roam/v1/prompt";
import { LocationChoiceInput } from "@earendil-works/pi-roam/v1/sessions";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	makeWorkspaceAsAgents,
	type SessionObjects,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { CoordinatedWorkspace } from "./contract.ts";

/** `make`: a coordinated workspace. `here`: the session's own objects, known once its harness gives parts. */
export function makeTool(here: () => SessionObjects["here"] | undefined) {
	return defineTool({
		name: agentTool(CoordinatedWorkspace.name, "make"),
		description:
			`Makes a coordinator in a place (${WORKSPACE_FROM}): people write to it in one conversation, and it hands work to ` +
			"threads. `instructions`: what the work is for and how to do it; needs Admin there. `location`: where its " +
			"sessions work (default: the place's own). `private`: hides it from people above.",
		parameters: obj({
			workspace: WorkspaceId,
			name: str({ min: 1, max: 200 }),
			instructions: opt(InstructionsText),
			location: opt(described(LocationChoiceInput, "`scratch`: a new folder for each session")),
			private: opt(bool()),
		}),
		structuredOutputSchema: obj({ workspace: WorkspaceId }),
		execute: async ({ workspace, name, ...input }, _api, context) => {
			const at = here();
			if (at === undefined) throw new Error("coordinator: this session isn't ready yet, try again");
			const make = (ctx: Ctx<PiRoamPrincipal>) =>
				makeWorkspaceAsAgents(at, workspace, CoordinatedWorkspace, { name, input }, ctx);
			return answered({ workspace: await chord(make, context) });
		},
	});
}
