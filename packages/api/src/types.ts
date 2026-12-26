/**
 * PointFinder API data types, as the backend serialises them.
 *
 * Kept in one file on purpose: it is the contract, and a reader should be
 * able to scan it top to bottom. Player-facing types never carry scores;
 * that rule is enforced by the backend and mirrored here.
 */

export type EntityId = string
/** ISO 8601 timestamp string. */
export type IsoDateTime = string

export type GameStatus = 'setup' | 'live' | 'ended'
export type SubmissionStatus = 'pending' | 'approved' | 'rejected' | 'correct'
export type BaseStatus = 'not_visited' | 'checked_in' | 'submitted' | 'completed' | 'rejected'
export type AnswerType = 'text' | 'file' | 'none' | 'single_choice' | 'multiple_choice'
export type UnlockTrigger = 'CHECK_IN' | 'SUBMISSION' | 'APPROVAL'
export type UserRole = 'admin' | 'operator' | 'participant'
export type PushPlatform = 'ios' | 'android'
/** How a team proves it reached a base. Server enum names. */
export type CheckInMethod = 'NFC' | 'QR' | 'LOCATION'
/** How much the server trusts a check-in row. */
export type CheckInVerification = 'VERIFIED' | 'CLAIMED' | 'OPERATOR'

// ---------------------------------------------------------------- auth

export interface PlayerJoinRequest {
  resumeSecret?: string
  joinCode: string
  displayName: string
  deviceId: string
}

export interface PlayerAuthResponse {
  guestResume?: { joinCode: string; secret: string }
  token: string
  player: { id: EntityId; displayName: string; deviceId: string }
  team: { id: EntityId; name: string; color: string }
  game: {
    id: EntityId
    name: string
    description: string
    status: GameStatus
    tileSource?: string | null
    /** ISO 639-1 code of the game's content language; null when the organizer did not say. */
    contentLanguage?: string | null
  }
}

/** PF-02: attach the calling guest participation to an account, creating it first when asked. */
export interface PlayerAccountLinkRequest {
  email?: string
  password?: string
  /** Required with `createAccount`. */
  name?: string
  createAccount: boolean
  /** The phone's account session token: links without retyping credentials. */
  accountAccessToken?: string
}

/** PF-01: recover an account's existing participation on this device. One of joinCode/gameId. */
export interface PlayerRecoverRequest {
  email: string
  password: string
  deviceId: string
  joinCode?: string
  gameId?: EntityId
}

export interface ParticipantRegisterRequest {
  email: string
  name: string
  password: string
  deviceId: string
}

export interface AccountJoinRequest {
  resumeSecret?: string
  joinCode: string
  displayName: string
  deviceId: string
}

export interface AccountParticipation {
  playerId: EntityId
  gameId: EntityId
  gameName: string
  gameStatus: GameStatus
  teamId: EntityId
  teamName: string
  teamColor: string
  joinedAt: IsoDateTime
}

/** The signed-in account as the player app sees it. Never carries scores. */
export interface AccountMeResponse {
  id: EntityId
  email: string
  name: string
  role: UserRole
  emailVerified: boolean
  participations: AccountParticipation[]
}

/** PF-03: the platform's XP. Never game points. */
export type XpAwardKind = 'check_in' | 'base_completed' | 'game_completed' | 'placement' | 'reversal'

export interface XpPlacement {
  gameId: EntityId | null
  gameName: string
  endedAt: IsoDateTime
  teamName: string | null
  placement: number | null
  tied: boolean
  teams: number
  completed: boolean
  eligible: boolean
  ineligibleReason: string | null
  xp: number
}

export interface XpProfileResponse {
  level: number
  xp: number
  xpForCurrentLevel: number
  xpForNextLevel: number
  gamesPlayed: number
  gamesCompleted: number
  basesCompleted: number
  placements: XpPlacement[]
}

