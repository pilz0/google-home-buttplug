# Google Home to Intiface/Buttplug Native macOS Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a native, lightweight (< 25 MB RAM) macOS bridge that connects Google Home voice/app controls to Bluetooth toys connected via Intiface Central (Buttplug.io) using Sinric Pro, with auto-reconnect, graceful hardware safety stops, and native LaunchAgent background service support.

**Architecture:** A modular Node.js application containing a pure state manager for speed/power tracking, an Intiface WebSocket client with reconnection backoff, a Sinric Pro client for cloud commands, an orchestrator with signal traps (SIGINT/SIGTERM) for emergency hardware stop, automated Sinric device setup CLI, and macOS `launchd` management scripts.

**Tech Stack:** Node.js (v24+), `buttplug` (v5), `sinricpro` (v5), `dotenv`, native `node:test` test runner.

---

### Task 1: Project Scaffolding & Dependencies

**Files:**
- Create: `package.json`
- Create: `.gitignore`
- Create: `.env.example`

- [ ] **Step 1: Create `.gitignore`**

```gitignore
node_modules/
.env
logs/
*.log
.DS_Store
```

- [ ] **Step 2: Create `package.json`**

```json
{
  "name": "google-home-buttplug",
  "version": "1.0.0",
  "description": "Native macOS bridge connecting Google Home to Intiface/Buttplug via Sinric Pro",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "test": "node --test tests/**/*.test.js",
    "setup": "node scripts/setup.js",
    "test:toy": "node scripts/test-toy.js",
    "service:install": "node scripts/service.js install",
    "service:uninstall": "node scripts/service.js uninstall",
    "service:status": "node scripts/service.js status",
    "service:logs": "node scripts/service.js logs"
  },
  "dependencies": {
    "buttplug": "^5.0.1",
    "dotenv": "^16.4.7",
    "sinricpro": "^5.1.0"
  },
  "engines": {
    "node": ">=20.0.0"
  }
}
```

- [ ] **Step 3: Create `.env.example`**

```env
# Sinric Pro Credentials (retrieved automatically via npm run setup)
SINRIC_APP_KEY=your_sinric_app_key_here
SINRIC_APP_SECRET=your_sinric_app_secret_here
SINRIC_DEVICE_ID=your_sinric_device_id_here

# Intiface Central Configuration
INTIFACE_WS_URL=ws://127.0.0.1:12345
```

- [ ] **Step 4: Install dependencies**

Run: `npm install`
Expected: `added X packages in ...` and `package-lock.json` generated.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json .gitignore .env.example
git commit -m "chore: scaffold project structure and install dependencies"
```

---

### Task 2: StateManager (TDD)

**Files:**
- Create: `tests/state-manager.test.js`
- Create: `src/state-manager.js`

- [ ] **Step 1: Write the failing tests for StateManager**

Create `tests/state-manager.test.js`:

```javascript
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { StateManager } = require('../src/state-manager.js');

