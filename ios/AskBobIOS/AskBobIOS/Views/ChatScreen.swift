import SwiftUI
import UIKit

struct ChatScreen: View {
    @EnvironmentObject private var model: AppModel
    @State private var isWorkspaceSheetPresented = false
    @State private var isServerSheetPresented = false
    @State private var isSharePresented = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                statusBar
                Divider()
                content
                Divider()
                composer
            }
            .navigationTitle("AskBob-LightSimulator")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItemGroup(placement: .topBarLeading) {
                    Label("Powered by IBM Bob", systemImage: "sparkles")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        isWorkspaceSheetPresented = true
                    } label: {
                        Label(model.workspaceName, systemImage: "folder")
                    }

                    Button {
                        isServerSheetPresented = true
                    } label: {
                        Image(systemName: "network")
                    }

                    Menu {
                        Button("Help", systemImage: "questionmark.circle") {
                            model.isHelpPresented = true
                            Task { await model.loadHelpIfNeeded() }
                        }
                        Button("Download", systemImage: "square.and.arrow.down", action: download)
                            .disabled(!model.canDownload)
                        Button("Clear", systemImage: "trash", role: .destructive, action: model.clearConversation)
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                }
            }
            .sheet(isPresented: $isWorkspaceSheetPresented) {
                WorkspaceSheet(isPresented: $isWorkspaceSheetPresented)
                    .environmentObject(model)
            }
            .sheet(isPresented: $isServerSheetPresented) {
                ServerSheet(isPresented: $isServerSheetPresented)
                    .environmentObject(model)
            }
            .sheet(isPresented: $model.isHelpPresented) {
                HelpSheet()
                    .environmentObject(model)
            }
            .sheet(isPresented: $isSharePresented, onDismiss: { model.exportedFileURL = nil }) {
                if let url = model.exportedFileURL {
                    ShareSheet(items: [url])
                }
            }
            .background(Color(.systemBackground))
        }
        .task {
            model.onAppear()
        }
    }

    private var statusBar: some View {
        HStack(spacing: 10) {
            Circle()
                .fill(statusColor)
                .frame(width: 10, height: 10)
            Text(model.statusMessage)
                .font(.footnote)
                .foregroundStyle(.secondary)
                .lineLimit(2)

            Spacer()

            if model.isBusy {
                Button("Cancel", role: .destructive, action: model.cancelRequest)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
            }

            Button {
                download()
            } label: {
                Image(systemName: "square.and.arrow.down")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .disabled(!model.canDownload)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(Color(.secondarySystemBackground))
    }

    private var content: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 16) {
                    if model.messages.isEmpty {
                        WelcomeCard { chip in
                            model.applySuggestion(chip)
                        }
                        .padding(.top, 32)
                    }

                    ForEach(model.messages) { message in
                        MessageRow(message: message)
                            .id(message.id)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 20)
            }
            .background(Color(.systemBackground))
            .onChange(of: model.messages.count) { _, _ in
                scrollToBottom(proxy: proxy)
            }
            .onChange(of: model.messages.last?.content) { _, _ in
                scrollToBottom(proxy: proxy)
            }
        }
    }

    private var composer: some View {
        VStack(alignment: .trailing, spacing: 8) {
            Picker("Mode", selection: $model.selectedMode) {
                ForEach(ChatMode.allCases) { mode in
                    Text(mode.title).tag(mode)
                }
            }
            .pickerStyle(.segmented)
            .accessibilityLabel("Select mode")

            GrowingTextView(text: $model.inputText, isEnabled: !model.isBusy)
                .frame(minHeight: 44, maxHeight: 140)
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .stroke(Color(.separator), lineWidth: 1)
                )

            HStack(alignment: .center) {
                Text(model.modeHint)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.leading)

                Spacer()

                Button(action: model.sendCurrentMessage) {
                    Text("Send")
                        .fontWeight(.semibold)
                        .frame(minWidth: 72)
                }
                .buttonStyle(.borderedProminent)
                .disabled(!model.canSend)
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 12)
        .padding(.bottom, 12)
        .background(.bar)
    }

    private var statusColor: Color {
        switch model.statusState {
        case .idle: .secondary
        case .ok: .green
        case .busy: .blue
        case .error: .red
        }
    }

    private func scrollToBottom(proxy: ScrollViewProxy) {
        guard let lastID = model.messages.last?.id else { return }
        withAnimation(.easeOut(duration: 0.2)) {
            proxy.scrollTo(lastID, anchor: .bottom)
        }
    }

    private func download() {
        model.exportConversation()
        isSharePresented = model.exportedFileURL != nil
    }
}

