import Foundation
import XCTest
@testable import dbv_nfc_games

final class GameBackupTests: XCTestCase {
    private let legacy = """
        { "exportVersion":"1.0", "exportedAt":"2026-12-02T00:00:00Z",
          "game":{"name":"Floresta 🌲","description":"","uniformAssignment":false},
          "bases":[], "assignments":[], "teams":[], "challenges":[] }
        """ + "\r\n"

    private var quiz: String {
        legacy.replacingOccurrences(of: "1.0", with: "1.1").replacingOccurrences(of: "\"bases\":[]", with: #"""
            "bases":[{"tempId":"b1","name":"Start","description":"","lat":1,"lng":2,"hidden":false,"fixedChallengeTempId":"c1"}]
            """#).replacingOccurrences(of: "\"challenges\":[]", with: #"""
            "quizHostChallengeTempIds":["c1"],"futureNumber":123456789012345678901234567890,
            "challenges":[{"tempId":"c1","title":"Quiz","description":"","content":"","completionContent":"",
              "answerType":"text","autoValidate":false,"correctAnswer":[],"points":1,"locationBound":false,
              "unlocksBaseTempIds":null,"quiz":{"hostBaseTempId":"b1","minPassMarks":1,
              "questions":[{"id":"621a1287-e7d6-4783-9038-e68d4d0e0bea","promptHtml":"Grün?","kind":"single_choice","weight":1,
              "options":[{"id":"a","text":"Ja","correct":true},{"id":"b","text":"Nein","correct":false}],"futureField":{"escaped":"\u0061"}}]}}]
            """#)
    }

    func testQuizExportSharesEveryServerByte() async throws { try await roundTrip(quiz, checkExport: true) }

    func testOrdinaryBackupRoundTripsUnchanged() async throws { try await roundTrip(legacy, checkExport: true) }

    func testImportSendsOriginalPickedFile() async throws { try await roundTrip(quiz, checkExport: false) }

    func testRenameIsSeparateFromLegacyImport() async throws { try await roundTrip(legacy, checkExport: true, renameStatus: 200) }

    func testFailedRenameStillReturnsImportedGame() async throws { try await roundTrip(quiz, checkExport: false, renameStatus: 400) }

    func testImportRejectsTrailingValuesAndNonUTF8() throws {
        let utf16 = try XCTUnwrap(legacy.data(using: .utf16LittleEndian))
        for invalid in [Data((legacy + ",\"orgId\":null").utf8), Data("[]".utf8), Data(legacy.utf8) + Data([0xff]), utf16] {
            XCTAssertThrowsError(try GameBackup(contents: invalid))
        }
    }

    func testOversizedFileIsRefusedBeforeImport() throws {
        let document = Data(legacy.utf8)
        let limit = 5 * 1024 * 1024
        let atLimit = document + Data(repeating: 32, count: limit - document.count)
        XCTAssertEqual(try GameBackup(reading: InputStream(data: atLimit)).importBody, Data("{\"gameData\":".utf8) + atLimit + Data("}".utf8))
        let over = atLimit + Data([32])
        XCTAssertThrowsError(try GameBackup(contents: over)) { XCTAssertEqual($0 as? GameBackupError, .tooLarge) }
        XCTAssertThrowsError(try GameBackup(reading: InputStream(data: over))) { XCTAssertEqual($0 as? GameBackupError, .tooLarge) }
    }

    func testServerValidLongNamesShareAsJSON() throws {
        for name in [String(repeating: "a", count: 255), String(repeating: "界", count: 180), " / "] {
            let file = try GameBackup.writeForSharing(Data(quiz.utf8), name: name)
            XCTAssertEqual(file.pathExtension, "json")
            if name == " / " { XCTAssertEqual(file.lastPathComponent, "game_export.json") }
            XCTAssertEqual(try Data(contentsOf: file), Data(quiz.utf8))
            GameBackup.finishSharing(file)
            GameBackup.finishSharing(file)
            XCTAssertFalse(FileManager.default.fileExists(atPath: file.deletingLastPathComponent().path))
        }
    }

    func testImportMapsServerRefusalsInAllOperatorLanguages() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [MockURLProtocol.self]
        let client = APIClient(baseURL: "https://example.test", session: URLSession(configuration: config))
        await client.configureOperatorAuth(refreshToken: "valid-refresh") { _, _, _ in XCTFail("Unexpected refresh") }
        await client.setAuthFailureHandler { XCTFail("An import refusal is not an expired session") }
        let preference = "com.prayer.pointfinder.preferredLanguage"
        let old = UserDefaults.standard.string(forKey: preference)
        defer { UserDefaults.standard.set(old, forKey: preference); MockURLProtocol.requestHandler = nil }
        for lang in ["en", "pt", "de"] {
            UserDefaults.standard.set(lang, forKey: preference)
            for (status, reason, document, expected) in [
                (400, "Unsupported export version: 9.0", legacy.replacingOccurrences(of: "1.0", with: "9.0"), GameBackupError.unsupported),
                (400, "Bases data is required", #"{"exportVersion":"1.0","game":{"name":"Preview"}}"#, .invalid),
                (403, "Quiz authoring is disabled", quiz, .denied),
                (413, "Content too large", legacy, .tooLarge)
            ] {
                MockURLProtocol.requestHandler = { request in
                    XCTAssertEqual(request.url?.path, "/api/games/import")
                    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer valid-access")
                    return (try XCTUnwrap(HTTPURLResponse(url: XCTUnwrap(request.url), statusCode: status, httpVersion: nil, headerFields: nil)),
                            Data(#"{"message":"\#(reason)","status":\#(status)}"#.utf8))
                }
                do {
                    let backup = try GameBackup(contents: Data(document.utf8))
                    _ = try await client.importGame(backup: backup, name: backup.name, token: "valid-access")
                    XCTFail("Expected server refusal")
                } catch {
                    XCTAssertEqual(error as? GameBackupError, expected)
                    XCTAssertEqual(error.localizedDescription, Translations.all[lang]?[expected.rawValue])
                }
            }
        }
        MockURLProtocol.requestHandler = { request in
            XCTAssertEqual(request.url?.path, "/api/games/import")
            XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer valid-access")
            return (try XCTUnwrap(HTTPURLResponse(url: XCTUnwrap(request.url), statusCode: 201, httpVersion: nil, headerFields: nil)),
                    Data(#"{"id":"\#(UUID())","name":"Floresta 🌲","description":"","status":"setup"}"#.utf8))
        }
        let enabled = try GameBackup(contents: Data(quiz.utf8))
        let restored = try await client.importGame(backup: enabled, name: enabled.name, token: "valid-access")
        XCTAssertEqual(restored.game.name, enabled.name)
    }

    func testImport401RefreshesAndOnlyExpiresAnUnrecoverableSession() async throws {
        for refreshWorks in [true, false] {
            let config = URLSessionConfiguration.ephemeral
            config.protocolClasses = [MockURLProtocol.self]
            let client = APIClient(baseURL: "https://example.test", session: URLSession(configuration: config))
            let expired = expectation(description: "Expired session")
            expired.isInverted = refreshWorks
            await client.configureOperatorAuth(refreshToken: "refresh") { _, _, _ in XCTAssertTrue(refreshWorks) }
            await client.setAuthFailureHandler { expired.fulfill() }
            MockURLProtocol.requestHandler = { request in
                var status = 401
                var body = "{}"
                if request.url?.path == "/api/auth/refresh", refreshWorks {
                    status = 200
                    body = #"{"accessToken":"fresh","refreshToken":"next","user":{"id":"\#(UUID())","name":"Op","email":"op@example.test","role":"operator"}}"#
                } else if request.value(forHTTPHeaderField: "Authorization") == "Bearer fresh" {
                    status = 403
                }
                return (try XCTUnwrap(HTTPURLResponse(url: XCTUnwrap(request.url), statusCode: status, httpVersion: nil, headerFields: nil)), Data(body.utf8))
            }
            defer { MockURLProtocol.requestHandler = nil }
            do {
                let backup = try GameBackup(contents: Data(quiz.utf8))
                _ = try await client.importGame(backup: backup, name: backup.name, token: "expired")
                XCTFail("Expected refusal")
            } catch {
                if refreshWorks { XCTAssertEqual(error as? GameBackupError, .denied) }
                else { XCTAssertEqual(error.localizedDescription, APIError.authExpired.localizedDescription) }
            }
            await fulfillment(of: [expired], timeout: 0.1)
        }
    }

    private func roundTrip(_ json: String, checkExport: Bool, renameStatus: Int? = nil) async throws {
        let gameId = UUID()
        let bytes = Data(json.utf8)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [MockURLProtocol.self]
        let client = APIClient(baseURL: "https://example.test", session: URLSession(configuration: config))
        MockURLProtocol.requestHandler = { request in
            let url = try XCTUnwrap(request.url)
            XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer operator")
            let isRename = request.httpMethod == "PUT"
            let response = try XCTUnwrap(HTTPURLResponse(url: url, statusCode: isRename ? (renameStatus ?? 500) : 200, httpVersion: nil, headerFields: nil))
            if request.httpMethod == "GET" {
                XCTAssertEqual(url.path, "/api/games/\(gameId)/export")
                return (response, bytes)
            }
            let body: Data?
            if let stream = request.httpBodyStream {
                stream.open()
                defer { stream.close() }
                var data = Data()
                var buffer = [UInt8](repeating: 0, count: 1024)
                while stream.hasBytesAvailable {
                    let count = stream.read(&buffer, maxLength: buffer.count)
                    guard count > 0 else { break }
                    data.append(buffer, count: count)
                }
                body = data
            } else {
                body = request.httpBody
            }
            if isRename {
                XCTAssertNotNil(renameStatus)
                XCTAssertEqual(url.path, "/api/games/\(gameId)")
                let fields = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(body)) as? [String: Any])
                XCTAssertEqual(Set(fields.keys), ["name", "description"])
                XCTAssertEqual(fields["name"] as? String, "Renamed")
                XCTAssertEqual(fields["description"] as? String, "Keep this")
            } else {
                XCTAssertEqual(request.httpMethod, "POST")
                XCTAssertEqual(url.path, "/api/games/import")
                XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
                XCTAssertEqual(body, Data(("{\"gameData\":" + json + "}").utf8))
            }
            return (response, Data(#"{"id":"\#(gameId)","name":"\#(isRename ? "Renamed" : "Floresta 🌲")","description":"Keep this","status":"setup"}"#.utf8))
        }
        defer { MockURLProtocol.requestHandler = nil }
        let file: URL
        if checkExport {
            let export = try await client.exportGame(gameId: gameId, token: "operator")
            file = try GameBackup.writeForSharing(export, name: "Floresta 🌲")
            XCTAssertEqual(try Data(contentsOf: file), bytes)
        } else {
            file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            try bytes.write(to: file)
        }
        defer { try? FileManager.default.removeItem(at: checkExport ? file.deletingLastPathComponent() : file) }
        let backup = try GameBackup(contents: Data(contentsOf: file))
        let imported = try await client.importGame(backup: backup, name: renameStatus == nil ? backup.name : "Renamed", token: "operator")
        XCTAssertEqual(imported.game.id, gameId)
        XCTAssertEqual(imported.game.name, renameStatus == 200 ? "Renamed" : "Floresta 🌲")
        XCTAssertEqual(imported.renameError != nil, renameStatus == 400)
    }
}