describe('StateManager', () => {
  it('should initialize with default state', () => {
    const sm = new StateManager();
    const state = sm.getState();
    assert.deepEqual(state, {
      powerState: false,
      powerLevel: 0,
      lastNonZeroLevel: 50
    });
  });

  it('should set level and clamp values between 0 and 100', () => {
    const sm = new StateManager();

    // Normal level
    let res = sm.setLevel(40);
    assert.equal(res.powerState, true);
    assert.equal(res.powerLevel, 40);
    assert.equal(res.speedRatio, 0.4);
    assert.equal(sm.getState().lastNonZeroLevel, 40);

    // Negative clamping
    res = sm.setLevel(-10);
    assert.equal(res.powerState, false);
    assert.equal(res.powerLevel, 0);
    assert.equal(res.speedRatio, 0);
    assert.equal(sm.getState().lastNonZeroLevel, 40); // preserved

    // Upper clamping
    res = sm.setLevel(150);
    assert.equal(res.powerState, true);
    assert.equal(res.powerLevel, 100);
    assert.equal(res.speedRatio, 1.0);
    assert.equal(sm.getState().lastNonZeroLevel, 100);
  });

  it('should restore last non-zero level when turning power ON', () => {
    const sm = new StateManager();
    
    // First turn on (uses initial default 50)
    let res = sm.setPower(true);
    assert.equal(res.powerState, true);
    assert.equal(res.powerLevel, 50);
    assert.equal(res.speedRatio, 0.5);

    // Change level to 35
    sm.setLevel(35);

    // Turn OFF
    res = sm.setPower(false);
    assert.equal(res.powerState, false);
    assert.equal(res.powerLevel, 0);
    assert.equal(res.speedRatio, 0);

    // Turn ON again (should restore 35)
    res = sm.setPower(true);
    assert.equal(res.powerState, true);
    assert.equal(res.powerLevel, 35);
    assert.equal(res.speedRatio, 0.35);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/state-manager.test.js`
Expected: FAIL (`Cannot find module '../src/state-manager.js'`)

- [ ] **Step 3: Implement `src/state-manager.js`**

Create `src/state-manager.js`:

```javascript
class StateManager {
  constructor(initialDefaultLevel = 50) {
    this.powerState = false;
    this.powerLevel = 0;
    this.lastNonZeroLevel = initialDefaultLevel;
  }

  setLevel(rawLevel) {
    const level = Math.max(0, Math.min(100, Math.round(Number(rawLevel) || 0)));
    this.powerLevel = level;

    if (level > 0) {
      this.powerState = true;
      this.lastNonZeroLevel = level;
    } else {
      this.powerState = false;
    }

    return {
      powerState: this.powerState,
      powerLevel: this.powerLevel,
      speedRatio: this.powerLevel / 100
    };
  }

  setPower(state) {
    const isPowerOn = Boolean(state);
    this.powerState = isPowerOn;

    if (isPowerOn) {
      this.powerLevel = this.lastNonZeroLevel;
    } else {
      this.powerLevel = 0;
    }

    return {
      powerState: this.powerState,
      powerLevel: this.powerLevel,
      speedRatio: this.powerLevel / 100
    };
  }

  getState() {
    return {
      powerState: this.powerState,
      powerLevel: this.powerLevel,
      lastNonZeroLevel: this.lastNonZeroLevel
    };
  }
}

module.exports = { StateManager };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/state-manager.test.js`
Expected: `tests 3`, `pass 3`, `fail 0`.

- [ ] **Step 5: Commit**

```bash
git add src/state-manager.js tests/state-manager.test.js
git commit -m "feat: implement StateManager with unit tests"
```

---

### Task 3: Automated Sinric Pro Setup Script

**Files:**
- Create: `scripts/setup.js`

- [ ] **Step 1: Implement `scripts/setup.js`**

Create `scripts/setup.js` to authenticate with Sinric Pro REST API, check for/create the `"buttplug"` device with product ID `5c8691857860b80e4cc7041f`, and write `.env`:

```javascript
const https = require('https');
const fs = require('fs');
const path = require('path');

const EMAIL = process.env.SINRIC_EMAIL || 'f@pilz.foo';
const PASSWORD = process.env.SINRIC_PASSWORD || 'SfFQCJX4mtH9FJ';
const DEVICE_NAME = process.env.DEVICE_NAME || 'buttplug';
const PRODUCT_ID_DIMMABLE = '5c8691857860b80e4cc7041f'; // Sinric Pro "Switch with Dimming"

function apiRequest(pathname, token = null, method = 'GET', data = null) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(data);
    }
    const req = https.request({
      hostname: 'portal.sinric.pro',
      path: pathname,
      method,
      headers
    }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve(parsed);
        } catch (e) {
          reject(new Error(`Failed to parse response from ${pathname}: ${body}`));
        }
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function login(email, password) {
  const postData = JSON.stringify({ client_id: 'portal' });
  const auth = Buffer.from(`${email}:${password}`).toString('base64');
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'portal.sinric.pro',
      path: '/api/v1/auth',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Basic ' + auth,
        'Content-Length': Buffer.byteLength(postData)
      }
    }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          if (parsed.success && parsed.accessToken) {
            resolve(parsed.accessToken);
          } else {
            reject(new Error(`Sinric Pro authentication failed: ${parsed.message || body}`));
          }
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

async function runSetup() {
  console.log(`[Setup] Authenticating with Sinric Pro as ${EMAIL}...`);
  const token = await login(EMAIL, PASSWORD);
  console.log('[Setup] Authenticated successfully!');

  // 1. Get credentials
  console.log('[Setup] Fetching API credentials...');
  const credsRes = await apiRequest('/api/v1/credentials/appkeyandsecret', token);
  if (!credsRes.success || !credsRes.credentials || credsRes.credentials.length === 0) {
    throw new Error('No App Key / Secret found on Sinric Pro account.');
  }
  const appKey = credsRes.credentials[0].appkey;
  const appSecret = credsRes.credentials[0].appsecert;
  console.log(`[Setup] App Key: ${appKey}`);

  // 2. Check existing devices
  console.log('[Setup] Checking existing devices...');
  const devicesRes = await apiRequest('/api/v1/devices', token);
  let deviceId = null;
  if (devicesRes.success && Array.isArray(devicesRes.devices)) {
    const existing = devicesRes.devices.find(d => d.name.toLowerCase() === DEVICE_NAME.toLowerCase());
    if (existing) {
      deviceId = existing.id;
      console.log(`[Setup] Found existing device "${existing.name}" (ID: ${deviceId})`);
    }
  }

  // 3. Create device if not found
  if (!deviceId) {
    console.log(`[Setup] Creating new dimmable switch "${DEVICE_NAME}" on Sinric Pro...`);
    const newDevicePayload = JSON.stringify({
      name: DEVICE_NAME,
      description: 'Buttplug Virtual Switch with Dimming',
      productId: PRODUCT_ID_DIMMABLE
    });
    const createRes = await apiRequest('/api/v1/devices', token, 'POST', newDevicePayload);
    if (createRes.success && createRes.device && createRes.device.id) {
      deviceId = createRes.device.id;
      console.log(`[Setup] Device created successfully! ID: ${deviceId}`);
    } else {
      throw new Error(`Failed to create device: ${JSON.stringify(createRes)}`);
    }
  }

  // 4. Write .env file
  const envContent = [
    `# Generated by npm run setup on ${new Date().toISOString()}`,
    `SINRIC_APP_KEY=${appKey}`,
    `SINRIC_APP_SECRET=${appSecret}`,
    `SINRIC_DEVICE_ID=${deviceId}`,
    `INTIFACE_WS_URL=ws://127.0.0.1:12345`,
    ''
  ].join('\n');

  const envPath = path.resolve(__dirname, '../.env');
  fs.writeFileSync(envPath, envContent, 'utf8');
  console.log(`[Setup] Successfully wrote configuration to ${envPath}`);
  console.log('\n======================================================');
  console.log('Setup Complete!');
  console.log('Next step: Link Sinric Pro in your Google Home app:');
  console.log('1. Open Google Home app on your phone.');
  console.log('2. Tap Devices -> Add (+) -> Works with Google.');
  console.log('3. Search for "Sinric Pro", sign in with f@pilz.foo.');
  console.log(`4. Your virtual device "${DEVICE_NAME}" will appear.`);
  console.log('======================================================\n');
}

runSetup().catch(err => {
  console.error('[Setup Error]', err);
  process.exit(1);
});
```

- [ ] **Step 2: Run setup script**

Run: `node scripts/setup.js`
Expected: Authenticated successfully, device created or retrieved, `.env` file generated with `SINRIC_APP_KEY`, `SINRIC_APP_SECRET`, and `SINRIC_DEVICE_ID`.

- [ ] **Step 3: Commit**

```bash
git add scripts/setup.js
git commit -m "feat: add automated Sinric Pro setup script"
```

---

### Task 4: Buttplug Client Manager

**Files:**
- Create: `src/buttplug-client.js`

- [ ] **Step 1: Implement `src/buttplug-client.js`**

Create `src/buttplug-client.js` wrapping `ButtplugClient` with auto-reconnection backoff, scanning, vibration dispatch, and emergency stop:

```javascript
const { ButtplugClient, ButtplugNodeWebsocketClientConnector } = require('buttplug');

class ButtplugClientManager {
  constructor(options = {}) {
    this.wsUrl = options.wsUrl || 'ws://127.0.0.1:12345';
    this.clientName = options.clientName || 'GoogleHomeButtplugBridge';
    this.client = null;
    this.connected = false;
    this.reconnectTimer = null;
    this.currentBackoffMs = 2000;
    this.maxBackoffMs = 15000;
    this.isShuttingDown = false;
  }

  async connect() {
    this.isShuttingDown = false;
    await this._attemptConnection();
  }

  async _attemptConnection() {
    if (this.isShuttingDown) return;

    try {
      console.log(`[Buttplug] Connecting to Intiface at ${this.wsUrl}...`);
      this.client = new ButtplugClient(this.clientName);

      this.client.on('deviceadded', (device) => {
        console.log(`[Buttplug] Device connected: "${device.name}" (Index: ${device.index})`);
      });

      this.client.on('deviceremoved', (device) => {
        console.log(`[Buttplug] Device disconnected: "${device.name}" (Index: ${device.index})`);
      });

      this.client.on('disconnect', () => {
        console.warn('[Buttplug] Disconnected from Intiface Central.');
        this.connected = false;
        this._scheduleReconnect();
      });

      const connector = new ButtplugNodeWebsocketClientConnector(this.wsUrl);
      await this.client.connect(connector);
      this.connected = true;
      this.currentBackoffMs = 2000;
      console.log('[Buttplug] Successfully connected to Intiface Central!');

      console.log('[Buttplug] Scanning for Bluetooth devices...');
      await this.client.startScanning();
    } catch (err) {
      console.error(`[Buttplug] Connection failed: ${err.message}`);
      this.connected = false;
      this._scheduleReconnect();
    }
  }

  _scheduleReconnect() {
    if (this.isShuttingDown || this.reconnectTimer) return;

    console.log(`[Buttplug] Retrying connection in ${this.currentBackoffMs / 1000}s...`);
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      this.currentBackoffMs = Math.min(this.currentBackoffMs * 2, this.maxBackoffMs);
      await this._attemptConnection();
    }, this.currentBackoffMs);
  }

  async setVibration(speedRatio) {
    if (!this.connected || !this.client) {
      console.warn('[Buttplug] Cannot send vibration: Not connected to Intiface.');
      return;
    }

    const ratio = Math.max(0, Math.min(1.0, speedRatio));
    const devices = this.client.devices;

    if (devices.length === 0) {
      console.log('[Buttplug] No devices currently connected to receive vibration command.');
      return;
    }

    for (const device of devices) {
      try {
        if (ratio > 0) {
          await device.vibrate(ratio);
        } else {
          await device.stop();
        }
      } catch (err) {
        console.error(`[Buttplug] Error sending command to "${device.name}":`, err.message);
      }
    }
  }

  async stopAll() {
    if (!this.client) return;
    try {
      for (const device of this.client.devices) {
        await device.stop().catch(() => {});
      }
      console.log('[Buttplug] Emergency stop issued to all devices.');
    } catch (err) {
      console.error('[Buttplug] Error stopping devices:', err.message);
    }
  }

  async disconnect() {
    this.isShuttingDown = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this.stopAll();
    if (this.client && this.connected) {
      await this.client.disconnect().catch(() => {});
    }
    this.connected = false;
    console.log('[Buttplug] Disconnected.');
  }
}

