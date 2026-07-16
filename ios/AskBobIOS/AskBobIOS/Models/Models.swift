import Foundation

enum ChatMode: String, CaseIterable, Identifiable, Codable {
    case ask
    case plan

    var id: String { rawValue }

    var title: String {
        switch self {
        case .ask: "Ask"
        case .plan: "Plan"
        }
    }

    var bobChatMode: String {
        switch self {
        case .ask: "ask"
        case .plan: "code"
        }
    }

    var subtitle: String {
        switch self {
        case .ask:
            "Get answers, explanations, and insights"
        case .plan:
            "Creates and edits files in the selected workspace"
        }
    }
}

enum MessageRole: String, Codable {
    case user
    case bob
    case error
}

struct ChatMessage: Identifiable, Codable, Equatable {
    let id: UUID
    let role: MessageRole
    let content: String
    let renderedContent: String?
    let mode: ChatMode?
    let date: Date

    init(id: UUID = UUID(), role: MessageRole, content: String, renderedContent: String? = nil, mode: ChatMode? = nil, date: Date = Date()) {
        self.id = id
        self.role = role
        self.content = content
        self.renderedContent = renderedContent
        self.mode = mode
        self.date = date
    }
}

struct ConversationTurn: Codable {
    let role: String
    let content: String
}

struct PingResponse: Decodable {
    let ok: Bool
    let version: String
    let workspace: String
}

struct HelpResponse: Decodable {
    let help: String
}

struct WorkspaceResponse: Decodable {
    let ok: Bool?
    let workspace: String?
    let error: String?
}

struct SuggestionChip: Identifiable {
    let id = UUID()
    let title: String
    let prompt: String

    static let all: [SuggestionChip] = [
        .init(title: "Explain this project", prompt: "Explain what this project does"),
        .init(title: "Best practices", prompt: "What are the best practices I should follow here?"),
        .init(title: "Plan a feature", prompt: "Help me plan a new feature for this project"),
        .init(title: "Tech stack", prompt: "What technologies are being used in this project?")
    ]
}

struct StreamEvent {
    let event: String
    let payload: Data
}
