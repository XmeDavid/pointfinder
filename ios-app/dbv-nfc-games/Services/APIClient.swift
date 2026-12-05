import Foundation

enum APIError: LocalizedError {
    case invalidURL
    case invalidResponse
    case httpError(statusCode: Int, message: String)
    case decodingError(Error)
    case networkError(Error)
    case authExpired

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return Translations.string("apiError.invalidURL")
        case .invalidResponse:
            return Translations.string("apiError.invalidResponse")
        case .httpError(let code, let message):
            return String(format: Translations.string("apiError.httpError"), code, message)
        case .decodingError(let error):
            return String(format: Translations.string("apiError.decodingError"), error.localizedDescription)
        case .networkError(let error):
            return error.localizedDescription
        case .authExpired:
            return Translations.string("apiError.authExpired")
        }
    }
}

actor APIClient {

    private let baseURL: String
    private let session: URLSession
    private let decoder: JSONDecoder
    private let encoder: JSONEncoder

    // MARK: - Token Refresh State

    private var storedRefreshToken: String?
    private var onTokensRefreshed: (@Sendable (String, String, UUID) async -> Void)?
    private var onAuthFailure: (@Sendable () async -> Void)?
    private var isRefreshing = false
    private var refreshWaiters: [CheckedContinuation<String, any Error>] = []

    init(baseURL: String = AppConfiguration.apiBaseURL, session: URLSession? = nil) {
        self.baseURL = baseURL
        self.session = session ?? CertificatePinningDelegate.makePinnedSession()
        self.decoder = JSONDecoder()
        self.encoder = JSONEncoder()
    }

    // MARK: - Auth Configuration

    /// Configure automatic token refresh for operator sessions.
    /// - Parameters:
    ///   - refreshToken: The current refresh token
    ///   - onTokensRefreshed: Called with (accessToken, refreshToken, userId) when tokens are refreshed
    func configureOperatorAuth(
        refreshToken: String,
        onTokensRefreshed: @escaping @Sendable (String, String, UUID) async -> Void
    ) {
        self.storedRefreshToken = refreshToken
        self.onTokensRefreshed = onTokensRefreshed
    }

    /// Set a global auth-failure handler used for unrecoverable 401/403 responses.
    func setAuthFailureHandler(_ onAuthFailure: @escaping @Sendable () async -> Void) {
        self.onAuthFailure = onAuthFailure
    }

    func updateRefreshToken(_ token: String) {
        self.storedRefreshToken = token
    }

    func clearAuth() {
        self.storedRefreshToken = nil
        self.onTokensRefreshed = nil
    }

    // MARK: - Auth

    func playerJoin(request: PlayerJoinRequest) async throws -> PlayerAuthResponse {
        try await post("/api/auth/player/join", body: request)
    }

    func operatorLogin(request: OperatorLoginRequest) async throws -> OperatorAuthResponse {
        try await post("/api/auth/login", body: request)
    }

    func getCurrentUser(token: String) async throws -> UserResponse {
        try await get("/api/users/me", token: token)
    }

    // MARK: - Player Endpoints

    func checkIn(gameId: UUID, baseId: UUID, nfcToken: String? = nil, token: String) async throws -> CheckInResponse {
        try await post("/api/player/games/\(gameId)/bases/\(baseId)/check-in",
                       body: CheckInRequest(nfcToken: nfcToken),
                       token: token)
    }

    func getProgress(gameId: UUID, token: String) async throws -> [BaseProgress] {
        try await get("/api/player/games/\(gameId)/progress", token: token)
    }

    func getBases(gameId: UUID, token: String) async throws -> [Base] {
        try await get("/api/player/games/\(gameId)/bases", token: token)
    }

    /// Fetch all game data at once for offline caching
    func getGameData(gameId: UUID, token: String) async throws -> GameDataResponse {
        try await get("/api/player/games/\(gameId)/data", token: token)
    }

    func submitAnswer(gameId: UUID, request: PlayerSubmissionRequest, token: String) async throws -> SubmissionResponse {
        try await post("/api/player/games/\(gameId)/submissions", body: request, token: token)
    }

    func createUploadSession(
        gameId: UUID,
        request: UploadSessionInitRequest,
        token: String
    ) async throws -> UploadSessionResponse {
        try await post("/api/player/games/\(gameId)/uploads/sessions", body: request, token: token)
    }

    func uploadSessionChunk(
        gameId: UUID,
        sessionId: UUID,
        chunkIndex: Int,
        chunkData: Data,
        token: String
    ) async throws -> UploadSessionResponse {
        var request = try buildRequest(
            path: "/api/player/games/\(gameId)/uploads/sessions/\(sessionId)/chunks/\(chunkIndex)",
            method: "PUT",
            token: token
        )
        request.httpBody = chunkData
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        return try await execute(request)
    }

    func getUploadSession(gameId: UUID, sessionId: UUID, token: String) async throws -> UploadSessionResponse {
        try await get("/api/player/games/\(gameId)/uploads/sessions/\(sessionId)", token: token)
    }

    func completeUploadSession(gameId: UUID, sessionId: UUID, token: String) async throws -> UploadSessionResponse {
        try await post(
            "/api/player/games/\(gameId)/uploads/sessions/\(sessionId)/complete",
            body: EmptyBody(),
            token: token
        )
    }

    func cancelUploadSession(gameId: UUID, sessionId: UUID, token: String) async throws {
        try await deleteVoid("/api/player/games/\(gameId)/uploads/sessions/\(sessionId)", token: token)
    }

    func updateLocation(gameId: UUID, lat: Double, lng: Double, token: String) async throws {
        try await postVoid("/api/player/games/\(gameId)/location",
                           body: LocationUpdateBody(lat: lat, lng: lng),
                           token: token)
    }

    func registerPushToken(_ pushToken: String, token: String) async throws {
        try await putVoid("/api/player/push-token",
                          body: PushTokenBody(pushToken: pushToken, platform: nil),
                          token: token)
    }

    func deletePlayerAccount(token: String) async throws {
        try await deleteVoid("/api/player/me", token: token)
    }

    func deleteOperatorAccount(token: String) async throws {
        try await deleteVoid("/api/users/me", token: token)
    }

    func getPlayerNotifications(token: String) async throws -> [PlayerNotificationResponse] {
        try await get("/api/player/notifications", token: token)
    }

    // MARK: - Snapshot (P0 Track 2)
    //
    // Single backend endpoint at `GET /api/games/{gameId}/snapshot` serves
    // both player and operator JWTs. The backend branches on the caller's
    // role and returns a role-scoped shape — the two iOS methods below
    // hit the same URL but decode into different DTOs. Callers must pick
    // the right method for the current auth type; calling the operator
    // variant with a player JWT (or vice versa) will fail decoding even
    // though the HTTP call succeeds.

    func getPlayerSnapshot(gameId: UUID, token: String) async throws -> PlayerSnapshotResponse {
        try await get("/api/games/\(gameId)/snapshot", token: token)
    }

    func getOperatorSnapshot(gameId: UUID, token: String) async throws -> OperatorSnapshotResponse {
        try await get("/api/games/\(gameId)/snapshot", token: token)
    }

    func getUnseenNotificationCount(token: String) async throws -> UnseenCountResponse {
        try await get("/api/player/notifications/unseen-count", token: token)
    }

    func markNotificationsSeen(token: String) async throws {
        try await postVoid("/api/player/notifications/mark-seen", body: EmptyBody(), token: token)
    }

    // MARK: - Operator Endpoints

    func getGames(token: String) async throws -> [Game] {
        try await get("/api/games", token: token)
    }

    func getGameBases(gameId: UUID, token: String) async throws -> [Base] {
        try await get("/api/games/\(gameId)/bases", token: token)
    }

    func linkBaseNfc(gameId: UUID, baseId: UUID, token: String) async throws -> Base {
        try await patch("/api/games/\(gameId)/bases/\(baseId)/nfc-link", token: token)
    }

    func getChallenges(gameId: UUID, token: String) async throws -> [Challenge] {
        try await get("/api/games/\(gameId)/challenges", token: token)
    }

    func getAssignments(gameId: UUID, token: String) async throws -> [Assignment] {
        try await get("/api/games/\(gameId)/assignments", token: token)
    }

    func createAssignment(gameId: UUID, request: CreateAssignmentRequest, token: String) async throws -> Assignment {
        try await post("/api/games/\(gameId)/assignments", body: request, token: token)
    }

    func deleteAssignment(gameId: UUID, assignmentId: UUID, token: String) async throws {
        try await deleteVoid("/api/games/\(gameId)/assignments/\(assignmentId)", token: token)
    }

    // MARK: - Operator Monitoring Endpoints

    func getTeams(gameId: UUID, token: String) async throws -> [Team] {
        try await get("/api/games/\(gameId)/teams", token: token)
    }

    func manualCheckIn(gameId: UUID, teamId: UUID, baseId: UUID, token: String) async throws -> CheckInResponse {
        try await post(
            "/api/games/\(gameId)/teams/\(teamId)/check-in/\(baseId)",
            body: EmptyBody(),
            token: token
        )
    }

    /// Operator rescue — synthesize an APPROVED submission for the team at
    /// the given base. Returns the resulting Submission.
    func markCompleted(
        gameId: UUID,
        teamId: UUID,
        baseId: UUID,
        request: MarkCompletedRequest,
        token: String
    ) async throws -> SubmissionResponse {
        try await post(
            "/api/games/\(gameId)/teams/\(teamId)/bases/\(baseId)/mark-completed",
            body: request,
            token: token
        )
    }

    /// Operator rescue — create (or return the existing active) unlock override
    /// making the hidden base visible to the team.
    func createUnlockOverride(
        gameId: UUID,
        teamId: UUID,
        baseId: UUID,
        request: UnlockOverrideRequest,
        token: String
    ) async throws -> BaseUnlockOverrideResponse {
        try await post(
            "/api/games/\(gameId)/teams/\(teamId)/bases/\(baseId)/unlock-override",
            body: request,
            token: token
        )
    }

    /// Operator rescue — soft-delete the active unlock override for the (team, base) pair.
    func removeUnlockOverride(
        gameId: UUID,
        teamId: UUID,
        baseId: UUID,
        token: String
    ) async throws {
        try await deleteVoid(
            "/api/games/\(gameId)/teams/\(teamId)/bases/\(baseId)/unlock-override",
            token: token
        )
    }

    /// Operator rescue — list active unlock overrides for the team.
    func listUnlockOverrides(
        gameId: UUID,
        teamId: UUID,
        token: String
    ) async throws -> [BaseUnlockOverrideResponse] {
        try await get(
            "/api/games/\(gameId)/teams/\(teamId)/unlock-overrides",
            token: token
        )
    }

    func getTeamLocations(gameId: UUID, token: String) async throws -> [TeamLocationResponse] {
        try await get("/api/games/\(gameId)/monitoring/locations", token: token)
    }

    func getTeamProgress(gameId: UUID, token: String) async throws -> [TeamBaseProgressResponse] {
        try await get("/api/games/\(gameId)/monitoring/progress", token: token)
    }

    func getSubmissions(gameId: UUID, token: String) async throws -> [SubmissionResponse] {
        try await get("/api/games/\(gameId)/submissions", token: token)
    }

    func reviewSubmission(
        gameId: UUID,
        submissionId: UUID,
        status: String,
        feedback: String?,
        points: Int? = nil,
        token: String
    ) async throws -> SubmissionResponse {
        try await patch(
            "/api/games/\(gameId)/submissions/\(submissionId)/review",
            body: ReviewSubmissionBody(status: status, feedback: feedback, points: points),
            token: token
        )
    }

    func getOperatorNotificationSettings(gameId: UUID, token: String) async throws -> OperatorNotificationSettingsResponse {
        try await get("/api/games/\(gameId)/operator-notification-settings/me", token: token)
    }

    func updateOperatorNotificationSettings(
        gameId: UUID,
        request: UpdateOperatorNotificationSettingsRequest,
        token: String
    ) async throws -> OperatorNotificationSettingsResponse {
        try await put("/api/games/\(gameId)/operator-notification-settings/me", body: request, token: token)
    }

    func registerOperatorPushToken(_ pushToken: String, token: String) async throws {
        try await putVoid(
            "/api/users/me/push-token",
            body: PushTokenBody(pushToken: pushToken, platform: "ios"),
            token: token
        )
    }

    // MARK: - Operator Game CRUD

    func createGame(request: CreateGameRequest, token: String) async throws -> Game {
        try await post("/api/games", body: request, token: token)
    }

    func updateGame(gameId: UUID, request: UpdateGameRequest, token: String) async throws -> Game {
        try await put("/api/games/\(gameId)", body: request, token: token)
    }

    func updateGameStatus(gameId: UUID, request: UpdateGameStatusRequest, token: String) async throws -> Game {
        try await patch("/api/games/\(gameId)/status", body: request, token: token)
    }

    func deleteGame(gameId: UUID, token: String) async throws {
        try await deleteVoid("/api/games/\(gameId)", token: token)
    }

    // MARK: - Operator Base CRUD

    func createBase(gameId: UUID, request: CreateBaseRequest, token: String) async throws -> Base {
        try await post("/api/games/\(gameId)/bases", body: request, token: token)
    }

    func updateBase(gameId: UUID, baseId: UUID, request: UpdateBaseRequest, token: String) async throws -> Base {
        try await put("/api/games/\(gameId)/bases/\(baseId)", body: request, token: token)
    }

    func deleteBase(gameId: UUID, baseId: UUID, token: String) async throws {
        try await deleteVoid("/api/games/\(gameId)/bases/\(baseId)", token: token)
    }

    // MARK: - Operator Challenge CRUD

    func createChallenge(gameId: UUID, request: CreateChallengeRequest, token: String) async throws -> Challenge {
        try await post("/api/games/\(gameId)/challenges", body: request, token: token)
    }

    func updateChallenge(gameId: UUID, challengeId: UUID, request: UpdateChallengeRequest, token: String) async throws -> Challenge {
        try await put("/api/games/\(gameId)/challenges/\(challengeId)", body: request, token: token)
    }

    func deleteChallenge(gameId: UUID, challengeId: UUID, token: String) async throws {
        try await deleteVoid("/api/games/\(gameId)/challenges/\(challengeId)", token: token)
    }

    // MARK: - Operator Team CRUD

    func createTeam(gameId: UUID, request: CreateTeamRequest, token: String) async throws -> Team {
        try await post("/api/games/\(gameId)/teams", body: request, token: token)
    }

    func updateTeam(gameId: UUID, teamId: UUID, request: UpdateTeamRequest, token: String) async throws -> Team {
        try await put("/api/games/\(gameId)/teams/\(teamId)", body: request, token: token)
    }

    func deleteTeam(gameId: UUID, teamId: UUID, token: String) async throws {
        try await deleteVoid("/api/games/\(gameId)/teams/\(teamId)", token: token)
    }

    func getTeamPlayers(gameId: UUID, teamId: UUID, token: String) async throws -> [PlayerResponse] {
        try await get("/api/games/\(gameId)/teams/\(teamId)/players", token: token)
    }

    func removePlayer(gameId: UUID, teamId: UUID, playerId: UUID, token: String) async throws {
        try await deleteVoid("/api/games/\(gameId)/teams/\(teamId)/players/\(playerId)", token: token)
    }

    // MARK: - Notifications

    func getNotifications(gameId: UUID, token: String) async throws -> [OperatorNotificationResponse] {
        try await get("/api/games/\(gameId)/notifications", token: token)
    }

    func sendNotification(gameId: UUID, request: SendNotificationRequest, token: String) async throws -> OperatorNotificationResponse {
        try await post("/api/games/\(gameId)/notifications", body: request, token: token)
    }

    // MARK: - Operators & Invites

    func getGameOperators(gameId: UUID, token: String) async throws -> [OperatorUserResponse] {
        try await get("/api/games/\(gameId)/operators", token: token)
    }

    func getGameInvites(gameId: UUID, token: String) async throws -> [InviteResponse] {
        try await get("/api/games/\(gameId)/invites", token: token)
    }

    func createInvite(request: InviteRequest, token: String) async throws -> InviteResponse {
        try await post("/api/invites", body: request, token: token)
    }

    func deleteInvite(inviteId: UUID, token: String) async throws {
        try await deleteVoid("/api/invites/\(inviteId)", token: token)
    }

    func getMyInvites(token: String) async throws -> [InviteResponse] {
        try await get("/api/invites/my", token: token)
    }

    func acceptInvite(inviteId: UUID, token: String) async throws {
        try await postVoid("/api/invites/\(inviteId)/accept", body: EmptyBody(), token: token)
    }

    func removeOperator(gameId: UUID, userId: UUID, token: String) async throws {
        try await deleteVoid("/api/games/\(gameId)/operators/\(userId)", token: token)
    }

    // MARK: - Team Variables

    func getGameVariables(gameId: UUID, token: String) async throws -> TeamVariablesResponse {
        try await get("/api/games/\(gameId)/team-variables", token: token)
    }

    func saveGameVariables(gameId: UUID, request: TeamVariablesRequest, token: String) async throws -> TeamVariablesResponse {
        try await put("/api/games/\(gameId)/team-variables", body: request, token: token)
    }

    func getChallengeVariables(gameId: UUID, challengeId: UUID, token: String) async throws -> TeamVariablesResponse {
        try await get("/api/games/\(gameId)/challenges/\(challengeId)/team-variables", token: token)
    }

    func saveChallengeVariables(gameId: UUID, challengeId: UUID, request: TeamVariablesRequest, token: String) async throws -> TeamVariablesResponse {
        try await put("/api/games/\(gameId)/challenges/\(challengeId)/team-variables", body: request, token: token)
    }

    func getTeamVariablesCompleteness(gameId: UUID, token: String) async throws -> VariableCompletenessResponse {
        try await get("/api/games/\(gameId)/team-variables/completeness", token: token)
    }

    // MARK: - Monitoring

    func getLeaderboard(gameId: UUID, token: String) async throws -> [LeaderboardEntry] {
        try await get("/api/games/\(gameId)/monitoring/leaderboard", token: token)
    }

    func getActivity(gameId: UUID, token: String) async throws -> [ActivityEvent] {
        try await get("/api/games/\(gameId)/monitoring/activity", token: token)
    }

    // MARK: - Export/Import

    func exportGame(gameId: UUID, token: String) async throws -> Data {
        let request = try buildRequest(path: "/api/games/\(gameId)/export", method: "GET", token: token)
        return try await executeRaw(request, retry: true).0
    }

    func importGame(backup: GameBackup, name: String, token: String) async throws -> GameImportResult {
        var request = try buildRequest(path: "/api/games/import", method: "POST", token: token)
        request.httpBody = backup.importBody
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let game: Game = try await execute(request, gameImport: true)
        guard name != backup.name, name != game.name else { return GameImportResult(game: game, renameError: nil) }
        do {
            let rename = RenameImportedGameRequest(name: name, description: game.description, startDate: game.startDate, endDate: game.endDate)
            let renamed: Game = try await put("/api/games/\(game.id)", body: rename, token: token, gameImport: true)
            return GameImportResult(game: renamed, renameError: nil)
        } catch {
            return GameImportResult(game: game, renameError: Translations.string("import.renameFailed"))
        }
    }

    // MARK: - Tag Management (Wave F — operator-only)

    func listTags(gameId: UUID, token: String) async throws -> [GameTag] {
        try await get("/api/games/\(gameId)/tags", token: token)
    }

    func createTag(gameId: UUID, request: CreateTagRequest, token: String) async throws -> GameTag {
        try await post("/api/games/\(gameId)/tags", body: request, token: token)
    }

    func updateTag(gameId: UUID, tagId: UUID, request: UpdateTagRequest, token: String) async throws -> GameTag {
        try await patch("/api/games/\(gameId)/tags/\(tagId)", body: request, token: token)
    }

    func deleteTag(gameId: UUID, tagId: UUID, token: String) async throws {
        try await deleteVoid("/api/games/\(gameId)/tags/\(tagId)", token: token)
    }

    // MARK: - Workspaces & Organizations

    func getWorkspaces(token: String) async throws -> WorkspaceResponse {
        try await get("/api/workspaces", token: token)
    }

    func createOrganization(request: CreateOrgRequest, token: String) async throws -> OrgWorkspace {
        try await post("/api/orgs", body: request, token: token)
    }

    func getOrgMembers(orgId: UUID, token: String) async throws -> [OrgMemberResponse] {
        try await get("/api/orgs/\(orgId.uuidString.lowercased())/members", token: token)
    }

    func inviteOrgMember(orgId: UUID, request: InviteOrgMemberRequest, token: String) async throws -> OrgMemberResponse {
        try await post("/api/orgs/\(orgId.uuidString.lowercased())/members/invite", body: request, token: token)
    }

    func removeOrgMember(orgId: UUID, userId: UUID, token: String) async throws {
        try await deleteVoid("/api/orgs/\(orgId.uuidString.lowercased())/members/\(userId.uuidString.lowercased())", token: token)
    }

    func updateMemberPermissions(orgId: UUID, userId: UUID, request: UpdatePermissionsRequest, token: String) async throws -> OrgMemberResponse {
        try await patch("/api/orgs/\(orgId.uuidString.lowercased())/members/\(userId.uuidString.lowercased())/permissions", body: request, token: token)
    }

    // MARK: - Operator Stage CRUD

    func getStages(gameId: UUID, token: String) async throws -> [Stage] {
        try await get("/api/games/\(gameId.uuidString.lowercased())/stages", token: token)
    }

    func createStage(gameId: UUID, request: CreateStageRequest, token: String) async throws -> Stage {
        try await post("/api/games/\(gameId.uuidString.lowercased())/stages", body: request, token: token)
    }

    func updateStage(gameId: UUID, stageId: UUID, request: UpdateStageRequest, token: String) async throws -> Stage {
        try await put("/api/games/\(gameId.uuidString.lowercased())/stages/\(stageId.uuidString.lowercased())", body: request, token: token)
    }

    func deleteStage(gameId: UUID, stageId: UUID, token: String) async throws {
        try await deleteVoid("/api/games/\(gameId.uuidString.lowercased())/stages/\(stageId.uuidString.lowercased())", token: token)
    }

    func reorderStages(gameId: UUID, request: ReorderStagesRequest, token: String) async throws {
        try await patchVoid("/api/games/\(gameId.uuidString.lowercased())/stages/reorder", body: request, token: token)
    }

    // MARK: - HTTP Methods

    private func get<T: Decodable>(_ path: String, token: String? = nil) async throws -> T {
        let request = try buildRequest(path: path, method: "GET", token: token)
        return try await execute(request)
    }

    private func post<T: Decodable, B: Encodable>(_ path: String, body: B, token: String? = nil) async throws -> T {
        var request = try buildRequest(path: path, method: "POST", token: token)
        request.httpBody = try encoder.encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        return try await execute(request)
    }

    private func postVoid<B: Encodable>(_ path: String, body: B, token: String? = nil) async throws {
        var request = try buildRequest(path: path, method: "POST", token: token)
        request.httpBody = try encoder.encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        try await executeVoid(request)
    }

    private func put<T: Decodable, B: Encodable>(_ path: String, body: B, token: String? = nil, gameImport: Bool = false) async throws -> T {
        var request = try buildRequest(path: path, method: "PUT", token: token)
        request.httpBody = try encoder.encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        return try await execute(request, gameImport: gameImport)
    }

    private func putVoid<B: Encodable>(_ path: String, body: B, token: String? = nil) async throws {
        var request = try buildRequest(path: path, method: "PUT", token: token)
        request.httpBody = try encoder.encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        try await executeVoid(request)
    }

    private func patch<T: Decodable>(_ path: String, token: String? = nil) async throws -> T {
        let request = try buildRequest(path: path, method: "PATCH", token: token)
        return try await execute(request)
    }

    private func patch<T: Decodable, B: Encodable>(_ path: String, body: B, token: String? = nil) async throws -> T {
        var request = try buildRequest(path: path, method: "PATCH", token: token)
        request.httpBody = try encoder.encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        return try await execute(request)
    }

    private func patchVoid<B: Encodable>(_ path: String, body: B, token: String? = nil) async throws {
        var request = try buildRequest(path: path, method: "PATCH", token: token)
        request.httpBody = try encoder.encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        try await executeVoid(request)
    }

    private func deleteVoid(_ path: String, token: String? = nil) async throws {
        let request = try buildRequest(path: path, method: "DELETE", token: token)
        try await executeVoid(request)
    }

    // MARK: - Helpers

    private func buildRequest(path: String, method: String, token: String?) throws -> URLRequest {
        guard let url = URL(string: baseURL + path) else {
            throw APIError.invalidURL
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 30

        if let token = token {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        return request
    }

    private func execute<T: Decodable>(_ request: URLRequest, gameImport: Bool = false) async throws -> T {
        let (data, _) = try await executeRaw(request, retry: true, gameImport: gameImport)
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            if gameImport { throw GameBackupError.failed }
            let path = request.url?.path ?? "unknown"
            let preview = String(data: data.prefix(500), encoding: .utf8) ?? "binary"
            print("⚠️ DECODE FAILED for \(T.self) at \(path): \(error)\nResponse preview: \(preview)")
            throw APIError.decodingError(error)
        }
    }

    private func executeVoid(_ request: URLRequest) async throws {
        _ = try await executeRaw(request, retry: true)
    }

    // MARK: - Token Refresh

    func realtimeAccessToken(_ token: String) async throws -> String {
        let parts = token.split(separator: ".")
        if parts.count == 3 {
            var payload = String(parts[1]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
            payload += String(repeating: "=", count: (4 - payload.count % 4) % 4)
            if let data = Data(base64Encoded: payload),
               let claims = try? JSONDecoder().decode(AccessDeadline.self, from: data),
               claims.exp > Date().timeIntervalSince1970 + 30 {
                return token
            }
        }
        return try await getRefreshedAccessToken()
    }

    private struct AccessDeadline: Decodable { let exp: Double }
    private struct RefreshDenial: Decodable {
        let code: String?
        let message: String?

        var isTerminal: Bool {
            if let code { return code == "ACCOUNT_BLOCKED" }
            return ["Invalid refresh token", "Refresh token expired", "Session expired. Please log in again.",
                    "This account has been blocked"].contains(message ?? "")
        }
    }

    /// Refreshes the access token, queuing concurrent callers so only one refresh happens at a time.
    private func getRefreshedAccessToken() async throws -> String {
        // If a refresh is already in progress, wait for it
        if isRefreshing {
            return try await withCheckedThrowingContinuation { continuation in
                refreshWaiters.append(continuation)
            }
        }

        isRefreshing = true

        do {
            guard let refreshToken = storedRefreshToken else {
                throw APIError.authExpired
            }

            var request = try buildRequest(path: "/api/auth/refresh", method: "POST", token: nil)
            request.httpBody = try encoder.encode(RefreshTokenBody(refreshToken: refreshToken))
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")

            let (data, response) = try await session.data(for: request)

            guard let httpResponse = response as? HTTPURLResponse else { throw APIError.invalidResponse }
            switch httpResponse.statusCode {
            case 200...299:
                break
            case 401:
                throw APIError.authExpired
            default:
                if [400, 403].contains(httpResponse.statusCode),
                   let denial = try? decoder.decode(RefreshDenial.self, from: data), denial.isTerminal {
                    throw APIError.authExpired
                }
                throw APIError.httpError(statusCode: httpResponse.statusCode,
                                         message: HTTPURLResponse.localizedString(forStatusCode: httpResponse.statusCode))
            }

            let authResponse = try decoder.decode(OperatorAuthResponse.self, from: data)

            // Update stored refresh token for next cycle
            storedRefreshToken = authResponse.refreshToken

            // Notify AppState of new tokens
            await onTokensRefreshed?(authResponse.accessToken, authResponse.refreshToken, authResponse.user.id)

            // Resume all queued requests with the new access token
            let newToken = authResponse.accessToken
            for waiter in refreshWaiters {
                waiter.resume(returning: newToken)
            }
            refreshWaiters.removeAll()
            isRefreshing = false

            return newToken
        } catch APIError.authExpired {
            // Auth truly expired (refresh endpoint returned 401) — session is unrecoverable
            storedRefreshToken = nil
            await onAuthFailure?()

            for waiter in refreshWaiters {
                waiter.resume(throwing: APIError.authExpired)
            }
            refreshWaiters.removeAll()
            isRefreshing = false

            throw APIError.authExpired
        } catch {
            // Transient error (network timeout, connectivity issue) — don't nuke the session.
            // The refresh token is still valid; let the next request retry.
            for waiter in refreshWaiters {
                waiter.resume(throwing: error)
            }
            refreshWaiters.removeAll()
            isRefreshing = false

            throw error
        }
    }

    /// Execute a request without token-refresh retry (used for the retry after refresh to avoid infinite loops).
    private func executeWithoutRetry<T: Decodable>(_ request: URLRequest) async throws -> T {
        let (data, _) = try await executeRaw(request, retry: false)
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw APIError.decodingError(error)
        }
    }

    private func executeVoidWithoutRetry(_ request: URLRequest) async throws {
        _ = try await executeRaw(request, retry: false)
    }

    /// Core fetch primitive: sends the request, validates the HTTP response, and handles 401/403.
    /// - Parameter retry: When `true` and a refresh token is available, attempts one token refresh on 401/403.
    /// - Returns: The raw response body and the HTTP response.
    @discardableResult
    private func executeRaw(_ request: URLRequest, retry: Bool, gameImport: Bool = false) async throws -> (Data, HTTPURLResponse) {
        let data: Data
        let response: URLResponse

        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw APIError.networkError(error)
        }

        guard let httpResponse = response as? HTTPURLResponse else {
            throw APIError.invalidResponse
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            if gameImport, httpResponse.statusCode != 401 {
                switch httpResponse.statusCode {
                case 400, 422:
                    struct Refusal: Decodable { let message: String }
                    let refusal = try? decoder.decode(Refusal.self, from: data)
                    throw refusal?.message.hasPrefix("Unsupported export version:") == true ? GameBackupError.unsupported : .invalid
                case 403: throw GameBackupError.denied
                case 413: throw GameBackupError.tooLarge
                default: throw GameBackupError.failed
                }
            }
            let isAuthRequest = request.value(forHTTPHeaderField: "Authorization") != nil
            let isAuthFailureStatus = httpResponse.statusCode == 401 || httpResponse.statusCode == 403

            // If retry is enabled and we have a refresh token, attempt one token refresh.
            if retry, isAuthFailureStatus, isAuthRequest, storedRefreshToken != nil {
                let newAccessToken = try await getRefreshedAccessToken()
                var retryRequest = request
                retryRequest.setValue("Bearer \(newAccessToken)", forHTTPHeaderField: "Authorization")
                return try await executeRaw(retryRequest, retry: false, gameImport: gameImport)
            }

            // No refresh possible — treat auth failure as expired session.
            if isAuthFailureStatus, isAuthRequest {
                await onAuthFailure?()
                throw APIError.authExpired
            }

            let message = String(data: data, encoding: .utf8) ?? "Unknown error"
            throw APIError.httpError(statusCode: httpResponse.statusCode, message: message)
        }

        return (data, httpResponse)
    }
}

// MARK: - Helper Types

private struct EmptyBody: Encodable {}

private struct CheckInRequest: Encodable {
    let nfcToken: String?
}

private struct RefreshTokenBody: Encodable {
    let refreshToken: String
}

private struct LocationUpdateBody: Encodable {
    let lat: Double
    let lng: Double
}

private struct PushTokenBody: Encodable {
    let pushToken: String
    let platform: String?
}

private struct ReviewSubmissionBody: Encodable {
    let status: String
    let feedback: String?
    let points: Int?
}