private struct WelcomeCard: View {
    let onChipTap: (SuggestionChip) -> Void

    var body: some View {
        VStack(spacing: 16) {
            Image("BobIcon")
                .resizable()
                .scaledToFit()
                .frame(width: 72, height: 72)
                .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))

            Text("How can I help you today?")
                .font(.title2)
                .fontWeight(.semibold)
                .multilineTextAlignment(.center)

            Text("Switch between Ask mode to get answers and explanations, or Plan mode to think through ideas and create files in your selected workspace.")
                .font(.body)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)

            VStack(spacing: 10) {
                ForEach(SuggestionChip.all) { chip in
                    Button {
                        onChipTap(chip)
                    } label: {
                        Text(chip.title)
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                }
            }
        }
        .frame(maxWidth: .infinity)
        .padding(24)
        .background(Color(.secondarySystemBackground))
        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
    }
}

private struct MessageRow: View {
    let message: ChatMessage

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if message.role == .user { Spacer(minLength: 40) }

            if message.role != .user {
                avatar
            }

            VStack(alignment: .leading, spacing: 8) {
                if let mode = message.mode, message.role == .bob {
                    Text(mode.rawValue.uppercased())
                        .font(.caption2)
                        .fontWeight(.bold)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(mode == .ask ? Color.blue.opacity(0.12) : Color.purple.opacity(0.12))
                        .foregroundStyle(mode == .ask ? Color.blue : Color.purple)
                        .clipShape(Capsule())
                }

                Group {
                    if message.role == .bob, let rendered = message.renderedContent, !rendered.isEmpty {
                        HTMLTextView(html: rendered)
                    } else {
                        Text(message.content.isEmpty ? "…" : message.content)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
            .padding(14)
            .background(bubbleColor)
            .foregroundStyle(foregroundColor)
            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
            .frame(maxWidth: .infinity, alignment: message.role == .user ? .trailing : .leading)

            if message.role == .user {
                avatar
            } else {
                Spacer(minLength: 40)
            }
        }
    }

    private var avatar: some View {
        Group {
            if message.role == .bob {
                Image("BobIcon")
                    .resizable()
                    .scaledToFill()
            } else {
                Text("You")
                    .font(.caption)
                    .fontWeight(.bold)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color.accentColor)
            }
        }
        .frame(width: 34, height: 34)
        .background(message.role == .bob ? Color(.secondarySystemBackground) : Color.accentColor)
        .clipShape(Circle())
    }

    private var bubbleColor: Color {
        switch message.role {
        case .user: Color.accentColor
        case .bob: Color(.secondarySystemBackground)
        case .error: Color.red.opacity(0.12)
        }
    }

    private var foregroundColor: Color {
        switch message.role {
        case .user: .white
        case .bob: .primary
        case .error: .red
        }
    }
}

private struct WorkspaceSheet: View {
    @EnvironmentObject private var model: AppModel
    @Binding var isPresented: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section("Workspace") {
                    TextField("/path/to/your/project", text: $model.workspaceDraft)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .font(.system(.body, design: .monospaced))
                    if !model.workspaceError.isEmpty {
                        Text(model.workspaceError)
                            .foregroundStyle(.red)
                            .font(.footnote)
                    }
                }
            }
            .navigationTitle("Change Workspace")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { isPresented = false }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Apply") {
                        Task {
                            await model.applyWorkspace()
                            if model.workspaceError.isEmpty {
                                isPresented = false
                            }
                        }
                    }
                }
            }
        }
    }
}

