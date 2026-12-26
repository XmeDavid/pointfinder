export type UserRole = "admin" | "operator" | "participant";
export type {
  ActivityCheckInMetadata,
  CheckInMethod,
  CheckInVerification,
  TeamPositionSnapshotEntry,
} from "./checkIn";
export {
  CHECK_IN_METHODS,
  DEFAULT_CHECK_IN_RADIUS_M,
  MAX_CHECK_IN_RADIUS_M,
  MIN_CHECK_IN_RADIUS_M,
  isValidCheckInRadiusM,
  parseCheckInRadiusInput,
  resolveCheckInMethod,
  resolveCheckInRadiusM,
} from "./checkIn";
import type {
  ActivityCheckInMetadata,
  CheckInMethod,
  CheckInVerification,
  TeamPositionSnapshotEntry,
} from "./checkIn";

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export type GameStatus = "setup" | "live" | "ended";

/**
 * Game-scoped tag with a baked-in color.
 * Operator-only — never exposed to players.
 * Mirrors backend TagResponse DTO.
 */
export interface Tag {
  id: string;
  gameId: string;
  label: string;
  /** Seven-character hex color. */
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface Game {
  id: string;
  name: string;
  description: string;
  startDate: string | null;
  endDate: string | null;
  status: GameStatus;
  createdBy: string;
  operatorIds: string[];
  uniformAssignment: boolean;
  broadcastEnabled: boolean;
  broadcastCode: string | null;
  tileSource: string;
  unlockTrigger: string;
  enforceBaseOrder?: boolean;
  /**
   * OW-40: whether any route is enforced, the game's default route or any
   * stage. Route structure is setup-only while this holds. Null when the
   * server did not resolve it (list responses, older servers).
   */
  routeOrderEnforced?: boolean | null;
  /** ISO 639-1 code of the content's language; null when the organizer did not say. */
  contentLanguage?: string | null;
  /**
   * Game-scoped tag vocabulary. Operator-only.
   * Populated by GET /api/games/{gameId}/tags — NOT embedded in GameResponse
   * today, so this is filled by a separate query in useGameTagsMap.
   */
  tags?: Tag[];
  orgId?: string | null;
  orgName?: string | null;
  /** Method copied onto new bases. Changing it never rewrites existing bases. */
  defaultCheckInMethod: CheckInMethod;
  /** Fallback radius for LOCATION bases that do not override it. */
  defaultCheckInRadiusM: number;
  /** Scenario id when this is a tutorial's practice game; null or absent for a normal game. */
  tutorialScenario?: string | null
  /** When the server ends a practice game; null or absent for a normal game. */
  tutorialExpiresAt?: string | null
  /** Whether this game may use location check-in, as the server will enforce it; absent on older servers. */
  locationCheckInAllowed?: boolean | null
  /** What a list card shows about the game; only on list responses of newer servers. */
  summary?: GameListSummary | null
}

/** Counts and base positions for a card in the games list. */
export interface GameListSummary {
  baseCount: number
  challengeCount: number
  teamCount: number
  /** NFC bases whose tag is not linked yet. */
  unlinkedTagCount: number
  pendingReviewCount: number
  basePositions: { lat: number; lng: number }[]
}

export interface Base {
  id: string;
  gameId: string;
  name: string;
  description: string;
  lat: number;
  lng: number;
  nfcLinked: boolean;
  /** Operator-only. Written into the tag URL and printed into the QR code. */
  nfcToken?: string;
  sequenceNumber?: number | null;
  hidden: boolean;
  fixedChallengeId?: string;
  /**
   * Operator-only game-scoped tag IDs (Wave B unification). Resolved against
   * the game's tag vocabulary via `useGameTagsMap`. Only present on the
   * operator-facing `BaseResponse` DTO — the player-facing
   * `PlayerBaseResponse` intentionally omits this field, and a backend test
   * enforces the absence.
   */
  tagIds?: string[];
  /** Stage this base belongs to (v2 stages feature) */
  stageId?: string | null;
  /** How a team proves it reached this base. */
  checkInMethod: CheckInMethod;
  /** Raw operator value; null means "use the game default". */
  checkInRadiusM?: number | null;
}

export type { AnswerType, ChoiceOption } from "./challenge";
export { CHOICE_ANSWER_TYPES, isChoiceAnswerType } from "./challenge";
import type { AnswerType, ChoiceOption } from "./challenge";

export interface Challenge {
  quizRef?: import('@pointfinder/api').QuizRef;
  id: string;
  gameId: string;
  title: string;
  description: string;
  content: string;
  completionContent: string;
  answerType: AnswerType;
  autoValidate: boolean;
  correctAnswer?: string[];
  /** Operator-only options of a choice challenge, answer key included; absent on other types. */
  choiceOptions?: ChoiceOption[] | null;
  points: number;
  locationBound: boolean;
  unlocksBaseIds?: string[];
  /** Base this challenge is pinned to (the base's fixedChallengeId), when any. */
  fixedBaseId?: string;
  requirePresenceToSubmit: boolean;
  /**
   * Operator-only free-text notes. Only present on the operator-facing
   * `ChallengeResponse` DTO from `GET /api/games/{gameId}/challenges`.
   * The player-facing `PlayerChallengeResponse` served via
   * `GET /api/player/games/{gameId}/data` intentionally omits this
   * field, and a backend test enforces the absence.
   */
  operatorNotes?: string;
  /**
   * Operator-only game-scoped tag IDs (Wave B unification). Resolved against
   * the game's tag vocabulary via `useGameTagsMap`. Same privacy contract as
   * `operatorNotes` — never returned on player-facing endpoints.
   */
  tagIds?: string[];
}

export interface Team {
  id: string;
  gameId: string;
  name: string;
  joinCode: string;
  color: string;
  /** OW-05: most players this team takes; null or absent means no limit. */
  maxPlayers?: number | null;
}

export interface Player {
  id: string;
  teamId: string;
  deviceId: string;
  displayName: string;
  /** PF-01: saved to an account. Never the address. */
  hasAccount?: boolean;
}

export interface Assignment {
  id: string;
  gameId: string;
  baseId: string;
  challengeId: string;
  teamId?: string; // null = all teams
}

export type SubmissionStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "correct";

export interface Submission {
  id: string;
  teamId: string;
  challengeId: string;
  baseId: string;
  answer: string;
  /** Chosen option ids on a choice challenge; `answer` then holds their texts as the team saw them. */
  selectedOptionIds?: string[] | null;
  fileUrl?: string;
  fileUrls?: string[];
  status: SubmissionStatus;
  submittedAt: string;
  reviewedBy?: string;
  feedback?: string;
  points?: number;
  completionContent?: string;
}

export interface GameNotification {
  id: string;
  gameId: string;
  message: string;
  targetTeamId?: string;
  sentAt: string;
  sentBy: string;
}

export type InviteStatus = "pending" | "accepted" | "expired";

export interface OperatorInvite {
  id: string;
  gameId?: string;
  gameName?: string;
  email: string;
  status: InviteStatus;
  invitedBy: string;
  inviterName?: string;
  createdAt: string;
}

export interface TeamLocation {
  teamId: string;
  playerId: string;
  displayName: string;
  lat: number;
  lng: number;
  updatedAt: string;
}

export type BaseStatus = "not_visited" | "checked_in" | "submitted" | "completed" | "rejected";

export interface TeamBaseProgress {
  baseId: string;
  teamId: string;
  status: BaseStatus;
  checkedInAt?: string;
  challengeId?: string;
  submissionStatus?: string;
  /** Method the accepted check-in used. Absent for pre-feature rows. */
  checkInMethod?: CheckInMethod;
  verification?: CheckInVerification;
  /** Metres between the accepted fix and the base. */
  proofDistanceM?: number | null;
  /** Horizontal accuracy of the accepted fix, in metres. */
  proofAccuracyM?: number | null;
  proofCapturedAt?: string | null;
  /** Only filled for CLAIMED rows. */
  teamPositionsSnapshot?: TeamPositionSnapshotEntry[] | null;
}

export interface ActivityEvent {
  id: string;
  gameId: string;
  type: "check_in" | "submission" | "approval" | "rejection" | "operator_override" | "team_join" | "team_switch";
  teamId: string;
  baseId?: string;
  challengeId?: string;
  message: string;
  timestamp: string;
  /** Structured payload; check-ins carry method, verification and claim counts. */
  metadata?: ActivityCheckInMetadata | null;
}

// ─── State Snapshot Contract (P0 Track 2 Slices 1-3) ─────────────────────────
// Mirrors backend DTOs at:
//   backend/src/main/java/com/prayer/pointfinder/dto/response/OperatorSnapshotResponse.java
//   backend/src/main/java/com/prayer/pointfinder/dto/response/PlayerSnapshotResponse.java
// Any structural drift between these types and the backend DTOs is a bug.
// See docs/product/contracts.md section "Realtime, audit and operations".

export interface SnapshotLeaderboardEntry {
  teamId: string;
  teamName: string;
  color: string;
  points: number;
  completedChallenges: number;
}

export interface OperatorSnapshotGameInfo {
  id: string;
  name: string;
  description: string;
  /** Canonical game status: "setup", "live", or "ended". */
  status: GameStatus;
  /** "CHECK_IN", "SUBMISSION", or "COMPLETED". */
  unlockTrigger: string;
  enforceBaseOrder?: boolean;
  tileSource: string;
  startDate: string | null;
  endDate: string | null;
  uniformAssignment: boolean | null;
  broadcastEnabled: boolean | null;
  broadcastCode: string | null;
}

export interface OperatorSnapshotTeamInfo {
  id: string;
  name: string;
  color: string;
  score: number;
  memberCount: number;
}

export interface OperatorSnapshotResponse {
  /**
   * Monotonically-increasing state version. Bumped by the backend on every
   * state-mutating, snapshot-relevant broadcast. Compare against the
   * `stateVersion` carried on realtime envelopes to decide whether to replace
   * cached state wholesale.
   */
  stateVersion: number;
  /** Server-side wall clock at the moment the snapshot was built. */
  serverTime: string;
  game: OperatorSnapshotGameInfo;
  teams: OperatorSnapshotTeamInfo[];
  leaderboard: SnapshotLeaderboardEntry[];
  /** Count of submissions currently in `pending` status. */
  pendingReviews: number;
  /** Count of upload sessions currently active and not yet expired. */
  activeUploads: number;
  /** Count of completed-but-unlinked upload sessions past the needs-attention threshold. */
  needsAttention: number;
  /** OW-18: active uploads with no progress for the stall threshold. */
  stalledUploads?: number;
}

// Player snapshot — deliberately carries NO scoring information at any
// nesting depth. See PlayerSnapshotResponse.java for the product rule.

export interface PlayerSnapshotGameInfo {
  id: string;
  name: string;
  description: string;
  status: GameStatus;
  unlockTrigger: string;
  enforceBaseOrder?: boolean;
  tileSource: string;
  startDate: string | null;
  endDate: string | null;
}

export interface PlayerSnapshotTeamInfo {
  id: string;
  name: string;
  color: string;
  memberCount: number;
  // NO score field. Players do not see scores.
}

export interface PlayerSnapshotSubmissionSummary {
  id: string;
  baseId: string;
  challengeId: string;
  /** "pending", "approved", "rejected", "correct", "incorrect". NO points. */
  status: string;
  submittedAt: string;
  fileUrl?: string;
  fileUrls?: string[];
}

export interface PlayerSnapshotResponse {
  stateVersion: number;
  serverTime: string;
  game: PlayerSnapshotGameInfo;
  team: PlayerSnapshotTeamInfo;
  progress: unknown[];
  submissions: PlayerSnapshotSubmissionSummary[];
  uploadSessions: unknown[];
}
