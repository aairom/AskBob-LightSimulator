# AskBob-LightSimulator

> A user-friendly browser-based chat interface for **IBM Bob** AI — no developer skills required.
> Uses Bob Shell's **Ask** and **Plan (code)** modes as the AI engine, served by a local Node.js web server, with a companion native iOS client.

---

## ✨ Features

- **Ask mode** — get answers, explanations, and insights about any topic
- **Plan mode** — Bob acts as a coding agent and actually creates / edits files in your workspace
- **Streaming responses** — output appears word-by-word as Bob generates it
- **Conversation memory** — context is preserved across messages in the same session
- **Markdown rendering** — responses with code, tables, and formatting display beautifully
- **Live timer** — shows elapsed seconds while Bob is thinking so the UI never looks frozen
- **Cancel button** — abort an in-flight request at any time
- **Download button** — save the full conversation as a timestamped Markdown file
- **Workspace picker** — change the Plan-mode workspace at runtime via the 📂 button, no restart needed
- **Native iOS client** — SwiftUI-based mobile app in [`ios/AskBobIOS`](ios/AskBobIOS) with Ask/Plan chat, help, export, workspace switching, and configurable backend URL
- **Works from Bob IDE** — runs as a plain web server, immune to `ELECTRON_RUN_AS_NODE` conflicts

---

## 🏗️ Architecture

```mermaid
graph TB
    subgraph Browser["🌐 Browser (any)"]
        UI["renderer/index.html\nrenderer/style.css\nrenderer/app.js\n(fetch + SSE)"]
    end

    subgraph Server["🖥️ Node.js Web Server — server.js"]
        HTTP["HTTP Server\n:3747"]
        Static["Static file handler\n/renderer · /assets · /hljs"]
        API["POST /api/chat → SSE\nGET  /api/ping"]
        Spawn["child_process.spawn\n/bin/zsh -c 'unset ELECTRON_RUN_AS_NODE; bob …'"]
        Marked["marked + highlight.js\n(Markdown → HTML)"]
    end

    subgraph BobShell["⚙️ Bob Shell CLI"]
        CLI["bob --chat-mode=ask|code\n-p 'prompt'\n--hide-intermediary-output\n--auth-method api-key"]
    end

    subgraph BobCloud["☁️ IBM Bob AI Engine"]
        AskMode["Ask Mode — Q&A, explanations"]
        CodeMode["Code Mode — writes files, edits code"]
    end

    UI     -- "fetch POST /api/chat"  --> HTTP
    UI     -- "fetch GET  /api/ping"  --> HTTP
    HTTP   --> API
    HTTP   --> Static
    API    --> Spawn
    Spawn  -- "stdout chunks (SSE)"   --> API
    API    -- "text/event-stream"     --> UI
    Spawn  --> CLI
    API    --> Marked
    CLI    -- "API calls"             --> BobCloud
    BobCloud --> AskMode
    BobCloud --> CodeMode
```

---

## 🔄 Workflow

```mermaid
sequenceDiagram
    actor User
    participant UI     as Browser UI
    participant Server as server.js
    participant Bob    as Bob Shell CLI

    User   ->> UI     : Type message and select mode
    UI     ->> Server : POST /api/chat
    Server ->> Bob    : spawn zsh, unset ELECTRON_RUN_AS_NODE, run bob

    loop stdout chunks
        Bob    -->> Server : stdout data
        Server -->> UI     : SSE chunk event
        UI     -->> User   : Live text in bubble
    end

    Bob    -->> Server : process exit 0
    Server ->> Server  : marked.parse to HTML
    Server -->> UI     : SSE done event with text and html
    UI     -->> User   : Rendered Markdown response
```

---

## 📁 Project Structure

```
AskBob-LightSimulator/
├── server.js             ← Node.js HTTP server (Bob Shell invocation, SSE streaming, static serving)
├── main.js               ← Legacy Electron entry point (kept for reference)
├── preload.js            ← Electron preload script (kept for reference)
├── probe.js              ← Diagnostic / connectivity probe script
├── package.json          ← Runtime dependencies
├── package-lock.json     ← Locked dependency tree
├── .env.example          ← Environment variable template
├── .gitignore
├── README.md             ← This file
├── assets/
│   ├── icon.png          ← Bob logo (used in UI header, welcome screen, chat avatars)
│   ├── icon.icns         ← macOS icon (kept for reference)
│   └── icon.ico          ← Windows icon (kept for reference)
├── renderer/
│   ├── index.html        ← Chat UI (mode toggle, suggestion chips, status bar)
│   ├── style.css         ← Styling (streaming pre, typing dots, mode badges, Markdown)
│   └── app.js            ← UI logic (fetch/SSE, history, cancel, download)
├── scripts/
│   ├── start.sh          ← Auto-install + launch server in background; prints URL
│   ├── stop.sh           ← Graceful shutdown via PID file
│   └── github-push.sh    ← Helper script to commit and push to GitHub
├── Docs/
│   ├── Architecture.md   ← Mermaid architecture diagrams
│   ├── Quickstart.md     ← Setup & usage guide
│   └── iPhoneDeployment.md ← Physical iPhone sideloading and deployment guide
├── ios/
│   └── AskBobIOS/        ← Native iOS app (Xcode project + SwiftUI source)
│       ├── AskBobIOS.xcodeproj/
│       └── AskBobIOS/
│           ├── AskBobIOSApp.swift   ← App entry point
│           ├── Models/
│           │   └── Models.swift     ← Data models (ChatMessage, ChatMode, etc.)
│           ├── Services/
│           │   └── ChatService.swift ← SSE streaming + backend API calls
│           ├── ViewModels/
│           │   └── AppModel.swift   ← ObservableObject app state
│           ├── Views/
│           │   └── ChatScreen.swift ← Main chat UI (bubble list, input bar, sheets)
│           └── Assets.xcassets/     ← App icons and image assets
├── input/                ← Input documents (processed recursively)
└── output/               ← Generated output documents (timestamped)
```