export interface XpRewardResponse {
  /** `pending` while running (action XP included), `finalized` after the end, `invalidated` after reset. */
  state: 'pending' | 'finalized' | 'invalidated'
  finalizedAt: IsoDateTime | null
  xp: number
  awards: { kind: XpAwardKind; amount: number; count: number }[]
  placement: { placement: number | null; tied: boolean; teams: number; completed: boolean; eligible: boolean; ineligibleReason: string | null } | null
  /** Only for a linked participation. */
  level: { level: number; xp: number; xpForCurrentLevel: number; xpForNextLevel: number } | null
}

/** OW-14: one lifecycle transition of a game, oldest first when listed. */
export interface GameLifecycleEventResponse {
  id: EntityId
  fromStatus: GameStatus
  toStatus: GameStatus
  /** `operator`, `scheduled_end` or `practice_expired`. */
  reason: 'operator' | 'scheduled_end' | 'practice_expired'
  actorUserId: EntityId | null
  actorName: string | null
  resetProgress: boolean
  createdAt: IsoDateTime
}

export interface EndSummaryResponse {
  status: GameStatus
  pendingReviews: number
  teams: number
  players: number
}

export interface PlayerAccountResponse {
  linked: boolean
  email: string | null
  name: string | null
  emailVerified: boolean
}

export interface OperatorLoginRequest {
  email: string
  password: string
}

export interface UserResponse {
  id: EntityId
  name: string
  email: string
  role: UserRole
}

export interface OperatorAuthResponse {
  accessToken: string
  refreshToken: string
  user: UserResponse
}

export interface LogoutResponse {
  logoutUrl: string
}

export interface OidcExchangeRequest {
  handoff: string
  /** Stayed with whoever started the sign-in; the code opens nothing without it. */
  verifier: string
}

export interface OidcExchangeResponse extends OperatorAuthResponse {
  next: string
}

/** An account from before the login service, connected once on proof of its password. */
export interface ConnectOlderAccountRequest {
  email: string
  password: string
  /** True when the caller holds an organizer session, so a browser gets its cookie renewed. */
  organizer: boolean
}

export interface PushTokenRequest {
  pushToken: string
  platform?: PushPlatform
  /** PF-01: which phone registers; a participation may be on several. */
  deviceId?: string
}

// ---------------------------------------------------------------- game setup

export interface Game {
  id: EntityId
  name: string
  description: string
  status: GameStatus
  tileSource?: string
  /** ISO 639-1 code of the content's language; null or absent when unknown. Empty string clears it on update. */
  contentLanguage?: string | null
  startDate?: IsoDateTime | null
  endDate?: IsoDateTime | null
  createdBy?: EntityId | null
  operatorIds?: EntityId[] | null
  uniformAssignment?: boolean
  /** Teams check in at bases in one shared sequence, independently of assignments. */
  enforceBaseOrder?: boolean
  broadcastEnabled?: boolean
  broadcastCode?: string | null
  unlockTrigger?: UnlockTrigger
  /** Copied onto bases created after this point. Changing it never rewrites existing bases. */
  defaultCheckInMethod: CheckInMethod
  /** Metres. Used by every location base that does not override it. */
  defaultCheckInRadiusM: number
  orgId?: EntityId | null
  orgName?: string | null
}

export interface GameTag {
  id: EntityId
  gameId: EntityId
  label: string
  /** 7-char hex, e.g. "#3b82f6". */
  color: string
  createdAt: IsoDateTime
  updatedAt: IsoDateTime
}

export interface Base {
  id: EntityId
  gameId?: EntityId | null
  name: string
  description: string
  lat: number
  lng: number
  nfcLinked: boolean
  /** How a team proves it reached this base. */
  checkInMethod: CheckInMethod
  /** Metres. Null on operator DTOs means "inherit the game default"; player DTOs always resolve it. */
  checkInRadiusM?: number | null
  /** One-based route position; absent when base order is not enforced. */
  sequenceNumber?: number | null
  hidden?: boolean
  fixedChallengeId?: EntityId | null
  /** Operator-only. Written into the tag URL and verified at check-in. */
  nfcToken?: string | null
  /** Operator-only. */
  tagIds?: EntityId[] | null
}