module.exports = { ButtplugClientManager };
```

- [ ] **Step 2: Commit**

```bash
git add src/buttplug-client.js
git commit -m "feat: implement ButtplugClientManager with auto-reconnect"
```

---

### Task 5: Sinric Pro Client Manager

**Files:**
- Create: `src/sinric-client.js`

- [ ] **Step 1: Implement `src/sinric-client.js`**

Create `src/sinric-client.js` wrapping `SinricPro` and `SinricProDimSwitch` with event dispatchers and state synchronization:

```javascript
const { SinricPro, SinricProDimSwitch } = require('sinricpro');

class SinricClientManager {
  constructor(options = {}) {
    this.appKey = options.appKey;
    this.appSecret = options.appSecret;
    this.deviceId = options.deviceId;
    this.sinricPro = null;
    this.dimSwitch = null;
  }

  init({ onPowerState, onPowerLevel }) {
    if (!this.appKey || !this.appSecret || !this.deviceId) {
      throw new Error('SinricClientManager requires appKey, appSecret, and deviceId');
    }

    this.sinricPro = new SinricPro(this.appKey, this.appSecret);
    this.dimSwitch = new SinricProDimSwitch(this.deviceId);

    if (typeof onPowerState === 'function') {
      this.dimSwitch.onPowerState(async (state) => {
        try {
          return await onPowerState(state);
        } catch (err) {
          console.error('[Sinric Pro] Error handling onPowerState:', err);
          return false;
        }
      });
    }

    if (typeof onPowerLevel === 'function') {
      this.dimSwitch.onPowerLevel(async (level) => {
        try {
          return await onPowerLevel(level);
        } catch (err) {
          console.error('[Sinric Pro] Error handling onPowerLevel:', err);
          return false;
        }
      });
    }

    this.sinricPro.addDevice(this.dimSwitch);
  }

