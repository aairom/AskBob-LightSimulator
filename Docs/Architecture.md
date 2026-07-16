# AskBob-LightSimulator — Architecture

This document describes the system architecture of the AskBob-LightSimulator web application.

---

## Overview

AskBob-LightSimulator is a **browser-based chat interface** for IBM Bob Shell. A lightweight Node.js HTTP server (`server.js`) serves the static UI and exposes two API endpoints. When the user sends a message the server spawns `bob` as a child process via a clean shell, streams stdout back to the browser as Server-Sent Events (SSE), and renders the final response as Markdown.

There is no Electron, no IPC bridge, and no desktop packaging required.

---

## Component Architecture

```mermaid
graph TB
    subgraph Browser["🌐 Browser (any)"]
        UI["renderer/index.html\nrenderer/style.css\nrenderer/app.js"]
        Fetch["fetch() — POST /api/chat\nReadableStream SSE parser"]
        Ping["fetch() — GET /api/ping"]
    end

    subgraph Server["🖥️ Node.js HTTP Server  (server.js · port 3747)"]
        Router["Request router"]
        ChatHandler["POST /api/chat\nSSE response handler"]
        PingHandler["GET /api/ping\nbob path + workspace"]
        StaticHandler["Static file handler\n/renderer · /assets · /hljs"]
        EnvStrip["Clean env builder\n(strips ELECTRON_RUN_AS_NODE)"]
        SpawnShell["/bin/zsh -c\n'unset ELECTRON_RUN_AS_NODE;\nbob --chat-mode=… -p …'"]
        MarkdownRenderer["marked + highlight.js\nMarkdown → HTML"]
    end

    subgraph BobShell["⚙️ Bob Shell CLI"]
        BobAsk["bob --chat-mode=ask\n(Q&A, explanations)"]
        BobCode["bob --chat-mode=code\n(writes / edits files)"]
    end

    subgraph IBMBob["☁️ IBM Bob AI Engine"]
        LLM["LLM inference\n(api-key auth)"]
    end

    UI    --> Fetch
    UI    --> Ping
    Fetch -- "POST /api/chat"      --> Router
    Ping  -- "GET /api/ping"       --> Router
    Router --> ChatHandler
    Router --> PingHandler
    Router --> StaticHandler
    ChatHandler --> EnvStrip
    EnvStrip    --> SpawnShell
    SpawnShell  --> BobAsk
    SpawnShell  --> BobCode
    BobAsk  -- "stdout chunks" --> ChatHandler
    BobCode -- "stdout chunks" --> ChatHandler
    ChatHandler --> MarkdownRenderer
    ChatHandler -- "text/event-stream\nSSE: chunk / done / error" --> Fetch
    BobAsk  -- "API calls" --> LLM
    BobCode -- "API calls" --> LLM
```

---

## Data Flow — Streaming Response

```mermaid
sequenceDiagram
    actor User
    participant UI as Browser (app.js)
    participant Server as server.js
    participant Shell as /bin/zsh
    participant Bob as Bob Shell CLI

    User->>UI: Types message, selects Ask or Plan mode
    UI->>Server: POST /api/chat
    Server->>Server: buildContextPrompt(history, message)
    Server->>Shell: spawn zsh unset ELECTRON_RUN_AS_NODE then bob
    Shell->>Bob: exec bob --chat-mode=ask/code -p prompt

    loop stdout data events
        Bob-->>Shell: stdout chunk
        Shell-->>Server: data event
        Server-->>UI: SSE chunk event
        UI-->>User: Appends text to streaming bubble
    end

    Bob-->>Shell: exit 0
    Shell-->>Server: close event
    Server->>Server: marked.parse fullText to HTML
    Server-->>UI: SSE done event with text and html
    UI->>UI: Replace stream pre with rendered Markdown
    UI-->>User: Final formatted response
```

---

## Why a Shell Wrapper?

Bob IDE sets `ELECTRON_RUN_AS_NODE=1` permanently in every terminal session it opens. When this variable is present, the `bob` binary (a Node.js script) runs in plain Node mode instead of CLI mode — it dumps its own source bundle and never executes.

The fix is to spawn bob via `/bin/zsh -c "unset ELECTRON_RUN_AS_NODE; bob …"` with a **minimal environment** (`HOME`, `PATH`, `TERM`, `BOBSHELL_API_KEY` only), so the variable is never present in the child process regardless of how the server was started.

```mermaid
graph LR
    A["Bob IDE terminal\nELECTRON_RUN_AS_NODE=1"] --> B["server.js\ninherits env"]
    B --> C["/bin/zsh -c\n'unset ELECTRON_RUN_AS_NODE;\nbob …'\nminimal env"]
    C --> D["bob CLI\nruns correctly ✅"]
```

---

## Mode Mapping

| UI Mode | Bob `--chat-mode` | Behaviour |
|---|---|---|
| **Ask** | `ask` | Answers questions, explains concepts — read-only |
| **Plan** | `code` | Acts as a coding agent — reads and **writes files** in the workspace |

The workspace directory where Plan mode writes files defaults to the AskBob-LightSimulator project folder (`__dirname`) and can be overridden via `BOB_WORKSPACE_DIR` in `.env`.

---

## File Structure

```
AskBob-LightSimulator/
├── server.js             ← HTTP server: routing, SSE streaming, bob spawn, Markdown rendering
├── package.json          ← Runtime deps: dotenv · marked · marked-highlight · highlight.js
├── .env.example          ← Environment variable template
├── .gitignore
├── README.md
├── assets/
│   ├── icon.png          ← Bob logo (UI header, welcome screen, chat avatars)
│   ├── icon.icns         ← macOS icon (reference only)
│   └── icon.ico          ← Windows icon (reference only)
├── renderer/
│   ├── index.html        ← Chat UI shell (status bar, mode toggle, suggestion chips)
│   ├── style.css         ← All styling (bubbles, badges, cancel/download buttons, Markdown)
│   └── app.js            ← UI logic (fetch/SSE parser, history, timer, cancel, download)
├── scripts/
│   ├── start.sh          ← Auto-install deps + launch server (background, PID file)
│   └── stop.sh           ← Graceful SIGTERM shutdown via PID file
├── Docs/
│   ├── Architecture.md   ← This file
│   └── Quickstart.md     ← Setup, API key creation, usage guide
├── input/                ← (reserved)
└── output/               ← (reserved)
```
