require('dotenv').config();
const { ButtplugClient, ButtplugNodeWebsocketClientConnector, DeviceOutput } = require('buttplug');

const DEFAULT_WS_URL = process.env.INTIFACE_WS_URL || 'ws://127.0.0.1:12345';

async function testHardware(options = {}) {
  const logger = options.logger || console;
  const wsUrl = options.wsUrl || process.env.INTIFACE_WS_URL || DEFAULT_WS_URL;
  const ClientClass = options.ClientClass || ButtplugClient;
  const ConnectorClass = options.ConnectorClass || ButtplugNodeWebsocketClientConnector;
  const scanDurationMs = options.scanDurationMs !== undefined ? options.scanDurationMs : 3000;
  const pulseDurationMs = options.pulseDurationMs !== undefined ? options.pulseDurationMs : 1000;
  const throwOnError = options.throwOnError || false;
  const exitOnError = options.exitOnError || false;
  const exitHandler = options.exitHandler || process.exit;

  logger.log('==================================================');
  logger.log('  Buttplug Hardware Smoke Test                    ');
  logger.log('==================================================');
  logger.log(`Connecting to Intiface at ${wsUrl}...`);

  const client = options.client || new ClientClass('SmokeTestClient');
  const connector = options.connector || new ConnectorClass(wsUrl);

  try {
    await client.connect(connector);
    logger.log('Connected to Intiface Central!');
  } catch (err) {
    logger.error('Failed to connect to Intiface. Is Intiface Central open and server started?');
    logger.error(err.message || String(err));
    if (throwOnError) {
      throw err;
    }
    if (exitOnError) {
      exitHandler(1);
      return { success: false, error: err, devices: [] };
    }
    return { success: false, error: err, devices: [] };
  }

  let devices = [];
  try {
    logger.log(`Scanning for devices (waiting ${scanDurationMs / 1000}s)...`);
    if (typeof client.startScanning === 'function') {
      await client.startScanning();
    }
    if (scanDurationMs > 0) {
      await new Promise(resolve => setTimeout(resolve, scanDurationMs));
    }
    if (typeof client.stopScanning === 'function') {
      await client.stopScanning();
    }

    devices = client.devices instanceof Map
      ? Array.from(client.devices.values())
      : (Array.isArray(client.devices) ? client.devices : []);

    logger.log(`Found ${devices.length} connected device(s).`);

    if (devices.length === 0) {
      logger.log('\nNo toys connected! Please ensure your toy is powered on, Bluetooth is enabled, and it appears in Intiface Central.');
      return { success: true, devices: [] };
    }

    for (const device of devices) {
      logger.log(`\nTesting device: "${device.name}"`);
      logger.log(`Sending 20% vibration pulse for ${pulseDurationMs / 1000}s...`);
      try {
        if (typeof device.runOutput === 'function' && DeviceOutput?.Vibrate?.percent) {
          await device.runOutput(DeviceOutput.Vibrate.percent(0.2));
        } else if (typeof device.vibrate === 'function') {
          await device.vibrate(0.2);
        }
        if (pulseDurationMs > 0) {
          await new Promise(resolve => setTimeout(resolve, pulseDurationMs));
        }
      } finally {
        if (typeof device.stop === 'function') {
          await device.stop().catch(() => {});
        }
      }
      logger.log('Test pulse completed.');
    }

    logger.log('\nHardware smoke test finished successfully!');
    return { success: true, devices };
  } catch (err) {
    logger.error('Error during hardware test execution:', err.message || String(err));
    // Ensure all discovered devices are commanded to stop
    await Promise.allSettled(devices.map(d => (typeof d?.stop === 'function' ? d.stop() : Promise.resolve())));
    if (throwOnError) {
      throw err;
    }
    if (exitOnError) {
      exitHandler(1);
      return { success: false, error: err, devices };
    }
    return { success: false, error: err, devices };
  } finally {
    if (typeof client.disconnect === 'function') {
      await client.disconnect().catch(() => {});
    }
  }
}

if (require.main === module) {
  testHardware({ exitOnError: true }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { testHardware };