export interface Challenge {
  quizRef?: import('./quizzes').QuizRef
  id: EntityId
  gameId?: EntityId | null
  title: string
  description: string
  content: string
  completionContent?: string | null
  answerType: AnswerType
  points: number
  unlocksBaseIds?: EntityId[] | null
  autoValidate?: boolean
  correctAnswer?: string[] | null
  /** Operator view of a choice challenge's options, answer key included; absent on other types and on player responses. */
  choiceOptions?: ChoiceOption[] | null
  /** Player view of a choice challenge's options, id and text only; absent on other types and on operator responses. */
  options?: PlayerChoiceOption[] | null
  locationBound?: boolean
  fixedBaseId?: EntityId | null
  requirePresenceToSubmit?: boolean
  operatorNotes?: string | null
  tagIds?: EntityId[] | null
}

/** One option of a choice challenge as the operator edits it. Omit `id` on a new option; ids are stable afterwards. */
export interface ChoiceOption {
  id?: string
  text: string
  correct: boolean
}

/** One option as a player sees it: no answer key. */
export interface PlayerChoiceOption {
  id: string
  text: string
}

export interface Assignment {
  id: EntityId
  gameId?: EntityId | null
  baseId: EntityId
  challengeId: EntityId
  /** Null means all teams. */
  teamId?: EntityId | null
}

export interface Team {
  id: EntityId
  gameId?: EntityId | null
  name: string
  joinCode?: string | null
  color: string
  /** OW-05: most players this team takes; null or absent means no limit. Operator-only. */
  maxPlayers?: number | null
}

export interface PlayerResponse {
  id: EntityId
  teamId: EntityId
  deviceId: string
  displayName: string
}

// ---------------------------------------------------------------- player gameplay

/** Per-base progress row for the player's team. Players see challenge titles, not base names. */
export interface BaseProgress {
  baseId: EntityId
  /** One-based position in the base's route (its stage, or the default route); absent when that route is not enforced. */
  sequenceNumber?: number | null
  /** The base's stage, which is also its route; null for the default route. */
  stageId?: EntityId | null
  challengeTitle?: string | null
  lat: number
  lng: number
  nfcLinked: boolean
  /** How a team proves it reached this base. */
  checkInMethod: CheckInMethod
  /** Metres, already resolved against the game default. */
  checkInRadiusM?: number | null
  status: BaseStatus
  checkedInAt?: IsoDateTime | null
  challengeId?: EntityId | null
  submissionStatus?: string | null
}

/** One GPS sample as the wire carries it. */
export interface CheckInFix {
  lat: number
  lng: number
  accuracy: number
  capturedAt: IsoDateTime
}

/**
 * A typed proof of presence. The legacy body `{ nfcToken }` is still accepted
 * by the server at NFC bases, but nothing in this repo sends it any more.
 */
export type CheckInRequest =
  | { method: 'nfc' | 'qr'; token: string }
  | { method: 'geo'; lat: number; lng: number; accuracy: number; capturedAt: IsoDateTime; claimed: boolean; dwell?: CheckInFix[] }

export interface CheckInChallengeInfo {
  quizRef?: import('./quizzes').QuizRef
  id: EntityId
  title: string
  description: string
  content: string
  completionContent?: string | null
  answerType: AnswerType
  /** Options to choose from on a choice challenge, id and text only; absent otherwise. */
  options?: PlayerChoiceOption[] | null
  points: number
  requirePresenceToSubmit?: boolean
}

export interface CheckInResponse {
  checkInId: EntityId
  baseId: EntityId
  checkedInAt: IsoDateTime
  method: CheckInMethod
  verification: CheckInVerification
  challenge?: CheckInChallengeInfo | null
}

