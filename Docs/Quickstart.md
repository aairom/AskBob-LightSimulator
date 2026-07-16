# AskBob-LightSimulator — Quickstart Guide

This guide walks you through setting up and running AskBob-LightSimulator in a few minutes.

AskBob-LightSimulator is a **browser-based chat interface** for IBM Bob Shell. A local Node.js server runs in the background and you interact with Bob through any web browser. The repository also includes a native iOS client in [`ios/AskBobIOS`](ios/AskBobIOS).

---

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| **Node.js** | v18+ | [nodejs.org](https://nodejs.org) |
| **Bob Shell** | Latest | Install from the IBM Bob portal |
| **Bob API Key** | Inference scope | See [Generating an API Key](#generating-an-api-key) below |
| **Xcode** | Latest stable | Required only for the native iOS app |

---

## Step 1 — Clone or download the project

```bash
git clone <your-repo-url> AskBob-LightSimulator
cd AskBob-LightSimulator
```

---

## Step 2 — Generate a Bob API key

AskBob-LightSimulator authenticates with IBM Bob using an **Inference API key**.

> If you already have an Inference API key, skip to [Step 3](#step-3--configure-environment).

1. Go to [bob.ibm.com](https://bob.ibm.com) and sign in with your IBMid.
2. Click your **profile / subscription instance** → **API Keys**.
3. Click **Create API key**, set scope to **Inference**, give it a name (e.g. `AskBob-LightSimulator`).
4. Copy the key immediately — it is shown only once.

> ⚠️ Never share or commit your API key.

---

## Step 3 — Configure environment

```bash
cp .env.example .env
```

Open `.env` and fill in your values:

```env
# Required — your Bob Shell Inference API key
BOBSHELL_API_KEY=your-key-here

# Optional — full path to the bob CLI (auto-detected if left as 'bob')
BOB_CLI_PATH=bob

# Optional — directory where Bob writes files in Plan mode
# Defaults to the AskBob-LightSimulator project folder.
# WARNING: do not set this to your home directory — bob will hang scanning too many files.
BOB_WORKSPACE_DIR=
```

> ⚠️ `.env` is already in `.gitignore` — never commit it.

---

## Step 4 — Accept the Bob Shell license (first time only)

> Skip this step if `~/.bob/settings.json` already contains `licenseConsent: true` (i.e. you have previously accepted the license in the Bob IDE or terminal).

Bob Shell requires a one-time license acceptance before it can run non-interactively.
The `--accept-license` flag works only when Bob can find its own resources — **inside a normal terminal, not inside the Bob IDE terminal** (which sets `ELECTRON_RUN_AS_NODE=1` and causes bob to behave unexpectedly).

**Run this in a standard macOS Terminal or iTerm2 — not the Bob IDE terminal:**

```bash
bob --accept-license -p "Hello"
```

> This command produces **no visible output** on success. It silently writes `licenseConsent: true` to `~/.bob/settings.json`.

If that still doesn't work, start Bob interactively in a standard terminal to accept the license through the UI:

```bash
bob
```

---

## Step 5 — Launch the application

```bash
./scripts/start.sh
```

The script will:
1. Auto-run `npm install` on first launch (or when `package.json` changes)
2. Start the server in the background
3. Print the URL to open

```
  ✅  AskBob-LightSimulator started  (PID 12345)
  🌐  Open in browser: http://127.0.0.1:3747
```

**Open `http://127.0.0.1:3747` in your browser.**

To stop the server:

```bash
./scripts/stop.sh
```

---

## Running the iOS app

For physical iPhone deployment, see [`Docs/iPhoneDeployment.md`](Docs/iPhoneDeployment.md).

The native iOS client lives in [`ios/AskBobIOS`](ios/AskBobIOS) and uses the same backend started by [`./scripts/start.sh`](scripts/start.sh).

### Option A — Run from Xcode

1. Start the backend:

```bash
./scripts/start.sh
```

2. Open the Xcode project:

- [`ios/AskBobIOS/AskBobIOS.xcodeproj`](ios/AskBobIOS/AskBobIOS.xcodeproj)

3. Choose a simulator such as `iPhone 17` and press **Run**.

### Option B — Prepare the simulator from the console

Start the backend first:

```bash
./scripts/start.sh
```

Boot the simulator, wait until it is fully ready, and open the Simulator app:

```bash
xcrun simctl boot "iPhone 17"
xcrun simctl bootstatus "iPhone 17" -b
open -a Simulator
```

Build the app from the shell:

```bash
xcodebuild \
  -project ios/AskBobIOS/AskBobIOS.xcodeproj \
  -scheme AskBobIOS \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  build
```

If you want to install and launch the built app entirely from the shell, use the simulator UDID shown by [`xcrun simctl list devices`](xcrun simctl). Make sure the simulator is in the `Booted` state first:

```bash
xcrun simctl boot 9D3AD525-FB77-44F8-8239-3A9CC7868D1F
xcrun simctl bootstatus 9D3AD525-FB77-44F8-8239-3A9CC7868D1F -b
open -a Simulator

xcrun simctl install 9D3AD525-FB77-44F8-8239-3A9CC7868D1F \
  ~/Library/Developer/Xcode/DerivedData/AskBobIOS-*/Build/Products/Debug-iphonesimulator/AskBobIOS.app

xcrun simctl launch 9D3AD525-FB77-44F8-8239-3A9CC7868D1F com.askbob.ios
```

If [`xcrun simctl install`](xcrun simctl) or [`xcrun simctl launch`](xcrun simctl) fails with `Unable to lookup in current state: Shutdown`, the selected simulator is powered off. Boot it first and wait for [`xcrun simctl bootstatus`](xcrun simctl) to complete.

### Set the backend URL in the iOS app

The iOS app includes a server settings sheet opened from the network button in the top bar. That UI is implemented in [`ServerSheet`](ios/AskBobIOS/AskBobIOS/Views/ChatScreen.swift:360), and the URL logic is handled by [`AppModel.applyServerURL()`](ios/AskBobIOS/AskBobIOS/ViewModels/AppModel.swift:279).

Recommended values:

- Simulator on the same Mac: `http://localhost:3747`
- Physical device on the same network: `http://<your-mac-ip>:3747`

---

## Using AskBob-LightSimulator

### Mode toggle

| Mode | Bob mode used | What it does |
|---|---|---|
| **💬 Ask** | `ask` | Answers questions, explains concepts — read-only |
| **🗂️ Plan** | `code` | Bob acts as a coding agent — creates and edits files in your workspace |

Switch modes at any time using the toggle in the top-right corner.

> **Plan mode writes files.** The workspace directory is shown in the mode hint below the input box. Set `BOB_WORKSPACE_DIR` in `.env` to point at the project you want Bob to work on.

### Sending messages

- Type your message in the input box
- Press **Enter** to send
- Press **Shift+Enter** for a new line

### Status bar buttons

| Button | When visible | What it does |
|---|---|---|
| **✕ Cancel** | While Bob is thinking | Aborts the current request immediately |
| **⬇ Download** | After first response | Saves the full conversation as a `.md` file |

### Suggestion chips

Click any chip on the welcome screen to start quickly with a preset prompt.

### Clearing the conversation

Click **Clear** to reset conversation history and start fresh.

---

## Changing the workspace (Plan mode)

There are two ways to change the workspace directory where Bob writes files:

### Option A — In-app picker (no restart needed)

Click the **📂 folder button** in the top-right of the header. A popover appears with the current workspace path pre-filled. Type a new absolute path and press **Enter** or click **Apply**. The change takes effect immediately — no server restart needed.

### Option B — Environment variable (permanent)

Set `BOB_WORKSPACE_DIR` in `.env` before starting the server:

```env
# .env
BOB_WORKSPACE_DIR=/Users/yourname/Projects/my-project
```

Then restart:

```bash
./scripts/stop.sh && ./scripts/start.sh
```

> ⚠️ Never set the workspace to your home directory (`~`). Bob scans the directory on startup — a large tree causes it to hang indefinitely.

---

## Troubleshooting

### "Bob Shell not found"

`bob` is not in your `PATH`. Set the full path explicitly:

```env
BOB_CLI_PATH=/Users/yourname/.nvm/versions/node/v22.14.0/bin/bob
```

### Bob takes a long time to respond

This is normal — Bob Shell cold-starts on every message (~10 seconds). The timer in the status bar shows elapsed time so you know it's working. Typical response times:

- Simple questions: 10–15 s
- Detailed explanations or file creation: 15–30 s

### Bob seems to hang forever (no response after 60 s+)

Check that `BOB_WORKSPACE_DIR` is not set to your home directory. Bob scans the workspace on startup — a large directory (like `~`) causes it to hang indefinitely.

### "Bob Shell exited with code 1"

Common causes:
- Invalid or missing API key — check `BOBSHELL_API_KEY` in `.env`
- License not accepted — run `bob --accept-license -p "Hello"`
- Network connectivity issue

### Port 3747 already in use

`start.sh` auto-clears stale processes on port 3747. If it still fails:

```bash
lsof -ti tcp:3747 | xargs kill -9
./scripts/start.sh
```

---

## iOS troubleshooting

### iPhone simulator says "Cannot reach server"

Check the following:

1. The backend is running via [`./scripts/start.sh`](scripts/start.sh)
2. The iOS app server URL is set to `http://localhost:3747` in the in-app server sheet
3. If needed, use your Mac LAN IP instead of localhost

### Rebuild after iOS code changes

```bash
xcodebuild \
  -project ios/AskBobIOS/AskBobIOS.xcodeproj \
  -scheme AskBobIOS \
  -destination 'generic/platform=iOS Simulator' \
  build
```

---

## Updating

```bash
git pull
./scripts/stop.sh && ./scripts/start.sh   # re-installs deps if needed, then relaunches
```

---

## Generating an API Key — detailed steps

### Key types

| Type | Use with AskBob-LightSimulator |
|---|---|
| **Inference** | ✅ Recommended — scoped to an instance, no extra headers needed |
| **General** | ⚠️ Works but requires an additional team ID header |

### Revoking a key

1. Go to [bob.ibm.com](https://bob.ibm.com) → **API Keys**
2. Find the key by name → **Revoke**
3. Generate a new Inference key and update `.env`
