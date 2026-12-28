// The coordinator plugin on the page: the coordinated workspace's view (a chat beside its threads), make form and row in
// Coding's sidebar, what a place may override of it, how reports, the agents' tools and a proposed change of the
// instructions look in a transcript, and the plugin's texts.

import { defineFacet, Pi, Translations } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import {
	CallSplitIcon,
	CheckRow,
	PluginTexts,
	pageHold,
	Recommended,
	requestForm,
	thingPage,
	workspacePage,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { entryRenderer, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { coordinatorCards } from "./cards.ts";
import {
	COORDINATOR_SWITCHES,
	CoordinatedWorkspace,
	CoordinatorKind,
	CoordinatorToolsKind,
	CoordinatorView,
	FIRST_SETTINGS,
	ReportEntry,
	SettingsKind,
} from "./contract.ts";
import { CoordinatorMake } from "./make.tsx";
import { messages } from "./messages.ts";
import { OwnSessionHome } from "./own-session-home.tsx";
import { PLACE_SETTINGS_READ, PlaceSettingsMake, PlaceSettingsPart } from "./place-settings-form.tsx";
import { coordinatorPlugin } from "./plugin.ts";
import { InstructionsProposal } from "./proposal.ts";
import { ProposalDescription, ProposalForm } from "./proposal-form.tsx";
import { CoordinatorRowEnd } from "./rail-row.tsx";
import { ReportBody } from "./report-entry.tsx";
import { viewRoute } from "./route.ts";
import { ThreadHeadItem } from "./thread-head.tsx";
import { WORKSPACE_READ, WorkspaceScreen } from "./workspace-screen.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PluginTexts, [
		{
			locale: "de",
			plugins: {
				[coordinatorPlugin.name]: {
					title: "Koordinator",
					description:
						"Eine Unterhaltung, die die Arbeit koordiniert: Sie teilt sie in Threads auf, jeder eine eigene Sitzung, " +
						"und alle sehen, welche arbeiten, auf sie warten oder fertig sind.",
				},
			},
		},
	]);
	workspacePage(self, CoordinatedWorkspace, {
		title: messages.message("workspace"),
		icon: CallSplitIcon,
		make: { component: CoordinatorMake },
		fixedLine: messages.message("fixedLine"),
		views: [
			{
				id: CoordinatorView,
				title: messages.message("coordinator"),
				component: WorkspaceScreen,
				route: viewRoute,
				read: WORKSPACE_READ,
			},
		],
	});
	self.contribute(CodingRailRows, [{ kind: CoordinatedWorkspace.name, line: CoordinatorRowEnd }]);
	// "+ New" in Coding offers one beside a session and a project.
	self.contribute(Recommended, [
		{ place: Pi, app: CodingApp, kinds: [CoordinatedWorkspace] },
		{ place: Project, kinds: [CoordinatedWorkspace] },
	]);
	pageHold(self, OwnSessionHome);
	thingPage(self, CoordinatorKind, {
		title: messages.message("threads"),
		icon: CallSplitIcon,
		views: [],
		configuration: true,
	});
	thingPage(self, SettingsKind, {
		title: messages.message("coordinator"),
		icon: CallSplitIcon,
		views: [],
		configuration: true,
		make: { component: PlaceSettingsMake },
		settings: { component: PlaceSettingsPart, read: PLACE_SETTINGS_READ },
		hiddenLine: messages.message("settingsHidden", FIRST_SETTINGS.limit),
	});
	switchesPage(self, CoordinatorToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: CallSplitIcon,
		switches: COORDINATOR_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: { make: { label: messages.message("toolMake") } },
	});
	self.contribute(SessionParts, [
		{ slot: "header", part: coordinatorPlugin.id("thread-head"), component: ThreadHeadItem },
	]);
	entryRenderer(self, ReportEntry, ReportBody);
	coordinatorCards(self);
	requestForm(self, InstructionsProposal, ProposalForm, {
		icon: CallSplitIcon,
		title: messages.message("proposalTitle"),
		description: ProposalDescription,
	});
});
