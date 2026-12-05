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
