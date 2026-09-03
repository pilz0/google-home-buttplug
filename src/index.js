require('dotenv').config();
const { StateManager } = require('./state-manager');
const { ButtplugClientManager } = require('./buttplug-client');
const { SinricClientManager } = require('./sinric-client');

const APP_KEY = process.env.SINRIC_APP_KEY;
const APP_SECRET = process.env.SINRIC_APP_SECRET;
const DEVICE_ID = process.env.SINRIC_DEVICE_ID;
const INTIFACE_WS_URL = process.env.INTIFACE_WS_URL || 'ws://127.0.0.1:12345';

function checkEnv(exitOnError = (require.main === module)) {
  const missing = [];
  if (!process.env.SINRIC_APP_KEY) missing.push('SINRIC_APP_KEY');
  if (!process.env.SINRIC_APP_SECRET) missing.push('SINRIC_APP_SECRET');
  if (!process.env.SINRIC_DEVICE_ID) missing.push('SINRIC_DEVICE_ID');

  if (missing.length > 0) {
    console.error('[Error] Missing required environment variables (SINRIC_APP_KEY, SINRIC_APP_SECRET, SINRIC_DEVICE_ID).');
    console.error('Please run: npm run setup');
    if (exitOnError) {
      process.exit(1);
    }
    return false;
  }
  return true;
}

const stateManager = new StateManager();
const buttplug = new ButtplugClientManager({ wsUrl: INTIFACE_WS_URL });
const sinric = new SinricClientManager({
  appKey: APP_KEY,
  appSecret: APP_SECRET,
  deviceId: DEVICE_ID
});

let isShuttingDown = false;

async function handlePowerLevel(level) {
  const sm = bridge.stateManager || stateManager;
  const bp = bridge.buttplug || buttplug;

  const { powerState, powerLevel, speedRatio } = sm.setLevel(level);
  console.log(`[Google Home] Speed set to ${powerLevel}% (ratio: ${speedRatio.toFixed(2)}) | State: ${powerState ? 'ON' : 'OFF'}`);
  await bp.setVibration(speedRatio);
  return true;
}

async function handlePowerState(state) {
  const sm = bridge.stateManager || stateManager;
  const bp = bridge.buttplug || buttplug;
  const sc = bridge.sinric || sinric;

  const { powerState, powerLevel, speedRatio } = sm.setPower(state);
  console.log(`[Google Home] Power turned: ${powerState ? 'ON' : 'OFF'} -> Power Level: ${powerLevel}%`);
  await bp.setVibration(speedRatio);

  if (powerState) {
    // Notify Sinric cloud of the restored speed level so Google Home app slider matches
    sc.sendPowerLevelEvent(powerLevel);
  }
  return true;
}

async function start() {
  console.log('====================================================');
  console.log('  Google Home <-> Buttplug Bridge Starting...       ');
  console.log('====================================================');

  const bp = bridge.buttplug || buttplug;
  const sc = bridge.sinric || sinric;

  // 1. Connect to Intiface Central
  await bp.connect();

  // 2. Initialize Sinric Pro Google Home bindings
  sc.init({
    onPowerLevel: bridge.handlePowerLevel || handlePowerLevel,
    onPowerState: bridge.handlePowerState || handlePowerState
  });

  // 3. Start Sinric Pro client
  sc.start();
  console.log('[Bridge] Ready! Commands from Google Home will control connected toys.');
}

async function shutdown(signal = 'SIGTERM', exit = (require.main === module)) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`\n[Bridge] Received ${signal}. Performing emergency stop and graceful shutdown...`);

  const bp = bridge.buttplug || buttplug;
  const sc = bridge.sinric || sinric;

  try {
    await bp.disconnect();
  } catch (err) {
    console.error('[Bridge] Error disconnecting Buttplug:', err.message || err);
  }

  try {
    await sc.stop();
  } catch (err) {
    console.error('[Bridge] Error stopping Sinric:', err.message || err);
  }

  console.log('[Bridge] Exited cleanly.');
  if (exit) {
    process.exit(0);
  }
}

async function emergencyStop(err, exit = (require.main === module)) {
  console.error('[Bridge Fatal Error]', err);
  const bp = bridge.buttplug || buttplug;
  try {
    await bp.stopAll();
  } catch (stopErr) {
    console.error('[Bridge] Error during emergency stop:', stopErr.message || stopErr);
  }
  if (exit) {
    process.exit(1);
  }
}

function registerProcessHandlers() {
  process.on('SIGINT', () => {
    if (isShuttingDown) {
      console.warn('\n[Bridge] Force exiting on second SIGINT...');
      process.exit(1);
    }
    shutdown('SIGINT');
  });
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGHUP', () => shutdown('SIGHUP'));

  process.on('uncaughtException', (err) => emergencyStop(err));
  process.on('unhandledRejection', (err) => emergencyStop(err));
}

const bridge = {
  stateManager,
  buttplug,
  sinric,
  handlePowerLevel,
  handlePowerState,
  start,
  shutdown,
  emergencyStop,
  checkEnv,
  registerProcessHandlers,
  _setIsShuttingDown: (val) => { isShuttingDown = val; },
  _getIsShuttingDown: () => isShuttingDown
};

if (require.main === module) {
  checkEnv(true);
  registerProcessHandlers();
  start().catch((err) => {
    console.error('[Bridge Startup Failed]', err);
    emergencyStop(err, true);
  });
}

module.exports = bridge;