export interface PlayerSubmissionRequest {
  baseId: EntityId
  challengeId: EntityId
  answer: string
  /** Chosen option ids on a choice challenge; exactly one for single_choice. */
  selectedOptionIds?: string[] | null
  fileUrl?: string | null
  fileUrls?: string[] | null
  /** UUID chosen by the client so a retried request is not a duplicate. */
  idempotencyKey?: string | null
}

export interface PlayerSubmissionResponse {
  id: EntityId
  teamId: EntityId
  challengeId: EntityId
  baseId: EntityId
  answer: string
  fileUrl?: string | null
  fileUrls?: string[] | null
  status: SubmissionStatus
  submittedAt: IsoDateTime
  feedback?: string | null
  completionContent?: string | null
  selectedOptionIds?: string[] | null
}

export interface SubmissionResponse extends PlayerSubmissionResponse {
  reviewedBy?: EntityId | null
  points?: number | null
}

export interface LocationUpdateRequest {
  lat: number
  lng: number
  /** Horizontal accuracy in metres. Not stored by the backend yet. */
  accuracy?: number
  /** When the fix was taken on the device. Not stored by the backend yet. */
  capturedAt?: IsoDateTime
}

/** One base route of a game as seen by a team: a stage's bases, or the bases without a stage (`stageId` null). */
export interface RouteStatus {
  stageId: EntityId | null
  enforceBaseOrder: boolean
  /** Null when the route is not enforced or every base of it is checked in. */
  nextRequiredBaseNumber: number | null
}

export interface GameDataResponse {
  gameStatus?: GameStatus | null
  /** True when any route of the game is enforced. */
  enforceBaseOrder?: boolean
  /** Next required base of the first enforced route that still has one; null when finished. Prefer `routes`. */
  nextRequiredBaseNumber?: number | null
  /** Every route with the team's next required base, stages first then the default route. */
  routes?: RouteStatus[]
  unlockTrigger?: UnlockTrigger | null
  bases: Base[]
  challenges: Challenge[]
  assignments: Assignment[]
  progress: BaseProgress[]
}

export interface PlayerNotificationResponse {
  id: EntityId
  gameId: EntityId
  message: string
  targetTeamId?: EntityId | null
  sentAt: IsoDateTime
  sentBy: EntityId
}

export interface UnseenCountResponse {
  count: number
}

/** A file or document a team may see. Operator-only fields are stripped by the backend. */
export interface PlayerResource {
  id: EntityId
  gameId: EntityId | null
  type: 'file' | 'document'
  name: string
  contentType: string
  /** Rich HTML for documents, already enriched with embed URLs; null for files. */
  content: string | null
  sizeBytes: number
  sharedWithPlayers: boolean
  /** Presigned and short-lived (about an hour); null for documents or when storage is off. */
  downloadUrl: string | null
  createdAt: IsoDateTime
}

// ---------------------------------------------------------------- media uploads

export interface UploadSessionInitRequest {
  /** Stable per local attachment, so a lost start response recovers the same session. */
  mediaItemKey?: string | null
  originalFileName?: string | null
  contentType: string
  totalSizeBytes: number
  chunkSizeBytes?: number | null
}

export interface UploadSessionResponse {
  sessionId: EntityId
  gameId: EntityId
  mediaItemKey?: string | null
  originalFileName?: string | null
  contentType: string
  totalSizeBytes: number
  chunkSizeBytes: number
  totalChunks: number
  uploadedChunks: number[]
  status: string
  fileUrl?: string | null
  expiresAt: IsoDateTime
}

// ---------------------------------------------------------------- snapshots

