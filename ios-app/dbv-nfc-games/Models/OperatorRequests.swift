import Foundation

// MARK: - Game Requests
struct CreateGameRequest: Encodable {
    let name: String
    let description: String
    let startDate: String?
    let endDate: String?
    let uniformAssignment: Bool?
    let tileSource: String?

    init(name: String, description: String, startDate: String? = nil, endDate: String? = nil, uniformAssignment: Bool? = nil, tileSource: String? = nil) {
        self.name = name
        self.description = description
        self.startDate = startDate
        self.endDate = endDate
        self.uniformAssignment = uniformAssignment
        self.tileSource = tileSource
    }
}

struct UpdateGameRequest: Encodable {
    let name: String
    let description: String
    let startDate: String?
    let endDate: String?
    let uniformAssignment: Bool
    let broadcastEnabled: Bool
    let tileSource: String?
}

struct UpdateGameStatusRequest: Encodable {
    let status: String
    let resetProgress: Bool?

    init(status: String, resetProgress: Bool? = nil) {
        self.status = status
        self.resetProgress = resetProgress
    }
}

// MARK: - Base Requests
struct CreateBaseRequest: Encodable {
    let name: String
    let description: String
    let lat: Double
    let lng: Double
    let fixedChallengeId: UUID?
    let hidden: Bool
}

struct UpdateBaseRequest: Encodable {
    let name: String
    let description: String
    let lat: Double
    let lng: Double
    let fixedChallengeId: UUID?
    let hidden: Bool
}

// MARK: - Challenge Requests
struct CreateChallengeRequest: Encodable {
    let title: String
    let description: String
    let content: String
    let completionContent: String
    let answerType: String
    let autoValidate: Bool
    let correctAnswer: [String]
    let points: Int
    let locationBound: Bool
    let fixedBaseId: UUID?
    let unlocksBaseIds: [UUID]?
    let requirePresenceToSubmit: Bool
}

struct UpdateChallengeRequest: Encodable {
    let title: String
    let description: String
    let content: String
    let completionContent: String
    let answerType: String
    let autoValidate: Bool
    let correctAnswer: [String]
    let points: Int
    let locationBound: Bool
    let fixedBaseId: UUID?
    let unlocksBaseIds: [UUID]?
    let requirePresenceToSubmit: Bool
}

// MARK: - Team Requests
struct CreateTeamRequest: Encodable {
    let name: String
}

struct UpdateTeamRequest: Encodable {
    let name: String
    let color: String?
}

// MARK: - Assignment Requests

struct CreateAssignmentRequest: Encodable {
    let baseId: UUID
    let challengeId: UUID
    let teamId: UUID? // nil = all teams
}

// MARK: - Rescue Actions

/// Body for POST /games/:gameId/teams/:teamId/bases/:baseId/mark-completed
/// `reason` is capped at 500 chars on the backend.
/// `pointsOverride` defaults to the challenge's configured points when nil.
struct MarkCompletedRequest: Encodable {
    let challengeId: UUID
    let reason: String?
    let pointsOverride: Int?

    init(challengeId: UUID, reason: String? = nil, pointsOverride: Int? = nil) {
        self.challengeId = challengeId
        self.reason = reason
        self.pointsOverride = pointsOverride
    }
}

/// Body for POST/DELETE /games/:gameId/teams/:teamId/bases/:baseId/unlock-override
struct UnlockOverrideRequest: Encodable {
    let reason: String?

    init(reason: String? = nil) {
        self.reason = reason
    }
}

/// Response from the unlock-override endpoints.
/// Mirrors backend DTO `BaseUnlockOverrideResponse`.
struct BaseUnlockOverrideResponse: Codable, Identifiable {
    let id: UUID
    let gameId: UUID
    let teamId: UUID
    let baseId: UUID
    let createdByOperatorId: UUID?
    let createdByDisplayName: String?
    let reason: String?
    let createdAt: String
}

// MARK: - Team Variables
struct TeamVariable: Codable, Equatable {
    let key: String
    let teamValues: [String: String]
}

// MARK: - Tag Requests (Wave F tags+colors unification — operator-only)

struct CreateTagRequest: Encodable {
    let label: String
    /// Optional — if nil the backend assigns the next palette swatch.
    let color: String?

    init(label: String, color: String? = nil) {
        self.label = label
        self.color = color
    }
}

struct UpdateTagRequest: Encodable {
    let label: String?
    let color: String?

    init(label: String? = nil, color: String? = nil) {
        self.label = label
        self.color = color
    }
}

struct TeamVariablesRequest: Codable {
    let variables: [TeamVariable]
}

struct TeamVariablesResponse: Codable {
    let variables: [TeamVariable]
}

