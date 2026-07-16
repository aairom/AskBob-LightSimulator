import Foundation

final class ChatService {
    private let decoder = JSONDecoder()
    private let encoder = JSONEncoder()

    init() {
        decoder.dateDecodingStrategy = .iso8601
        encoder.outputFormatting = [.prettyPrinted]
    }

    func ping(baseURL: URL) async throws -> PingResponse {
        let (data, response) = try await URLSession.shared.data(from: baseURL.appendingPathComponent("api/ping"))
        try validate(response: response, data: data)
        return try decoder.decode(PingResponse.self, from: data)
    }

    func help(baseURL: URL) async throws -> HelpResponse {
        let (data, response) = try await URLSession.shared.data(from: baseURL.appendingPathComponent("api/help"))
        try validate(response: response, data: data)
        return try decoder.decode(HelpResponse.self, from: data)
    }

    func updateWorkspace(baseURL: URL, workspace: String) async throws -> WorkspaceResponse {
        var request = URLRequest(url: baseURL.appendingPathComponent("api/workspace"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["workspace": workspace])

        let (data, response) = try await URLSession.shared.data(for: request)

        guard let httpResponse = response as? HTTPURLResponse else {
            throw URLError(.badServerResponse)
        }

        if (200 ..< 300).contains(httpResponse.statusCode) {
            return try decoder.decode(WorkspaceResponse.self, from: data)
        }

        if let decoded = try? decoder.decode(WorkspaceResponse.self, from: data) {
            return decoded
        }

        throw serviceError(from: data, response: httpResponse)
    }

    func streamChat(
        baseURL: URL,
        message: String,
        mode: ChatMode,
        history: [ConversationTurn],
        onEvent: @escaping @Sendable (StreamEvent) -> Void
    ) async throws {
        var request = URLRequest(url: baseURL.appendingPathComponent("api/chat"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "message": message,
            "mode": mode.rawValue,
            "history": history.map { ["role": $0.role, "content": $0.content] }
        ])

        let (bytes, response) = try await URLSession.shared.bytes(for: request)
        try validate(response: response, data: Data())

        var currentEvent = "message"
        for try await rawLine in bytes.lines {
            let line = rawLine.trimmingCharacters(in: .newlines)
            if line.hasPrefix("event: ") {
                currentEvent = String(line.dropFirst(7)).trimmingCharacters(in: .whitespaces)
                continue
            }

            if line.hasPrefix("data: ") {
                let json = String(line.dropFirst(6))
                let data = Data(json.utf8)
                onEvent(StreamEvent(event: currentEvent, payload: data))
                currentEvent = "message"
            }
        }
    }

    func exportConversation(messages: [ChatMessage]) throws -> URL {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withDashSeparatorInDate, .withColonSeparatorInTime]

        let now = Date()
        let timestamp = formatter.string(from: now)
            .replacingOccurrences(of: ":", with: "-")
        let filename = "askbob-lightsimulator-\(timestamp.prefix(19)).md"

        var lines = ["# AskBob-LightSimulator Conversation", "_Exported: \(DateFormatter.localizedString(from: now, dateStyle: .medium, timeStyle: .medium))_", ""]

        for message in messages {
            switch message.role {
            case .user:
                lines.append("## You")
                lines.append(message.content)
            case .bob:
                lines.append("## Bob")
                lines.append(message.content)
            case .error:
                lines.append("## Error")
                lines.append(message.content)
            }
            lines.append("")
        }

        let url = FileManager.default.temporaryDirectory.appendingPathComponent(String(filename))
        try lines.joined(separator: "\n").write(to: url, atomically: true, encoding: .utf8)
        return url
    }

    private func validate(response: URLResponse, data: Data) throws {
        guard let httpResponse = response as? HTTPURLResponse else {
            throw URLError(.badServerResponse)
        }

        guard (200 ..< 300).contains(httpResponse.statusCode) else {
            throw serviceError(from: data, response: httpResponse)
        }
    }

    private func serviceError(from data: Data, response: HTTPURLResponse) -> NSError {
        let message: String
        if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let error = json["error"] as? String {
            message = error
        } else if let text = String(data: data, encoding: .utf8), !text.isEmpty {
            message = text
        } else {
            message = HTTPURLResponse.localizedString(forStatusCode: response.statusCode)
        }

        return NSError(
            domain: "AskBobIOS.ChatService",
            code: response.statusCode,
            userInfo: [NSLocalizedDescriptionKey: message]
        )
    }
}
