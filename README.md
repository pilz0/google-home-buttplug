# Google Home to Buttplug macOS Bridge 🔌✨

A high-performance, native macOS bridge connecting **Google Assistant / Google Home** to **Intiface Central (Buttplug.io)** via **Sinric Pro**.

Designed specifically for Apple Silicon and Intel Macs to replace heavy virtual machines (like UTM or VirtualBox) and Docker containers running Home Assistant OS. This native Node.js bridge runs in the background using **less than 25 MB of RAM** with zero battery drain.

---

## 🚀 Architecture

```mermaid
flowchart LR
    GH[Google Home App / Nest Speaker] -->|Voice / UI Command| SPCloud[Sinric Pro Cloud Bridge]
    SPCloud -->|Secure WebSocket| MacBridge[macOS Bridge Service\n< 25 MB RAM]
    MacBridge -->|Local WebSocket\nws://127.0.0.1:12345| Intiface[Intiface Central]
    Intiface -->|Bluetooth LE| Toy[Connected Toy]
```

- **Google Home Ecosystem:** Interprets natural voice commands and slider adjustments.
- **Sinric Pro Cloud:** Free smart home device bridge recognized natively by Google Home as a dimmable switch.
- **Native macOS Bridge:** Handles state management, speed clamping, and safety teardown.
- **Intiface Central:** Communicates directly with Bluetooth and USB toys.

---

## 📋 Prerequisites

1. **macOS** (Apple Silicon M1/M2/M3/M4 or Intel).
2. **Node.js >= 20.0.0** (`node -v`).
3. **[Intiface Central](https://intiface.com/central/)**:
   - Download and install the native macOS version.
   - Start Intiface Central and click **Start Server** (listening on default `ws://127.0.0.1:12345`).
   - Enable Bluetooth on your Mac and pair your toy.
4. **Google Home App** installed on your smartphone (iOS or Android).
5. **Sinric Pro Account**: Free account at [sinric.pro](https://sinric.pro).

---

## 🛠️ Quick Start & Setup

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/pilz/google-home-buttplug.git
cd google-home-buttplug
npm install
```

### 2. Automated Cloud Provisioning (One-Time)

Run the setup script to authenticate with Sinric Pro, automatically generate your API Key and Secret, and provision the virtual `buttplug` dimmable switch:

```bash
SINRIC_EMAIL="f@pilz.foo" SINRIC_PASSWORD="your_password" npm run setup
```

This writes your `.env` configuration file automatically:
```env
SINRIC_APP_KEY=your_app_key
SINRIC_APP_SECRET=your_app_secret
SINRIC_DEVICE_ID=your_device_id
INTIFACE_WS_URL=ws://127.0.0.1:12345
```

### 3. Hardware Smoke Test

Test your Bluetooth toy and Intiface Central connection before launching the full bridge:

```bash
npm run test:toy
```

This connects to Intiface Central at `ws://127.0.0.1:12345`, scans for connected toys, and dispatches a gentle 1-second 20% test vibration pulse to confirm hardware actuation.

---

## 📱 Linking Google Home

Once the `buttplug` virtual device is created in Sinric Pro, link it to your Google Home app:

1. Open the **Google Home** app on your iPhone or Android phone.
2. Tap **Devices** (or the **+** button in the top left) → **Add device** → **Works with Google**.
3. Search for **Sinric Pro** in the list of providers.
4. Sign in with your Sinric Pro credentials (`f@pilz.foo`).
5. Authorize Google Assistant.
6. The **`buttplug`** device will appear in your device list as a dimmable switch.
7. Assign it to a room (e.g., *Bedroom* or *Living Room*).

---

## 🗣️ Voice Commands

Control vibration speed dynamically with standard Google Assistant commands:

| Action | Voice Command | What Happens |
|---|---|---|
| **Turn On** | *"Hey Google, turn on buttplug"* | Resumes at previous speed (default: 50%) |
| **Set Exact Speed** | *"Hey Google, set buttplug to 30%"* | Vibrates at 30% speed |
| **Increase Speed** | *"Hey Google, increase buttplug speed by 20%"* | Vibrates at 50% speed |
| **Max Speed** | *"Hey Google, set buttplug to 100%"* | Maximum vibration |
| **Turn Off / Emergency Stop** | *"Hey Google, turn off buttplug"* / *"stop buttplug"* | Vibrations immediately stop |

---

## ⚡ Automations & Routines

Because the bridge appears as a standard dimmable smart light/switch in Google Home, you can create custom routines in the Google Home app:

- **Custom Voice Triggers:**
  - When I say *"Hey Google, party mode"* → Set `buttplug` to 80%.
  - When I say *"Hey Google, bedtime"* → Turn off `buttplug`.
- **Scheduled Alarms:**
  - Trigger vibration at a specific time or as a gentle wake-up routine.

---

## 💻 Running the Bridge

You can run the bridge either in your terminal or as an automated background macOS service.

### Option A: Foreground Terminal Run
Ideal for interactive testing and real-time console feedback:

```bash
npm start
```

### Option B: Native macOS Background Service (`launchd`)
Runs silently in the background on startup, using less than 25 MB RAM and surviving reboots:

```bash
# Install and auto-start the LaunchAgent
npm run service:install

# Check running status & process PID
npm run service:status

# View live output and error logs
npm run service:logs

# Tail custom number of lines
node scripts/service.js logs 50

# Stop and uninstall the service
npm run service:uninstall
```

- **Service Label:** `com.pilz.google-home-buttplug`
- **Plist Location:** `~/Library/LaunchAgents/com.pilz.google-home-buttplug.plist`
- **Output Log:** `logs/bridge.log`
- **Error Log:** `logs/bridge.error.log`

---

## 🛡️ Safety & Resilience Features

- **Hardware Emergency Stop:** Sends an immediate stop command to all connected toys on `SIGINT` (Ctrl+C), `SIGTERM`, process exit, or unhandled rejection. A second `Ctrl+C` will force-kill if needed.
- **Intiface Auto-Reconnect:** If Intiface Central is closed, crashes, or restarts, the bridge enters an exponential backoff reconnection loop (2s, 4s, 8s, up to 15s max). Once Intiface Central is reopened, connection and device scanning resume automatically without restarting the bridge.
- **Toy Disconnection Resilience:** If a toy runs out of battery or moves out of Bluetooth range, Intiface handles the disconnect gracefully without crashing the bridge.
- **State Memory:** Remembers the last used non-zero speed level, so turning the device back "ON" smoothly resumes your preferred intensity.

---

## 🧪 Running Automated Tests

The repository includes a comprehensive, isolated unit test suite with 100% mocked network, filesystem, and child processes:

```bash
npm test
```

- **Total Tests:** 89 passing unit tests across 42 suites.
- **Execution Time:** ~125 milliseconds.
- **Zero Host Mutation:** Tests run hermetically without modifying your actual `~/Library/LaunchAgents` or launching live commands.

---

## 📄 License

MIT. Created with ❤️ for private, native smart home automation on macOS.
