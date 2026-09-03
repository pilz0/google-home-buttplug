# Google Home to Intiface/Buttplug Native macOS Bridge Specification

## 1. Overview
This project provides a lightweight (< 25 MB RAM) native macOS bridge connecting **Google Home** voice and mobile controls to **Intiface Central (Buttplug.io)** via **Sinric Pro**. It enables controlling Bluetooth-enabled toys using Google Assistant voice commands and Google Home automations without requiring heavy virtual machines or Home Assistant OS.

## 2. Architecture & Directory Structure

```
google-home-buttplug/
├── .gitignore
├── .env.example
├── .env                              # Git-ignored; stores API keys and device IDs
├── package.json                      # Dependencies: buttplug, sinricpro, dotenv
├── scripts/
│   ├── setup.js                      # Automated Sinric Pro device provisioning & .env generator
│   ├── service.js                    # macOS launchd LaunchAgent installer/uninstaller/status CLI
│   └── test-toy.js                   # Hardware smoke test script for Buttplug toys
├── src/
│   ├── state-manager.js              # State holder (powerState, level, lastNonZeroLevel)
│   ├── buttplug-client.js            # WebSocket client for Intiface with auto-reconnect & scanning
│   ├── sinric-client.js              # Sinric Pro WebSocket client & Google Home event bindings
│   └── index.js                      # Application orchestrator and graceful shutdown handler
├── tests/
│   └── state-manager.test.js         # Unit tests using Node.js built-in test runner
└── docs/
    └── superpowers/
        └── specs/
            └── 2026-09-03-google-home-buttplug-bridge-design.md
```

## 3. Component Details & Boundaries

### 3.1 `src/state-manager.js`
* **Responsibilities:**
  - Manages in-memory state: `powerState` (boolean), `powerLevel` (0–100 integer), `lastNonZeroLevel` (defaults to 50).
  - Pure module with deterministic behavior and zero external I/O dependencies.
* **API:**
  - `setLevel(level: number): { powerState: boolean, powerLevel: number, speedRatio: number }`
    - Clamps `level` between 0 and 100.
    - If `level > 0`, updates `lastNonZeroLevel = level` and `powerState = true`.
    - If `level === 0`, sets `powerState = false`.
    - Returns `speedRatio = level / 100`.
  - `setPower(state: boolean): { powerState: boolean, powerLevel: number, speedRatio: number }`
    - If `state === true`: restores `lastNonZeroLevel` as `powerLevel` (e.g. 35% if previously 35%, or default 50%).
    - If `state === false`: sets `powerLevel = 0`.
    - Returns `speedRatio = powerLevel / 100`.
  - `getState(): { powerState: boolean, powerLevel: number, lastNonZeroLevel: number }`

### 3.2 `src/buttplug-client.js`
* **Responsibilities:**
  - Connects to Intiface Central via WebSocket (`ws://127.0.0.1:12345`).
  - Automatically starts scanning on connection so newly activated Bluetooth toys are discovered.
  - Handles device addition (`deviceadded`) and removal (`deviceremoved`) events with clean logging.
  - Implements auto-reconnect with exponential backoff (2s, 4s, 8s, up to 15s max) when Intiface restarts or the socket disconnects.
  - Broadcasts vibration commands (`vibrate(speedRatio)`) to all connected actuator devices supporting vibration.
  - Implements emergency stop (`stopAll()`) to ensure toys are silenced immediately.
* **API:**
  - `connect(wsUrl?: string): Promise<void>`
  - `setVibration(speedRatio: number): Promise<void>`
  - `stopAll(): Promise<void>`
  - `disconnect(): Promise<void>`

### 3.3 `src/sinric-client.js`
* **Responsibilities:**
  - Authenticates with Sinric Pro WebSocket using `APP_KEY` and `APP_SECRET`.
  - Registers `SinricProDimSwitch` instance for `DEVICE_ID`.
  - Binds Google Home callbacks:
    - `onPowerState((state) => Promise<boolean>)`
    - `onPowerLevel((level) => Promise<boolean>)`
  - Exposes `pushPowerLevel(level)` and `pushPowerState(state)` to synchronize physical or restored states back to Google Home cloud.
