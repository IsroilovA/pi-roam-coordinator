// The coordinator's tool for changing the workspace's instructions, which it can only ask people for (`proposal.ts`): its
// card shows in the chat, under the call. It answers at once; what came of it is told by the server (`proposals.ts`).

import { type Ctx, obj, opt, type PiRoamPrincipal, SessionRequestReceipt, str } from "@earendil-works/pi-roam/v1";
import { InstructionsId, InstructionsText } from "@earendil-works/pi-roam/v1/prompt";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, type HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { type CoordinatorId, CoordinatorKind } from "./contract.ts";
import { InstructionsProposal } from "./proposal.ts";
import { toolName } from "./tool-names.ts";

/** `propose`: a change of the workspace's instructions, put to its Editors. */
export function proposeTool(coordinator: CoordinatorId): HarnessTool {
	const coordinating = (ctx: Ctx<PiRoamPrincipal>) => getThingWith(CoordinatorKind, coordinator, "coordinate", ctx);
	return defineTool({
		name: toolName("propose"),
		description:
			"Proposes a change of this workspace's instructions, which you and every thread read, when a person asked for " +
			"one: a person who may change them approves or declines it on a card in this chat, and only then it is " +
			"written. `text` the whole new text; `instructions` the ones it replaces the text of, an `id` from the " +
			"<instructions> in your prompt (keep what should stay; only this workspace's own, those from above are " +
			"refused), or `name` for new ones, a short name for what they are about; `why` in a sentence who asked for " +
			"what. Answers `{ request, status }` at once: end your turn, you hear by yourself what came of it.",
		parameters: obj({
			instructions: opt(InstructionsId),
			name: opt(str({ min: 1, max: 200 })),
			text: InstructionsText,
			why: str({ min: 1, max: 500 }),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		scope: "main",
		// Asked again, the same call finds the request it made.
		replay: "safe",
		execute: async ({ why, ...proposed }, _api, context) => {
			const input = await chord(async (ctx) => (await coordinating(ctx)).proposal(proposed, ctx), context);
			const receipt = await raiseAsAgents(InstructionsProposal, { input, why }, context);
			await chord(async (ctx) => (await coordinating(ctx)).proposed({ request: receipt.request }, ctx), context);
			return answered(receipt);
		},
	});
}