export interface PlayerSnapshotGameInfo {
  id: EntityId
  name: string
  description?: string | null
  status: GameStatus
  enforceBaseOrder?: boolean
  nextRequiredBaseNumber?: number | null
  /** ISO 639-1 code of the game's content language; null when the organizer did not say. */
  contentLanguage?: string | null
  /** Every route with the team's next required base, stages first then the default route. */
  routes?: RouteStatus[]
  unlockTrigger?: UnlockTrigger | null
  tileSource?: string | null
  startDate?: IsoDateTime | null
  endDate?: IsoDateTime | null
}

export interface PlayerSnapshotTeamInfo {
  id: EntityId
  name: string
  color?: string | null
  memberCount: number
}

export interface PlayerSnapshotSubmissionSummary {
  id: EntityId
  baseId?: EntityId | null
  challengeId?: EntityId | null
  status?: string | null
  submittedAt?: IsoDateTime | null
  fileUrl?: string | null
  fileUrls?: string[] | null
}

/** Canonical player state. Structurally score-free. */
export interface PlayerSnapshotResponse {
  stateVersion: number
  serverTime: IsoDateTime
  game: PlayerSnapshotGameInfo
  team: PlayerSnapshotTeamInfo
  progress: BaseProgress[]
  submissions: PlayerSnapshotSubmissionSummary[]
  uploadSessions: UploadSessionResponse[]
}

export interface OperatorSnapshotGameInfo extends PlayerSnapshotGameInfo {
  uniformAssignment?: boolean | null
  broadcastEnabled?: boolean | null
  broadcastCode?: string | null
}

export interface OperatorSnapshotTeamInfo {
  id: EntityId
  name: string
  color?: string | null
  score: number
  memberCount: number
}

export interface LeaderboardEntry {
  teamId: EntityId
  teamName: string
  color: string
  points: number
  completedChallenges: number
}

export interface OperatorSnapshotResponse {
  stateVersion: number
  serverTime: IsoDateTime
  game: OperatorSnapshotGameInfo
  teams: OperatorSnapshotTeamInfo[]
  leaderboard: LeaderboardEntry[]
  pendingReviews: number
  activeUploads: number
  needsAttention: number
}

// ---------------------------------------------------------------- operator monitoring

export interface TeamLocationResponse {
  teamId: EntityId
  playerId?: EntityId | null
  displayName?: string | null
  lat: number
  lng: number
  updatedAt: IsoDateTime
}

export interface TeamBaseProgressResponse {
  baseId: EntityId
  teamId: EntityId
  status: BaseStatus
  checkedInAt?: IsoDateTime | null
  challengeId?: EntityId | null
  submissionStatus?: string | null
}

export interface ActivityEvent {
  id: EntityId
  gameId: EntityId
  type: string
  teamId?: EntityId | null
  baseId?: EntityId | null
  challengeId?: EntityId | null
  message: string
  timestamp: IsoDateTime
}

export interface ReviewSubmissionRequest {
  status: Extract<SubmissionStatus, 'approved' | 'rejected'>
  feedback?: string | null
  points?: number | null
}

export interface NotificationResponse {
  id: EntityId
  gameId: EntityId
  message: string
  targetTeamId?: EntityId | null
  sentAt: IsoDateTime
  sentBy: EntityId
}

export interface SendNotificationRequest {
  message: string
  targetTeamId?: EntityId | null
}

export interface OperatorNotificationSettings {
  gameId: EntityId
  userId: EntityId
  notifyPendingSubmissions: boolean
  notifyAllSubmissions: boolean
  notifyCheckIns: boolean
}

export type UpdateOperatorNotificationSettingsRequest = Omit<OperatorNotificationSettings, 'gameId' | 'userId'>

// ---------------------------------------------------------------- operator setup requests

export interface CreateGameRequest {
  name: string
  description?: string
  startDate?: IsoDateTime | null
  endDate?: IsoDateTime | null
  uniformAssignment?: boolean
  enforceBaseOrder?: boolean
  tileSource?: string | null
  defaultCheckInMethod?: CheckInMethod | null
  defaultCheckInRadiusM?: number | null
}

