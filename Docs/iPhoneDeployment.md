# AskBob-LightSimulator — iPhone Device Deployment

This guide explains how to install and run the native AskBob-LightSimulator iOS app on a physical iPhone for development testing.

The iPhone app lives in [`ios/AskBobIOS`](ios/AskBobIOS), and it depends on the local AskBob-LightSimulator backend started by [`./scripts/start.sh`](scripts/start.sh).

---

## Prerequisites

- A Mac with Xcode installed
- An iPhone running a supported iOS version
- A USB cable or wireless debugging setup
- A valid Apple ID configured in Xcode for code signing
- The AskBob-LightSimulator backend working locally on your Mac

---

## Architecture limitation

The current iPhone app is not standalone.

It connects to the same backend used by the browser app:
- Backend server: [`server.js`](server.js:111)
- iOS networking layer: [`ChatService`](ios/AskBobIOS/AskBobIOS/Services/ChatService.swift:3)
- iOS backend URL management: [`AppModel.applyServerURL()`](ios/AskBobIOS/AskBobIOS/ViewModels/AppModel.swift:279)

Your iPhone must be able to reach your Mac over the local network.

---

## Step 1 — Start the backend on your Mac

```bash
./scripts/start.sh
```

Keep this running while testing on your phone.

---

## Step 2 — Find your Mac local IP address

On macOS, run:

```bash
ipconfig getifaddr en0
```

If your primary network is different, you may need another interface such as `en1`.

Example result:

```text
192.168.1.25
```

Your iPhone app will use a server URL like:

```text
http://192.168.1.25:3747
```

---

## Step 3 — Open the iOS project in Xcode

Open:
- [`ios/AskBobIOS/AskBobIOS.xcodeproj`](ios/AskBobIOS/AskBobIOS.xcodeproj)

Main app files:
- App entry: [`AskBobIOSApp`](ios/AskBobIOS/AskBobIOS/AskBobIOSApp.swift:4)
- Main screen: [`ChatScreen`](ios/AskBobIOS/AskBobIOS/Views/ChatScreen.swift:4)

---

## Step 4 — Configure signing

In Xcode:

1. Select the `AskBobIOS` target
2. Open **Signing & Capabilities**
3. Choose your Apple development team
4. Let Xcode manage signing automatically

If prompted on the iPhone, trust the developer certificate in device settings.

---

## Step 5 — Run on the physical iPhone

1. Connect the iPhone to your Mac
2. Unlock the device
3. Select the iPhone as the run destination in Xcode
4. Press **Run**

Xcode will build, sign, install, and launch the app on the device.

---

## Step 6 — Configure the backend URL inside the app

In the iPhone app:

1. Tap the network button in the top bar
2. Open the server settings sheet implemented in [`ServerSheet`](ios/AskBobIOS/AskBobIOS/Views/ChatScreen.swift:360)
3. Enter your Mac URL, for example:

```text
http://192.168.1.25:3747
```

4. Tap **Apply**

Do not use `http://localhost:3747` on a physical iPhone unless the backend is running on the phone itself.

---

## Troubleshooting

### The app says "Cannot reach server"

Check all of the following:

1. The backend is running via [`./scripts/start.sh`](scripts/start.sh)
2. The iPhone and Mac are on the same Wi‑Fi network
3. The server URL in the app points to your Mac IP, not `localhost`
4. macOS firewall is not blocking incoming connections to Node

### The app installs but does not launch

Check:
- Xcode signing configuration
- Developer trust settings on the iPhone
- Device console output inside Xcode

### The app reaches the server in Simulator but not on iPhone

That usually means the iPhone cannot reach your Mac network address. Re-check the IP address and network connectivity.

---

## Related documentation

- Main overview: [`README.md`](README.md)
- General setup: [`Docs/Quickstart.md`](Docs/Quickstart.md)
- Architecture: [`Docs/Architecture.md`](Docs/Architecture.md)
