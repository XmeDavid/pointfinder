import SwiftUI
import UniformTypeIdentifiers

struct CreateGameView: View {
    @Environment(AppState.self) private var appState
    @Environment(LocaleManager.self) private var locale
    @Environment(\.dismiss) private var dismiss

    @State private var name = ""
    @State private var description = ""
    @State private var importMode = false
    @State private var importData: GameBackup?
    @State private var selectedFile: URL?
    @State private var importResult: GameImportResult?
    @State private var showRenameError = false
    @State private var isCreating = false
    @State private var showFilePicker = false
    @State private var errorMessage: String?

    var onCreated: (Game) -> Void

    private var token: String? {
        if case .userOperator(let token, _, _) = appState.authType {
            return token
        }
        return nil
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(locale.t("operator.gameName"), text: $name)
                        .accessibilityIdentifier("game-name-input")
                    if !importMode {
                        TextField(locale.t("common.description"), text: $description, axis: .vertical)
                            .lineLimit(3...6)
                    }
                }

                Section(locale.t("operator.startFrom")) {
                    Picker("", selection: $importMode) {
                        Text(locale.t("operator.emptyGame")).tag(false)
                        Text(locale.t("operator.importFromFile")).tag(true)
                    }
                    .pickerStyle(.segmented)

                    if importMode {
                        Button(locale.t("operator.selectFile")) {
                            showFilePicker = true
                        }
                        if importData != nil {
                            Label(locale.t("operator.fileLoaded"), systemImage: "checkmark.circle.fill")
                                .foregroundStyle(.green)
                        }
                    }
                }

                if let errorMessage {
                    Section {
                        Text(errorMessage)
                            .foregroundStyle(.red)
                            .font(.caption)
                    }
                }

                if isCreating {
                    Section {
                        HStack {
                            Spacer()
                            ProgressView()
                            Spacer()
                        }
                    }
                }
            }
            .navigationTitle(locale.t("operator.createGame"))
            .alert(locale.t("common.saved"), isPresented: $showRenameError, presenting: importResult) { result in
                Button(locale.t("common.ok")) {
                    onCreated(result.game)
                    dismiss()
                }
            } message: { result in
                Text("\(result.game.name)\n\(locale.t("operator.gameName")): \(result.renameError ?? "")")
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(locale.t("common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(locale.t("common.create")) {
                        Task { await createGame() }
                    }
                    .disabled(name.isEmpty || isCreating || (importMode && importData == nil))
                    .accessibilityIdentifier("game-save-btn")
                }
            }
            .onChange(of: importMode) { _, newValue in
                if !newValue { selectedFile = nil; importData = nil }
            }
            .task(id: selectedFile) {
                guard let url = selectedFile else { return }
                do {
                    let backup = try await Self.readFile(url)
                    try Task.checkCancellation()
                    guard url == selectedFile else { return }
                    if name.isEmpty { name = backup.name }
                    importData = backup
                } catch {
                    guard !Task.isCancelled, url == selectedFile else { return }
                    errorMessage = error.localizedDescription
                }
                selectedFile = nil
            }
            .fileImporter(isPresented: $showFilePicker, allowedContentTypes: [.json]) { result in
                switch result {
                case .success(let url):
                    if name == importData?.name { name = "" }
                    errorMessage = nil
                    importData = nil
                    selectedFile = url
                case .failure(let error):
                    errorMessage = error.localizedDescription
                }
            }
        }
    }

    private nonisolated static func readFile(_ url: URL) async throws -> GameBackup {
        guard url.startAccessingSecurityScopedResource() else { throw GameBackupError.inaccessible }
        defer { url.stopAccessingSecurityScopedResource() }
        guard let stream = InputStream(url: url) else { throw GameBackupError.inaccessible }
        return try GameBackup(reading: stream)
    }

    private func createGame() async {
        guard let token else { return }
        isCreating = true
        errorMessage = nil

        do {
            let game: Game
            if importMode, let backup = importData {
                let result = try await appState.apiClient.importGame(backup: backup, name: name, token: token)
                if result.renameError != nil {
                    importResult = result
                    showRenameError = true
                    isCreating = false
                    return
                }
                game = result.game
            } else {
                game = try await appState.apiClient.createGame(
                    request: CreateGameRequest(name: name, description: description),
                    token: token
                )
            }
            onCreated(game)
            dismiss()
        } catch let refusal as GameBackupError {
            errorMessage = locale.t(refusal.rawValue)
        } catch APIError.authExpired {
            errorMessage = locale.t("apiError.authExpired")
        } catch {
            errorMessage = importMode ? locale.t("import.failed") : error.localizedDescription
        }

        isCreating = false
    }
}