export interface UpdateGameRequest extends CreateGameRequest {
  broadcastEnabled?: boolean
}

export interface UpdateGameStatusRequest {
  status: GameStatus
  resetProgress?: boolean
}

export interface UpsertBaseRequest {
  name: string
  description?: string
  lat: number
  lng: number
  fixedChallengeId?: EntityId | null
  hidden?: boolean
  /** Null on create means "copy the game default"; null on update means "leave unchanged". */
  checkInMethod?: CheckInMethod | null
  /** Metres, 5..200. Null inherits the game default. */
  checkInRadiusM?: number | null
  tagIds?: EntityId[] | null
}

export interface UpsertChallengeRequest {
  title: string
  description?: string
  content?: string
  completionContent?: string
  answerType?: AnswerType
  autoValidate?: boolean
  correctAnswer?: string[]
  /** Required for single_choice and multiple_choice; ignored on other types. */
  choiceOptions?: ChoiceOption[] | null
  points?: number
  locationBound?: boolean
  fixedBaseId?: EntityId | null
  unlocksBaseIds?: EntityId[] | null
  requirePresenceToSubmit?: boolean
  operatorNotes?: string | null
  tagIds?: EntityId[] | null
}

export interface CreateTeamRequest {
  name: string
}

export interface UpdateTeamRequest {
  name: string
  color?: string | null
  /** OW-05: 1..500. Omit to keep the current limit. */
  maxPlayers?: number | null
  /** Removes the limit; wins over `maxPlayers`. */
  clearMaxPlayers?: boolean | null
}

export interface CreateAssignmentRequest {
  baseId: EntityId
  challengeId: EntityId
  /** Null means all teams. */
  teamId?: EntityId | null
}

export interface CreateTagRequest {
  label: string
  /** Backend assigns the next palette swatch when omitted. */
  color?: string | null
}

export interface UpdateTagRequest {
  label?: string | null
  color?: string | null
}

// ---------------------------------------------------------------- rescue actions

export interface MarkCompletedRequest {
  quizRunId?: EntityId
  expectedQuizSlotVersion?: number
  challengeId: EntityId
  reason?: string | null
  pointsOverride?: number | null
}

export interface UnlockOverrideRequest {
  reason?: string | null
}

export interface BaseUnlockOverrideResponse {
  id: EntityId
  gameId: EntityId
  teamId: EntityId
  baseId: EntityId
  createdByOperatorId?: EntityId | null
  createdByDisplayName?: string | null
  reason?: string | null
  createdAt: IsoDateTime
}

// ---------------------------------------------------------------- team variables

export interface TeamVariable {
  key: string
  teamValues: Record<EntityId, string>
}

export interface TeamVariablesResponse {
  variables: TeamVariable[]
}

export interface TeamVariablesCompletenessResponse {
  complete: boolean
  errors: string[]
}

// ---------------------------------------------------------------- invites and orgs

export interface InviteRequest {
  email: string
  gameId?: EntityId | null
}

export interface InviteResponse {
  id: EntityId
  gameId?: EntityId | null
  gameName?: string | null
  email: string
  status: 'pending' | 'accepted' | 'expired'
  invitedBy: EntityId
  inviterName?: string | null
  createdAt?: IsoDateTime | null
}

export interface Workspace {
  id: EntityId
  name: string
  kind: string
}

// ---------------------------------------------------------------- realtime

export type RealtimeEventType =
  | 'activity'
  | 'game_config'
  | 'game_status'
  | 'location'
  | 'notification'
  | 'presence'
  | 'stage_unlock'
  | 'leaderboard'
  | 'submission_status'

export interface RealtimeEnvelope<T = unknown> {
  version: number
  type: RealtimeEventType | (string & {})
  gameId?: EntityId | null
  emittedAt?: IsoDateTime | null
  /** Present on state-mutating events. Compare with snapshot.stateVersion. */
  stateVersion?: number | null
  data?: T
}