---

## 🚀 Quick Start

See **[Docs/Quickstart.md](Docs/Quickstart.md)** for full setup instructions.
For physical iPhone deployment, see **[Docs/iPhoneDeployment.md](Docs/iPhoneDeployment.md)**.

```bash
# 1. Configure environment
cp .env.example .env
# Edit .env — set BOBSHELL_API_KEY and optionally BOB_WORKSPACE_DIR

# 2. Accept Bob Shell licence (first time only — skip if already done)
bob --accept-license -p "Hello"
# No output is expected — it silently records consent.
# Or run `bob` interactively to accept via the terminal UI.

# 3. Launch  ← npm install runs automatically on first run
./scripts/start.sh

# 4. Open the printed URL in your browser
#    http://127.0.0.1:3747

# Optional: run the iOS version in Simulator from the console
xcrun simctl boot "iPhone 17"
open -a Simulator
xcodebuild \
  -project ios/AskBobIOS/AskBobIOS.xcodeproj \
  -scheme AskBobIOS \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  build
```

---

## ⚙️ Prerequisites

| Requirement | Details |
|---|---|
| **Bob Shell** | Install from the Bob portal; `bob` must be in your `PATH` |
| **Bob API Key** | Inference-scope key from https://bob.ibm.com/account/api-keys |
| **Node.js** | v18 or later |
| **Xcode** | Latest stable | Required only for the native iOS app |

---

## 🔐 Security

- API keys are stored in `.env` — **never committed to Git**
- The server binds to `127.0.0.1` only — not accessible from the network
- `ELECTRON_RUN_AS_NODE` is explicitly stripped before spawning `bob` so the CLI always runs correctly even when launched from Bob IDE
- Bob Shell is invoked in a minimal shell environment — only `HOME`, `PATH`, `TERM`, and `BOBSHELL_API_KEY` are passed

---

## 📱 iOS App

The native iOS client lives in [`ios/AskBobIOS`](ios/AskBobIOS) and connects to the same local backend started by [`./scripts/start.sh`](scripts/start.sh).
For physical iPhone deployment, see [`Docs/iPhoneDeployment.md`](Docs/iPhoneDeployment.md).

### Open in Xcode

- Project: [`ios/AskBobIOS/AskBobIOS.xcodeproj`](ios/AskBobIOS/AskBobIOS.xcodeproj)
- Main app entry: [`AskBobIOSApp`](ios/AskBobIOS/AskBobIOS/AskBobIOSApp.swift:4)
- Main UI: [`ChatScreen`](ios/AskBobIOS/AskBobIOS/Views/ChatScreen.swift:4)

### Run from the command line

Start the backend first:

```bash
./scripts/start.sh
```

Boot a simulator and open the Simulator app:

```bash
xcrun simctl boot "iPhone 17"
open -a Simulator
```

Build the iOS app:

```bash
xcodebuild \
  -project ios/AskBobIOS/AskBobIOS.xcodeproj \
  -scheme AskBobIOS \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  build
```

To run it from Xcode after that, open [`ios/AskBobIOS/AskBobIOS.xcodeproj`](ios/AskBobIOS/AskBobIOS.xcodeproj), choose the simulator, and press Run.

### Configure the backend URL in the iOS app

The iOS app includes a server configuration sheet opened from the network button in the top bar. That UI is implemented in [`ServerSheet`](ios/AskBobIOS/AskBobIOS/Views/ChatScreen.swift:360), and the current backend URL is managed by [`AppModel.applyServerURL()`](ios/AskBobIOS/AskBobIOS/ViewModels/AppModel.swift:279).

Recommended values:

- Simulator on the same Mac: `http://localhost:3747`
- Physical device on the same network: `http://<your-mac-ip>:3747`

---

## 📄 License

This project is licensed under the **MIT License**.  
Copyright (c) 2025 AskBob-LightSimulator Contributors.
