import { create } from 'zustand'

export type GameMode = 'build' | 'command' | 'review' | 'results'
export type DrawerTab = 'bases' | 'challenges' | 'teams' | 'stages' | 'nfc' | 'documents'

interface WorkspaceState {
  mode: GameMode
  /** The organizer picked the mode, so opening the game must not pick one for them. */
  modeChosen: boolean
  drawerOpen: boolean
  drawerTab: DrawerTab
  selectedBaseId: string | null
  challengeOriginBaseId: string | null
  selectedChallengeId: string | null
  selectedTeamId: string | null
  selectedStageId: string | null
  selectedSubmissionId: string | null
  inspectedTeamId: string | null
  inspectedBaseId: string | null
  preInspectMapView: { center: [number, number]; zoom: number } | null
  leaderboardOpen: boolean
  notificationSenderOpen: boolean
  settingsPanelOpen: boolean
  readinessExpanded: boolean
  teamLocationsVisible: boolean
  impersonatedTeamId: string | null
  /** A one-shot request for the Bases tab to open its route editor; never persisted. */
  routeEditorRequested: boolean
}

interface WorkspaceActions {
  setMode: (mode: GameMode) => void
  openDrawer: (tab?: DrawerTab) => void
  closeDrawer: () => void
  setDrawerTab: (tab: DrawerTab) => void
  selectBase: (id: string | null) => void
  selectChallenge: (id: string | null) => void
  openBaseChallenge: (baseId: string, challengeId: string) => void
  selectTeam: (id: string | null) => void
  selectStage: (id: string | null) => void
  selectSubmission: (id: string | null) => void
  inspectTeam: (id: string | null) => void
  inspectBase: (id: string | null) => void
  saveMapView: (center: [number, number], zoom: number) => void
  toggleLeaderboard: () => void
  toggleNotificationSender: () => void
  toggleSettingsPanel: () => void
  setSettingsPanelOpen: (open: boolean) => void
  setReadinessExpanded: (open: boolean) => void
  toggleTeamLocations: () => void
  impersonateTeam: (id: string | null) => void
  /** Opens the Bases tab on its route editor (from settings or a stage). */
  openRouteEditor: () => void
  clearRouteEditorRequest: () => void
  reset: () => void
}

const initialState: WorkspaceState = {
  mode: 'build',
  modeChosen: false,
  drawerOpen: false,
  drawerTab: 'bases',
  selectedBaseId: null,
  selectedChallengeId: null,
  challengeOriginBaseId: null,
  selectedTeamId: null,
  selectedStageId: null,
  selectedSubmissionId: null,
  inspectedTeamId: null,
  inspectedBaseId: null,
  preInspectMapView: null,
  leaderboardOpen: false,
  notificationSenderOpen: false,
  settingsPanelOpen: false,
  readinessExpanded: false,
  teamLocationsVisible: true,
  impersonatedTeamId: null,
  routeEditorRequested: false,
}

export const useWorkspaceStore = create<WorkspaceState & WorkspaceActions>()((set) => ({
  ...initialState,

  setMode: (mode) => set({
    mode,
    modeChosen: true,
    drawerOpen: false,
    inspectedTeamId: null,
    inspectedBaseId: null,
    settingsPanelOpen: false,
    preInspectMapView: null,
  }),

  openDrawer: (tab) => set(() => ({
    drawerOpen: true,
    ...(tab ? { drawerTab: tab } : {}),
  })),

  closeDrawer: () => set({ drawerOpen: false }),
  setDrawerTab: (tab) => set({ drawerTab: tab }),

  selectBase: (id) => set({
    challengeOriginBaseId: null,
    selectedBaseId: id,
    selectedChallengeId: null,
    selectedTeamId: null,
    ...(id ? { drawerOpen: true, drawerTab: 'bases' as const } : {}),
  }),

  openBaseChallenge: (baseId, challengeId) => set({challengeOriginBaseId:baseId,selectedBaseId:baseId,selectedChallengeId:challengeId,drawerOpen:true,drawerTab:"challenges"}),
  selectChallenge: (id) => set({
    challengeOriginBaseId: null,
    selectedChallengeId: id,
    selectedBaseId: null,
    selectedTeamId: null,
    ...(id ? { drawerOpen: true, drawerTab: 'challenges' as const } : {}),
  }),

  selectTeam: (id) => set({
    selectedTeamId: id,
    selectedBaseId: null,
    selectedChallengeId: null,
    ...(id ? { drawerOpen: true, drawerTab: 'teams' as const } : {}),
  }),

  selectStage: (id) => set({
    selectedStageId: id,
    selectedBaseId: null,
    selectedChallengeId: null,
    selectedTeamId: null,
  }),

  selectSubmission: (id) => set({ selectedSubmissionId: id }),
  inspectTeam: (id) => set({ inspectedTeamId: id, inspectedBaseId: null, preInspectMapView: null }),
  inspectBase: (id) => set({
    inspectedBaseId: id,
    inspectedTeamId: null,
    ...(!id ? { preInspectMapView: null } : {}),
  }),
  saveMapView: (center, zoom) => set({ preInspectMapView: { center, zoom } }),
  toggleLeaderboard: () => set((s) => ({ leaderboardOpen: !s.leaderboardOpen })),
  toggleNotificationSender: () => set((s) => ({ notificationSenderOpen: !s.notificationSenderOpen })),
  toggleSettingsPanel: () => set((s) => ({ settingsPanelOpen: !s.settingsPanelOpen })),
  setSettingsPanelOpen: (open) => set({ settingsPanelOpen: open }),
  setReadinessExpanded: (open) => set({ readinessExpanded: open }),
  toggleTeamLocations: () => set((s) => ({ teamLocationsVisible: !s.teamLocationsVisible })),
  impersonateTeam: (id) => set({ impersonatedTeamId: id }),
  openRouteEditor: () => set({
    routeEditorRequested: true,
    drawerOpen: true,
    drawerTab: 'bases',
    selectedBaseId: null,
    selectedChallengeId: null,
    selectedTeamId: null,
    challengeOriginBaseId: null,
    settingsPanelOpen: false,
  }),
  clearRouteEditorRequest: () => set({ routeEditorRequested: false }),
  reset: () => set(initialState),
}))

// A route-editor request lives only while the Bases tab is open in the drawer: closing the
// drawer, switching tab or mode, or resetting drops it, so it cannot reopen the editor later.
useWorkspaceStore.subscribe((state) => {
  if (state.routeEditorRequested && !(state.drawerOpen && state.drawerTab === 'bases')) {
    useWorkspaceStore.setState({ routeEditorRequested: false })
  }
})
