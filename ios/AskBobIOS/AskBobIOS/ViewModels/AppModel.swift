import Foundation
import SwiftUI

@MainActor
final class AppModel: ObservableObject {
    @Published var selectedMode: ChatMode = .ask
    @Published var messages: [ChatMessage] = []
    @Published var inputText = ""
    @Published var workspace = ""
    @Published var workspaceName = "…"
    @Published var serverURLText = AppModel.makeBaseURL().absoluteString
    @Published var serverURLError = ""
    @Published var statusMessage = "Checking Bob Shell…"
    @Published var statusState: StatusState = .idle
    @Published var isBusy = false
    @Published var isHelpPresented = false
    @Published var helpText = "Loading…"
    @Published var helpVersion = ""
    @Published var workspaceDraft = ""
    @Published var workspaceError = ""
    @Published var exportedFileURL: URL?

    private let service = ChatService()
    private var streamTask: Task<Void, Never>?
    private var elapsedTask: Task<Void, Never>?
    private var helpLoaded = false
    private var pendingBobIndex: Int?
    private var streamedText = ""

    enum StatusState {
        case idle
        case ok
        case busy
        case error
    }

    var canSend: Bool {
        !inputText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !isBusy
    }

    var canDownload: Bool {
        messages.contains(where: { $0.role == .bob })
    }

    var modeHint: String {
        switch selectedMode {
        case .ask:
            return "Mode: Ask — get answers, explanations, and insights"
        case .plan:
            let suffix = workspace.isEmpty ? "" : " · writes to \(workspaceName)"
            return "Mode: Plan — creates & edits files\(suffix)"
        }
    }

    func onAppear() {
        if workspace.isEmpty {
            Task { await checkBobShell() }
        }
    }

    func checkBobShell() async {
        setStatus(.idle, "Checking Bob Shell…")

        do {
            let response = try await service.ping(baseURL: currentBaseURL)
            workspace = response.workspace
            workspaceName = URL(fileURLWithPath: response.workspace).lastPathComponent.isEmpty ? response.workspace : URL(fileURLWithPath: response.workspace).lastPathComponent
            workspaceDraft = workspace

            if response.ok {
                let label = response.version.isEmpty ? "" : " · \((response.version as NSString).lastPathComponent)"
                setStatus(.ok, "Bob Shell detected\(label) — ready · workspace: \(workspace)")
            } else {
                setStatus(.error, "Bob Shell not found — install it or set BOB_CLI_PATH in your .env file")
                messages = [
                    ChatMessage(
                        role: .error,
                        content: "Bob Shell not detected. Make sure Bob Shell is installed and bob is in your PATH. Then set your BOBSHELL_API_KEY in the .env file.",
                        renderedContent: "Bob Shell not detected. Make sure Bob Shell is installed and `bob` is in your PATH. Then set your `BOBSHELL_API_KEY` in the `.env` file."
                    )
                ]
            }
        } catch {
            setStatus(.error, "Cannot reach server — is it running?")
        }
    }

    func sendCurrentMessage() {
        let trimmed = inputText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !isBusy else { return }

        inputText = ""
        messages.append(ChatMessage(role: .user, content: trimmed))
        let bobMessage = ChatMessage(role: .bob, content: "", renderedContent: nil, mode: selectedMode)
        messages.append(bobMessage)
        pendingBobIndex = messages.count - 1
        streamedText = ""

        isBusy = true
        setStatus(.busy, "Bob is thinking… (0s)")
        startElapsedTimer()

        let history = conversationTurns()

        streamTask = Task {
            do {
                try await service.streamChat(
                    baseURL: currentBaseURL,
                    message: trimmed,
                    mode: selectedMode,
                    history: history
                ) { [weak self] event in
                    Task { @MainActor in
                        self?.handle(event: event, userMessage: trimmed)
                    }
                }
            } catch {
                await MainActor.run {
                    if (error as NSError).code != NSURLErrorCancelled {
                        self.failStreaming(message: error.localizedDescription)
                    }
                    self.finishStreaming()
                }
            }
        }
    }

    func cancelRequest() {
        streamTask?.cancel()
        streamTask = nil
        elapsedTask?.cancel()
        elapsedTask = nil
        isBusy = false
        setStatus(.ok, "Request cancelled · Bob Shell ready")

        if let index = pendingBobIndex, messages.indices.contains(index), messages[index].content.isEmpty {
            messages.remove(at: index)
        }
        pendingBobIndex = nil
        streamedText = ""
    }

    func clearConversation() {
        cancelRequest()
        messages.removeAll()
        setStatus(.ok, "Conversation cleared · Bob Shell ready")
    }

    func applySuggestion(_ chip: SuggestionChip) {
        inputText = chip.prompt
    }