struct VariableCompletenessResponse: Codable {
    let complete: Bool
    let errors: [String]
}

// MARK: - Notifications
struct OperatorNotificationResponse: Codable, Identifiable {
    let id: UUID
    let gameId: UUID
    let message: String
    let targetTeamId: UUID?
    let sentAt: String
    let sentBy: UUID
}

struct SendNotificationRequest: Encodable {
    let message: String
    let targetTeamId: UUID?
}

// MARK: - Players
struct PlayerResponse: Codable, Identifiable {
    let id: UUID
    let teamId: UUID
    let deviceId: String
    let displayName: String
}

// MARK: - Operators & Invites
struct OperatorUserResponse: Codable, Identifiable {
    let id: UUID
    let email: String
    let name: String
    let role: String
}

struct InviteRequest: Encodable {
    let email: String
    let gameId: UUID?
}

struct InviteResponse: Codable, Identifiable {
    let id: UUID
    let gameId: UUID?
    let gameName: String?
    let email: String
    let status: String
    let invitedBy: UUID
    let inviterName: String?
    let createdAt: String?
}

// MARK: - Monitoring
struct LeaderboardEntry: Codable, Identifiable {
    let teamId: UUID
    let teamName: String
    let color: String
    let points: Int64
    let completedChallenges: Int

    var id: UUID { teamId }
}

struct ActivityEvent: Codable, Identifiable {
    let id: UUID
    let gameId: UUID
    let type: String
    let teamId: UUID?
    let baseId: UUID?
    let challengeId: UUID?
    let message: String
    let timestamp: String
}

// MARK: - Export/Import
enum GameBackupError: String, LocalizedError {
    case tooLarge = "game.fileTooLarge"
    case invalid = "import.invalidStructure"
    case unsupported = "import.unsupportedVersion"
    case denied = "import.denied"
    case failed = "import.failed"
    case inaccessible = "operator.fileAccessError"

    var errorDescription: String? { Translations.string(rawValue) }
}

struct GameBackup {
    private struct Header: Decodable {
        struct Metadata: Decodable { let name: String }
        let game: Metadata
    }

    let name: String
    let importBody: Data
    static let maxBytes = 5 * 1024 * 1024

    init(reading stream: InputStream) throws {
        stream.open()
        defer { stream.close() }
        var contents = Data()
        var buffer = [UInt8](repeating: 0, count: 32 * 1024)
        while true {
            try Task.checkCancellation()
            let count = stream.read(&buffer, maxLength: min(buffer.count, Self.maxBytes + 1 - contents.count))
            guard count >= 0 else { throw GameBackupError.inaccessible }
            guard count > 0 else { break }
            guard contents.count + count <= Self.maxBytes else { throw GameBackupError.tooLarge }
            contents.append(buffer, count: count)
        }
        try self.init(contents: contents)
    }

    init(contents: Data) throws {
        guard contents.count <= Self.maxBytes else { throw GameBackupError.tooLarge }
        guard contents.first(where: { ![9, 10, 13, 32].contains($0) }) == 0x7B,
              !contents.contains(0), String(data: contents, encoding: .utf8) != nil,
              let header = try? JSONDecoder().decode(Header.self, from: contents) else { throw GameBackupError.invalid }
        name = header.game.name
        importBody = Data("{\"gameData\":".utf8) + contents + Data("}".utf8)
    }

    private static var shareDirectory: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("game-exports", isDirectory: true)
    }

    static func writeForSharing(_ bytes: Data, name: String) throws -> URL {
        let folder = shareDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let separators = CharacterSet(charactersIn: "/\\:").union(.controlCharacters).union(.whitespacesAndNewlines)
        var stem = ""
        for character in name.trimmingCharacters(in: separators).precomposedStringWithCanonicalMapping {
            let part = character.unicodeScalars.contains(where: separators.contains) ? "_" : String(character)
            guard stem.utf8.count + part.utf8.count <= 120 else { break }
            stem += part
        }
        let file = folder.appendingPathComponent("\(stem.isEmpty ? "game" : stem)_export.json")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        do {
            try bytes.write(to: file, options: .atomic)
            return file
        } catch {
            finishSharing(file)
            throw error
        }
    }

    static func finishSharing(_ file: URL) {
        let folder = file.deletingLastPathComponent()
        guard UUID(uuidString: folder.lastPathComponent) != nil,
              folder.deletingLastPathComponent().standardizedFileURL.path == shareDirectory.standardizedFileURL.path else { return }
        try? FileManager.default.removeItem(at: folder)
    }
}

struct GameImportResult {
    let game: Game
    let renameError: String?
}

struct RenameImportedGameRequest: Encodable {
    let name: String
    let description: String
    let startDate: String?
    let endDate: String?
}