private struct ServerSheet: View {
    @EnvironmentObject private var model: AppModel
    @Binding var isPresented: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section("Backend URL") {
                    TextField("http://localhost:3747", text: $model.serverURLText)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .textContentType(.URL)
                        .font(.system(.body, design: .monospaced))

                    if !model.serverURLError.isEmpty {
                        Text(model.serverURLError)
                            .foregroundStyle(.red)
                            .font(.footnote)
                    }
                }

                Section {
                    Text("Use http://localhost:3747 for the simulator when the AskBob-LightSimulator server is running on your Mac. If needed, enter your Mac's LAN IP such as http://192.168.1.25:3747.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Server")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { isPresented = false }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Apply") {
                        Task {
                            let success = await model.applyServerURL()
                            if success {
                                isPresented = false
                            }
                        }
                    }
                }
            }
        }
    }
}

private struct HelpSheet: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if !model.helpVersion.isEmpty {
                        Text(model.helpVersion)
                            .font(.headline)
                    }
                    Text(model.helpText)
                        .font(.system(.footnote, design: .monospaced))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .textSelection(.enabled)
                }
                .padding(20)
            }
            .navigationTitle("Bob CLI Help")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .task {
            await model.loadHelpIfNeeded()
        }
    }
}

private struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

private struct HTMLTextView: UIViewRepresentable {
    let html: String

    func makeUIView(context: Context) -> UITextView {
        let textView = UITextView()
        textView.isEditable = false
        textView.isScrollEnabled = false
        textView.backgroundColor = .clear
        textView.textContainerInset = .zero
        textView.textContainer.lineFragmentPadding = 0
        textView.adjustsFontForContentSizeCategory = true
        textView.dataDetectorTypes = [.link]
        return textView
    }

    func updateUIView(_ uiView: UITextView, context: Context) {
        let wrappedHTML = """
        <html><head><style>
        body { font-family: -apple-system; font-size: 15px; color: #1f2328; }
        pre { background-color: #1e1e2e; color: #cdd6f4; padding: 12px; border-radius: 8px; overflow-x: auto; }
        code { font-family: Menlo; font-size: 13px; }
        a { color: #0f62fe; }
        table { border-collapse: collapse; width: 100%; }
        th, td { border: 1px solid #e5e7eb; padding: 6px; }
        blockquote { border-left: 3px solid #e5e7eb; padding-left: 12px; color: #57606a; }
        </style></head><body>
        \(html)
        </body></html>
        """

        guard let data = wrappedHTML.data(using: .utf8) else {
            uiView.text = html
            return
        }

        let options: [NSAttributedString.DocumentReadingOptionKey: Any] = [
            .documentType: NSAttributedString.DocumentType.html,
            .characterEncoding: String.Encoding.utf8.rawValue
        ]

        uiView.attributedText = (try? NSAttributedString(data: data, options: options, documentAttributes: nil)) ?? NSAttributedString(string: html)
    }
}

private struct GrowingTextView: UIViewRepresentable {
    @Binding var text: String
    let isEnabled: Bool

    func makeCoordinator() -> Coordinator { Coordinator(text: $text) }

    func makeUIView(context: Context) -> UITextView {
        let textView = UITextView()
        textView.delegate = context.coordinator
        textView.font = .preferredFont(forTextStyle: .body)
        textView.adjustsFontForContentSizeCategory = true
        textView.backgroundColor = .clear
        textView.textContainerInset = UIEdgeInsets(top: 10, left: 8, bottom: 10, right: 8)
        textView.returnKeyType = .send
        textView.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return textView
    }

    func updateUIView(_ uiView: UITextView, context: Context) {
        if uiView.text != text {
            uiView.text = text
        }
        uiView.isEditable = isEnabled
        uiView.textColor = isEnabled ? .label : .secondaryLabel
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        @Binding var text: String

        init(text: Binding<String>) {
            _text = text
        }

        func textViewDidChange(_ textView: UITextView) {
            text = textView.text
        }
    }
}