// ---------------------------------------------------------------- errors

export interface ApiErrorBody {
  retryable?: boolean
  status?: number
  message?: string
  code?: string
  errors?: Record<string, string>
  timestamp?: string
}

// ── PF-07/PF-08: publication and Explore ─────────────────────────────────

/** Stable setting label for a public summary. */
export type PublicationCategory = 'coast' | 'forest' | 'city' | 'other'

/** `open`: a public admission team is designated; `code`: the organizer hands out join codes. */
export type PublicationAdmission = 'open' | 'code'

/** The publisher's summary. Saving it never lists or delists the game. */
export interface GamePublicationRequest {
  title: string
  summary: string
  place: string
  /** Send both coordinates to set the public location; omit both or send two nulls to keep it. */
  lat?: number | null
  lng?: number | null
  category: PublicationCategory
  /** A team of this game Explore may place new accounts on; null keeps public admission disabled. */
  admissionTeamId?: EntityId | null
}

/** The publisher's (and admin's) view of a game's publication. */
export interface GamePublicationResponse {
  gameId: EntityId
  gameName: string
  gameStatus: GameStatus
  organizer: string | null
  /** ISO 639-1 code of the game's content language; null when the organizer did not say. */
  contentLanguage: string | null
  title: string
  summary: string
  place: string
  lat: number | null
  lng: number | null
  category: PublicationCategory
  admissionTeamId: EntityId | null
  admissionTeamName: string | null
  listed: boolean
  publishedAt: IsoDateTime | null
  publishedById: EntityId | null
  publishedByName: string | null
  featured: boolean
  featuredAt: IsoDateTime | null
  updatedAt: IsoDateTime
  /** A platform admin removed the listing; it cannot be listed again until an admin releases it. */
  moderationHold: boolean
}

/** Bounded Explore query. `lat`/`lng` together; `radiusKm` needs them. */
export interface ExploreQuery {
  q?: string
  category?: PublicationCategory
  featured?: boolean
  lat?: number
  lng?: number
  radiusKm?: number
  /** 0-based. */
  page?: number
  /** 1..50, default 20. */
  size?: number
}

/**
 * A listing as a signed-in account sees it: the deliberate public summary only.
 * `joinable` is whether a new participation can be created from Explore now
 * (admission open and the game live); a saved participation always recovers.
 */
export interface ExploreGameResponse {
  gameId: EntityId
  title: string
  summary: string
  place: string
  lat: number | null
  lng: number | null
  category: PublicationCategory
  organizer: string | null
  /** ISO 639-1 code of the game's content language; null when the organizer did not say. */
  contentLanguage: string | null
  gameStatus: GameStatus
  admission: PublicationAdmission
  joinable: boolean
  featured: boolean
  startDate: IsoDateTime | null
  endDate: IsoDateTime | null
  publishedAt: IsoDateTime
  /** Only when the query carried a position and the listing has coordinates. */
  distanceKm: number | null
  /** This account already participates; `playerId` is that participation. */
  joined: boolean
  playerId: EntityId | null
}

export interface ExplorePageResponse {
  items: ExploreGameResponse[]
  page: number
  size: number
  total: number
  hasMore: boolean
}

export interface ExploreJoinRequest {
  displayName: string
  deviceId: string
}

/** OW-06: why an account reports a public listing. */
export type PublicationReportReason = 'inappropriate' | 'misleading' | 'unsafe' | 'spam' | 'other'

export interface PublicationReportRequest {
  reason: PublicationReportReason
  /** Up to 1000 characters. */
  details?: string | null
}

/** OW-06: an open report as a platform admin reads it. Never sent to publishers. */
export interface PublicationReportResponse {
  id: EntityId
  gameId: EntityId
  gameName: string
  /** Whether Explore still lists the game. */
  listed: boolean
  reason: PublicationReportReason
  details: string | null
  reporterName: string
  createdAt: IsoDateTime
}