  sendPowerLevelEvent(level) {
    if (this.dimSwitch && typeof this.dimSwitch.sendPowerLevelEvent === 'function') {
      this.dimSwitch.sendPowerLevelEvent(level);
    }
  }

  sendPowerStateEvent(state) {
    if (this.dimSwitch && typeof this.dimSwitch.sendPowerStateEvent === 'function') {
      this.dimSwitch.sendPowerStateEvent(state);
    }
  }

  start() {
    if (!this.sinricPro) {
      throw new Error('SinricClientManager must be initialized before start()');
    }
    this.sinricPro.begin();
    console.log('[Sinric Pro] Listening for Google Home events...');
  }
}

module.exports = { SinricClientManager };
```

- [ ] **Step 2: Commit**

```bash
git add src/sinric-client.js
git commit -m "feat: implement SinricClientManager for Sinric Pro event integration"
```

---

### Task 6: Application Entrypoint & Graceful Teardown

**Files:**
- Create: `src/index.js`

- [ ] **Step 1: Implement `src/index.js`**

Create `src/index.js` orchestrating `StateManager`, `ButtplugClientManager`, and `SinricClientManager` with process signal handlers:

```javascript
require('dotenv').config();
const { StateManager } = require('./state-manager');
const { ButtplugClientManager } = require('./buttplug-client');
const { SinricClientManager } = require('./sinric-client');