    func applyWorkspace() async {
        let dir = workspaceDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !dir.isEmpty else {
            workspaceError = "Path cannot be empty."
            return
        }

        workspaceError = ""
        do {
            let response = try await service.updateWorkspace(baseURL: currentBaseURL, workspace: dir)
            if response.ok == true, let updated = response.workspace {
                workspace = updated
                workspaceDraft = updated
                workspaceName = URL(fileURLWithPath: updated).lastPathComponent.isEmpty ? updated : URL(fileURLWithPath: updated).lastPathComponent
                setStatus(.ok, "Workspace changed · \(workspace)")
            } else {
                workspaceError = response.error ?? "Unable to update workspace"
            }
        } catch {
            workspaceError = error.localizedDescription
        }
    }

    func loadHelpIfNeeded() async {
        guard !helpLoaded else { return }
        do {
            let response = try await service.help(baseURL: currentBaseURL)
            helpText = response.help.isEmpty ? "(no output)" : response.help
            helpVersion = response.help.split(separator: "\n").first(where: { $0.localizedCaseInsensitiveContains("version") }).map(String.init) ?? ""
            helpLoaded = true
        } catch {
            helpText = "Error loading help: \(error.localizedDescription)"
        }
    }

    func exportConversation() {
        do {
            exportedFileURL = try service.exportConversation(messages: messages)
        } catch {
            setStatus(.error, "Export failed: \(error.localizedDescription)")
        }
    }

    private func conversationTurns() -> [ConversationTurn] {
        messages.dropLast().compactMap { msg in
            switch msg.role {
            case .user:
                return ConversationTurn(role: "user", content: msg.content)
            case .bob:
                return ConversationTurn(role: "bob", content: msg.content)
            case .error:
                return nil
            }
        }
    }

    private func handle(event: StreamEvent, userMessage: String) {
        guard let index = pendingBobIndex, messages.indices.contains(index) else { return }

        switch event.event {
        case "chunk":
            if let payload = try? JSONSerialization.jsonObject(with: event.payload) as? [String: Any],
               let text = payload["text"] as? String {
                streamedText += text
                messages[index] = ChatMessage(role: .bob, content: streamedText, renderedContent: nil, mode: selectedMode, date: messages[index].date)
            }
        case "done":
            elapsedTask?.cancel()
            if let payload = try? JSONSerialization.jsonObject(with: event.payload) as? [String: Any] {
                let text = (payload["text"] as? String) ?? streamedText
                let html = payload["html"] as? String
                messages[index] = ChatMessage(role: .bob, content: text, renderedContent: html, mode: selectedMode, date: messages[index].date)
                setStatus(.ok, "Bob responded · \(selectedMode.rawValue) mode")
            }
            finishStreaming()
        case "error":
            let payload = (try? JSONSerialization.jsonObject(with: event.payload) as? [String: Any]) ?? [:]
            failStreaming(message: (payload["message"] as? String) ?? "Unknown error")
            finishStreaming()
        default:
            break
        }
    }

    private func failStreaming(message: String) {
        if let index = pendingBobIndex, messages.indices.contains(index) {
            messages.remove(at: index)
        }
        messages.append(ChatMessage(role: .error, content: message, renderedContent: message))
        setStatus(.error, "Bob returned an error")
    }

    private func finishStreaming() {
        isBusy = false
        pendingBobIndex = nil
        streamedText = ""
        streamTask = nil
        elapsedTask?.cancel()
        elapsedTask = nil
    }

    private func startElapsedTimer() {
        elapsedTask?.cancel()
        elapsedTask = Task {
            var elapsed = 0
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                elapsed += 1
                await MainActor.run {
                    if self.isBusy {
                        self.setStatus(.busy, "Bob is thinking… (\(elapsed)s)")
                    }
                }
            }
        }
    }

    var currentBaseURL: URL {
        if let url = URL(string: serverURLText.trimmingCharacters(in: .whitespacesAndNewlines)),
           let scheme = url.scheme,
           (scheme == "http" || scheme == "https"),
           url.host != nil {
            return url
        }
        return AppModel.makeBaseURL()
    }

    func applyServerURL() async -> Bool {
        let trimmed = serverURLText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: trimmed),
              let scheme = url.scheme,
              (scheme == "http" || scheme == "https"),
              url.host != nil else {
            serverURLError = "Enter a valid http:// or https:// URL."
            return false
        }

        serverURLError = ""
        serverURLText = trimmed
        helpLoaded = false
        await checkBobShell()
        return statusState != .error
    }

    private func setStatus(_ state: StatusState, _ message: String) {
        statusState = state
        statusMessage = message
    }

    private static func makeBaseURL() -> URL {
        let value = ProcessInfo.processInfo.environment["ASKBOB_BASE_URL"]?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let value, !value.isEmpty, let url = URL(string: value) {
            return url
        }
        return URL(string: "http://localhost:3747")!
    }
}