* **API:**
  - `init(config: { appKey: string, appSecret: string, deviceId: string }): void`
  - `onPowerState(handler: (state: boolean) => Promise<boolean>): void`
  - `onPowerLevel(handler: (level: number) => Promise<boolean>): void`
  - `sendPowerLevelEvent(level: number): void`
  - `sendPowerStateEvent(state: boolean): void`
  - `start(): void`

### 3.4 `src/index.js` (Orchestrator)
* **Responsibilities:**
  - Loads configuration from `.env` using `dotenv`.
  - Initializes `StateManager`, `ButtplugClientManager`, and `SinricClientManager`.
  - Wires events:
    - When Sinric triggers `onPowerLevel(level)`: updates `StateManager`, sends `setVibration(speedRatio)` to `ButtplugClientManager`.
    - When Sinric triggers `onPowerState(state)`: updates `StateManager` (restoring last speed if ON), sends `setVibration(speedRatio)` to `ButtplugClientManager`, and pushes updated level back to Sinric so Google Home UI reflects the restored speed.
  - Registers signal handlers:
    - `SIGINT`, `SIGTERM`, `SIGHUP`: calls `stopAll()`, closes connections, and exits with code 0.
    - `uncaughtException`, `unhandledRejection`: logs error, executes emergency `stopAll()`, and exits with code 1.

### 3.5 `scripts/setup.js`
* **Responsibilities:**
  - Uses Sinric Pro REST API (`https://portal.sinric.pro/api/v1`) with Basic Auth (`f@pilz.foo:SfFQCJX4mtH9FJ`).
  - Obtains `accessToken`.
  - Retrieves active `appkey` and `appsecert`.
  - Checks if a device named `"buttplug"` of type `sinric.devices.types.DIMMABLE_SWITCH` exists.
  - If not, creates the device via `POST /api/v1/devices` with product ID `5c8691857860b80e4cc7041f`.
  - Generates or updates `.env` with:
    ```env
    SINRIC_APP_KEY=...
    SINRIC_APP_SECRET=...
    SINRIC_DEVICE_ID=...
    INTIFACE_WS_URL=ws://127.0.0.1:12345
    ```

### 3.6 `scripts/service.js`
* **Responsibilities:**
  - Manages a native macOS LaunchAgent at `~/Library/LaunchAgents/com.pilz.google-home-buttplug.plist`.
  - Commands:
    - `npm run service:install`: Writes plist pointing to Node executable and `src/index.js`, sets `RunAtLoad: true`, `KeepAlive: true`, creates `logs/` directory, and invokes `launchctl load`.
    - `npm run service:status`: Checks `launchctl list | grep google-home-buttplug` and displays running status / PID.
    - `npm run service:uninstall`: Unloads service via `launchctl unload` and removes plist file.

## 4. Error Handling & Resilience
1. **Intiface Central Downtime:** If Intiface Central is closed or restarted, the bridge catches the socket closure and enters a background reconnection loop with exponential backoff (2s, 4s, 8s, up to 15s max). Reconnecting automatically re-initiates scanning.
2. **Device Hardware Safety:** When shutting down or receiving SIGINT/SIGTERM, an emergency stop command is sent to all connected toys before the Node process exits.
3. **Bluetooth Range / Battery Drop:** If a toy drops off Bluetooth, Buttplug handles device disconnection without terminating the bridge.
4. **Cloud Disconnection:** Sinric Pro SDK handles automatic socket reconnection with Sinric cloud servers.

## 5. Verification Strategy
1. **Automated Unit Tests:**
   - Run via `node --test tests/state-manager.test.js`.
   - Verifies:
     - Clamping (negative numbers -> 0, numbers > 100 -> 100).
     - State tracking: turning on resumes last non-zero level.
     - Default initial level: 50%.
     - Turning off sets powerState = false and speedRatio = 0.
2. **Hardware Smoke Test:**
   - Standalone script `scripts/test-toy.js`.
   - Connects to Intiface, discovers connected devices, and triggers a 1-second pulse at 20% to verify Bluetooth toy actuator connectivity without needing Google Home.
3. **End-to-End Test:**
   - Launching bridge (`npm start`).
   - Linking Sinric Pro in Google Home app.
   - Issuing voice commands: *"Hey Google, set buttplug to 30%"*, *"Hey Google, turn off buttplug"*.