const APP_KEY = process.env.SINRIC_APP_KEY;
const APP_SECRET = process.env.SINRIC_APP_SECRET;
const DEVICE_ID = process.env.SINRIC_DEVICE_ID;
const INTIFACE_WS_URL = process.env.INTIFACE_WS_URL || 'ws://127.0.0.1:12345';

if (!APP_KEY || !APP_SECRET || !DEVICE_ID) {
  console.error('[Error] Missing required environment variables (SINRIC_APP_KEY, SINRIC_APP_SECRET, SINRIC_DEVICE_ID).');
  console.error('Please run: npm run setup');
  process.exit(1);
}

const stateManager = new StateManager();
const buttplug = new ButtplugClientManager({ wsUrl: INTIFACE_WS_URL });
const sinric = new SinricClientManager({
  appKey: APP_KEY,
  appSecret: APP_SECRET,
  deviceId: DEVICE_ID
});

async function handlePowerLevel(level) {
  const { powerState, powerLevel, speedRatio } = stateManager.setLevel(level);
  console.log(`[Google Home] Speed set to ${powerLevel}% (ratio: ${speedRatio.toFixed(2)}) | State: ${powerState ? 'ON' : 'OFF'}`);
  await buttplug.setVibration(speedRatio);
  return true;
}

async function handlePowerState(state) {
  const { powerState, powerLevel, speedRatio } = stateManager.setPower(state);
  console.log(`[Google Home] Power turned: ${powerState ? 'ON' : 'OFF'} -> Power Level: ${powerLevel}%`);
  await buttplug.setVibration(speedRatio);

  if (powerState) {
    // Notify Sinric cloud of the restored speed level so Google Home app slider matches
    sinric.sendPowerLevelEvent(powerLevel);
  }
  return true;
}

async function start() {
  console.log('====================================================');
  console.log('  Google Home <-> Buttplug Bridge Starting...       ');
  console.log('====================================================');

  // 1. Connect to Intiface Central
  await buttplug.connect();

  // 2. Initialize Sinric Pro Google Home bindings
  sinric.init({
    onPowerLevel: handlePowerLevel,
    onPowerState: handlePowerState
  });

  // 3. Start Sinric Pro client
  sinric.start();
  console.log('[Bridge] Ready! Commands from Google Home will control connected toys.');
}

async function shutdown(signal) {
  console.log(`\n[Bridge] Received ${signal}. Performing emergency stop and graceful shutdown...`);
  await buttplug.disconnect();
  console.log('[Bridge] Exited cleanly.');
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGHUP', () => shutdown('SIGHUP'));

process.on('uncaughtException', async (err) => {
  console.error('[Bridge Fatal Error]', err);
  await buttplug.stopAll();
  process.exit(1);
});

start().catch(async (err) => {
  console.error('[Bridge Startup Failed]', err);
  await buttplug.stopAll();
  process.exit(1);
});
```

- [ ] **Step 2: Commit**

```bash
git add src/index.js
git commit -m "feat: orchestrate bridge services with signal handlers and emergency stop"
```

---

### Task 7: Direct Hardware Smoke Test Script

**Files:**
- Create: `scripts/test-toy.js`

- [ ] **Step 1: Implement `scripts/test-toy.js`**

Create `scripts/test-toy.js` to allow the user or developer to test Intiface connection and send a 1-second pulse at 20% to verify Bluetooth toy actuator functionality without using Google Home:

```javascript
require('dotenv').config();
const { ButtplugClient, ButtplugNodeWebsocketClientConnector } = require('buttplug');

const WS_URL = process.env.INTIFACE_WS_URL || 'ws://127.0.0.1:12345';

async function testHardware() {
  console.log('==================================================');
  console.log('  Buttplug Hardware Smoke Test                    ');
  console.log('==================================================');
  console.log(`Connecting to Intiface at ${WS_URL}...`);

  const client = new ButtplugClient('SmokeTestClient');
  const connector = new ButtplugNodeWebsocketClientConnector(WS_URL);

  try {
    await client.connect(connector);
    console.log('Connected to Intiface Central!');
  } catch (err) {
    console.error('Failed to connect to Intiface. Is Intiface Central open and server started?');
    console.error(err.message);
    process.exit(1);
  }

  console.log('Scanning for devices (waiting 3 seconds)...');
  await client.startScanning();
  await new Promise(res => setTimeout(res, 3000));
  await client.stopScanning();

  const devices = client.devices;
  console.log(`Found ${devices.length} connected device(s).`);

  if (devices.length === 0) {
    console.log('\nNo toys connected! Please ensure your toy is powered on, Bluetooth is enabled, and it appears in Intiface Central.');
    await client.disconnect();
    return;
  }

  for (const device of devices) {
    console.log(`\nTesting device: "${device.name}"`);
    console.log('Sending 20% vibration pulse for 1 second...');
    await device.vibrate(0.2);
    await new Promise(res => setTimeout(res, 1000));
    await device.stop();
    console.log('Test pulse completed.');
  }

  await client.disconnect();
  console.log('\nHardware smoke test finished successfully!');
}

testHardware().catch(console.error);
```

- [ ] **Step 2: Commit**

```bash
git add scripts/test-toy.js
git commit -m "feat: add hardware smoke test script for Buttplug devices"
```

---

### Task 8: macOS LaunchAgent Background Service Manager

**Files:**
- Create: `scripts/service.js`

- [ ] **Step 1: Implement `scripts/service.js`**

Create `scripts/service.js` to generate, load, check status, and unload a native `launchd` plist at `~/Library/LaunchAgents/com.pilz.google-home-buttplug.plist`:

```javascript
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const SERVICE_NAME = 'com.pilz.google-home-buttplug';
const HOME_DIR = process.env.HOME || '/Users/pilz';
const LAUNCH_AGENTS_DIR = path.join(HOME_DIR, 'Library', 'LaunchAgents');
const PLIST_PATH = path.join(LAUNCH_AGENTS_DIR, `${SERVICE_NAME}.plist`);
const PROJECT_DIR = path.resolve(__dirname, '..');
const LOGS_DIR = path.join(PROJECT_DIR, 'logs');
const STDOUT_LOG = path.join(LOGS_DIR, 'bridge.log');
const STDERR_LOG = path.join(LOGS_DIR, 'bridge.error.log');

const nodePath = process.execPath;
const scriptPath = path.join(PROJECT_DIR, 'src', 'index.js');

function generatePlist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${SERVICE_NAME}</string>
    <key>ProgramArguments</key>
    <array>
        <string>${nodePath}</string>
        <string>${scriptPath}</string>
    </array>
    <key>WorkingDirectory</key>
    <string>${PROJECT_DIR}</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>${STDOUT_LOG}</string>
    <key>StandardErrorPath</key>
    <string>${STDERR_LOG}</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${path.dirname(nodePath)}</string>
    </dict>
</dict>
</plist>
`;
}

const command = process.argv[2] || 'status';

switch (command) {
  case 'install': {
    console.log(`[Service] Installing LaunchAgent: ${SERVICE_NAME}...`);
    if (!fs.existsSync(LAUNCH_AGENTS_DIR)) {
      fs.mkdirSync(LAUNCH_AGENTS_DIR, { recursive: true });
    }
    if (!fs.existsSync(LOGS_DIR)) {
      fs.mkdirSync(LOGS_DIR, { recursive: true });
    }

    // Unload existing if present
    try {
      execSync(`launchctl unload "${PLIST_PATH}" 2>/dev/null`);
    } catch (_) {}

    fs.writeFileSync(PLIST_PATH, generatePlist(), 'utf8');
    console.log(`[Service] Wrote plist to: ${PLIST_PATH}`);

    execSync(`launchctl load "${PLIST_PATH}"`);
    console.log('[Service] Service loaded and started successfully!');
    console.log(`[Service] Logs are streaming to: ${STDOUT_LOG}`);
    break;
  }

  case 'uninstall': {
    console.log(`[Service] Uninstalling LaunchAgent: ${SERVICE_NAME}...`);
    try {
      execSync(`launchctl unload "${PLIST_PATH}" 2>/dev/null`);
      console.log('[Service] Service unloaded.');
    } catch (_) {
      console.log('[Service] Service was not running.');
    }

    if (fs.existsSync(PLIST_PATH)) {
      fs.unlinkSync(PLIST_PATH);
      console.log(`[Service] Removed: ${PLIST_PATH}`);
    }
    console.log('[Service] Uninstallation complete.');
    break;
  }

  case 'status': {
    console.log(`[Service] Checking status for ${SERVICE_NAME}...`);
    try {
      const output = execSync(`launchctl list | grep "${SERVICE_NAME}" || true`, { encoding: 'utf8' });
      if (output.trim()) {
        const parts = output.trim().split(/\s+/);
        const pid = parts[0] === '-' ? 'Not running' : parts[0];
        const lastExit = parts[1];
        console.log(`[Service] Status: ACTIVE | PID: ${pid} | Last Exit Code: ${lastExit}`);
      } else {
        console.log('[Service] Status: INACTIVE (not installed or not loaded)');
      }
    } catch (e) {
      console.error('[Service] Error checking status:', e.message);
    }
    break;
  }

  case 'logs': {
    if (fs.existsSync(STDOUT_LOG)) {
      console.log(`--- Last 20 lines of ${STDOUT_LOG} ---`);
      try {
        console.log(execSync(`tail -n 20 "${STDOUT_LOG}"`, { encoding: 'utf8' }));
      } catch (_) {}
    } else {
      console.log(`No log file found at ${STDOUT_LOG} yet.`);
    }
    break;
  }

  default:
    console.log('Usage: node scripts/service.js [install|uninstall|status|logs]');
}
```

- [ ] **Step 2: Commit**

```bash
git add scripts/service.js
git commit -m "feat: add macOS launchd LaunchAgent service management CLI"
```

---

### Task 9: End-to-End Execution, Verification & Documentation

**Files:**
- Create: `README.md`

- [ ] **Step 1: Run unit tests**

Run: `npm test`
Expected: All tests in `tests/state-manager.test.js` pass.

- [ ] **Step 2: Run setup script**

Run: `npm run setup`
Expected: Connects to Sinric Pro with `f@pilz.foo`, retrieves App Key/Secret, creates `buttplug` switch, writes `.env`.

- [ ] **Step 3: Run hardware smoke test**

Run: `npm run test:toy`
Expected: Verifies connection to Intiface Central.

- [ ] **Step 4: Create comprehensive `README.md`**

Create `README.md` with:
- Project summary and memory footprint (< 25 MB RAM)
- Google Home linking instructions
- Voice command examples ("Hey Google, set buttplug to 40%", "Hey Google, turn on buttplug", "Hey Google, stop")
- Automations / Routines guide
- Service management (`npm run service:install`, `npm run service:status`, etc.)

- [ ] **Step 5: Commit documentation and complete verification**

```bash
git add README.md
git commit -m "docs: add complete setup and usage guide"
```
