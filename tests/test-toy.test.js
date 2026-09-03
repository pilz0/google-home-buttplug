const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { DeviceOutput } = require('buttplug');
const { testHardware } = require('../scripts/test-toy.js');

describe('test-toy hardware smoke test script', () => {
  let loggedMessages = [];
  let loggedErrors = [];

  const mockLogger = {
    log: (...args) => loggedMessages.push(args.join(' ')),
    error: (...args) => loggedErrors.push(args.join(' ')),
    warn: (...args) => loggedMessages.push(args.join(' '))
  };

  beforeEach(() => {
    loggedMessages = [];
    loggedErrors = [];
  });

  describe('Successful run with devices', () => {
    it('should connect, scan, dispatch runOutput(0.2) to Map devices, stop, and disconnect', async () => {
      const calls = {
        connect: [],
        startScanning: 0,
        stopScanning: 0,
        disconnect: 0,
        device1RunOutput: [],
        device1Stop: 0,
        device2RunOutput: [],
        device2Stop: 0
      };

      const dev1 = {
        name: 'Lovense Hush',
        runOutput: async (cmd) => calls.device1RunOutput.push(cmd),
        stop: async () => { calls.device1Stop++; }
      };

      const dev2 = {
        name: 'Lovense Domi',
        runOutput: async (cmd) => calls.device2RunOutput.push(cmd),
        stop: async () => { calls.device2Stop++; }
      };

      const mockClient = {
        devices: new Map([[0, dev1], [1, dev2]]),
        connect: async (connector) => {
          calls.connect.push(connector);
        },
        startScanning: async () => {
          calls.startScanning++;
        },
        stopScanning: async () => {
          calls.stopScanning++;
        },
        disconnect: async () => {
          calls.disconnect++;
        }
      };

      const mockConnector = { url: 'ws://127.0.0.1:12345' };

      const result = await testHardware({
        client: mockClient,
        connector: mockConnector,
        scanDurationMs: 5,
        pulseDurationMs: 5,
        logger: mockLogger
      });

      assert.equal(result.success, true);
      assert.equal(result.devices.length, 2);
      assert.equal(calls.connect.length, 1);
      assert.equal(calls.connect[0], mockConnector);
      assert.equal(calls.startScanning, 1);
      assert.equal(calls.stopScanning, 1);

      // dev1 vibration and stop
      assert.equal(calls.device1RunOutput.length, 1);
      assert.equal(calls.device1RunOutput[0]._value._percent, 0.2);
      assert.equal(calls.device1Stop, 1);

      // dev2 vibration and stop
      assert.equal(calls.device2RunOutput.length, 1);
      assert.equal(calls.device2RunOutput[0]._value._percent, 0.2);
      assert.equal(calls.device2Stop, 1);

      // client disconnected
      assert.equal(calls.disconnect, 1);

      // verify logs
      const combinedLogs = loggedMessages.join('\n');
      assert.match(combinedLogs, /Connected to Intiface Central!/);
      assert.match(combinedLogs, /Found 2 connected device\(s\)/);
      assert.match(combinedLogs, /Testing device: "Lovense Hush"/);
      assert.match(combinedLogs, /Testing device: "Lovense Domi"/);
      assert.match(combinedLogs, /Hardware smoke test finished successfully!/);
    });

    it('should support legacy vibrate(0.2) fallback for Array devices', async () => {
      const calls = {
        vibrate: [],
        stop: 0,
        disconnect: 0
      };

      const dev = {
        name: 'Legacy Toy',
        vibrate: async (speed) => calls.vibrate.push(speed),
        stop: async () => { calls.stop++; }
      };

      const mockClient = {
        devices: [dev],
        connect: async () => {},
        startScanning: async () => {},
        stopScanning: async () => {},
        disconnect: async () => { calls.disconnect++; }
      };

      const result = await testHardware({
        client: mockClient,
        connector: {},
        scanDurationMs: 1,
        pulseDurationMs: 1,
        logger: mockLogger
      });

      assert.equal(result.success, true);
      assert.deepEqual(calls.vibrate, [0.2]);
      assert.equal(calls.stop, 1);
      assert.equal(calls.disconnect, 1);
    });
  });

  describe('Run with no devices', () => {
    it('should scan, log helpful guidance, disconnect cleanly, and return with 0 devices', async () => {
      const calls = {
        startScanning: 0,
        stopScanning: 0,
        disconnect: 0
      };

      const mockClient = {
        devices: new Map(),
        connect: async () => {},
        startScanning: async () => { calls.startScanning++; },
        stopScanning: async () => { calls.stopScanning++; },
        disconnect: async () => { calls.disconnect++; }
      };

      const result = await testHardware({
        client: mockClient,
        connector: {},
        scanDurationMs: 1,
        logger: mockLogger
      });

      assert.equal(result.success, true);
      assert.deepEqual(result.devices, []);
      assert.equal(calls.startScanning, 1);
      assert.equal(calls.stopScanning, 1);
      assert.equal(calls.disconnect, 1);

      const combinedLogs = loggedMessages.join('\n');
      assert.match(combinedLogs, /No toys connected! Please ensure your toy is powered on, Bluetooth is enabled, and it appears in Intiface Central\./);
    });

    it('should handle client.devices being undefined or non-array/non-map defensively', async () => {
      const calls = { disconnect: 0 };
      const mockClient = {
        devices: null,
        connect: async () => {},
        startScanning: async () => {},
        stopScanning: async () => {},
        disconnect: async () => { calls.disconnect++; }
      };

      const result = await testHardware({
        client: mockClient,
        connector: {},
        scanDurationMs: 1,
        logger: mockLogger
      });

      assert.equal(result.success, true);
      assert.deepEqual(result.devices, []);
      assert.equal(calls.disconnect, 1);
    });
  });

  describe('Connection failure handling', () => {
    it('should log helpful error message and return failure object when connection fails', async () => {
      const mockClient = {
        connect: async () => {
          throw new Error('ECONNREFUSED 127.0.0.1:12345');
        }
      };

      const result = await testHardware({
        client: mockClient,
        connector: {},
        logger: mockLogger
      });

      assert.equal(result.success, false);
      assert.equal(result.error.message, 'ECONNREFUSED 127.0.0.1:12345');

      const combinedErrors = loggedErrors.join('\n');
      assert.match(combinedErrors, /Failed to connect to Intiface\. Is Intiface Central open and server started\?/);
      assert.match(combinedErrors, /ECONNREFUSED 127\.0\.0\.1:12345/);
    });

    it('should rethrow error when throwOnError is true', async () => {
      const mockClient = {
        connect: async () => {
          throw new Error('Connection failed');
        }
      };

      await assert.rejects(
        async () => {
          await testHardware({
            client: mockClient,
            connector: {},
            throwOnError: true,
            logger: mockLogger
          });
        },
        {
          name: 'Error',
          message: 'Connection failed'
        }
      );
    });

    it('should invoke exitHandler when exitOnError is true', async () => {
      let exitCode = null;
      const mockClient = {
        connect: async () => {
          throw new Error('Exit test connection error');
        }
      };

      await testHardware({
        client: mockClient,
        connector: {},
        exitOnError: true,
        exitHandler: (code) => { exitCode = code; },
        logger: mockLogger
      });

      assert.equal(exitCode, 1);
    });

    it('should catch error during scanning, stop devices, disconnect, and return failure object', async () => {
      let disconnected = false;
      const mockClient = {
        connect: async () => {},
        startScanning: async () => {
          throw new Error('Scanning failed catastrophically');
        },
        disconnect: async () => { disconnected = true; }
      };

      const result = await testHardware({
        client: mockClient,
        connector: {},
        logger: mockLogger
      });

      assert.equal(result.success, false);
      assert.equal(result.error.message, 'Scanning failed catastrophically');
      assert.equal(disconnected, true);
      const combinedErrors = loggedErrors.join('\n');
      assert.match(combinedErrors, /Error during hardware test execution:/);
    });

    it('should catch error during device vibration, ensure device is stopped, and disconnect', async () => {
      let devStopCount = 0;
      let disconnected = false;
      const mockDev = {
        name: 'Faulty Toy',
        runOutput: async () => {
          throw new Error('Device actuator blown');
        },
        stop: async () => { devStopCount++; }
      };

      const mockClient = {
        devices: [mockDev],
        connect: async () => {},
        startScanning: async () => {},
        stopScanning: async () => {},
        disconnect: async () => { disconnected = true; }
      };

      const result = await testHardware({
        client: mockClient,
        connector: {},
        scanDurationMs: 1,
        pulseDurationMs: 1,
        logger: mockLogger
      });

      assert.equal(result.success, false);
      assert.equal(result.error.message, 'Device actuator blown');
      assert.ok(devStopCount >= 1, 'Device stop should be called');
      assert.equal(disconnected, true);
    });
  });

  describe('Default instantiation', () => {
    it('should instantiate ButtplugClient and connector with INTIFACE_WS_URL default or env', async () => {
      let createdClientName = null;
      let createdConnectorUrl = null;

      class MockButtplugClient {
        constructor(name) {
          createdClientName = name;
          this.devices = new Map();
        }
        async connect(connector) {
          createdConnectorUrl = connector.url;
        }
        async startScanning() {}
        async stopScanning() {}
        async disconnect() {}
      }

      class MockConnector {
        constructor(url) {
          this.url = url;
        }
      }

      const result = await testHardware({
        ClientClass: MockButtplugClient,
        ConnectorClass: MockConnector,
        wsUrl: 'ws://test-server:9999',
        scanDurationMs: 1,
        logger: mockLogger
      });

      assert.equal(result.success, true);
      assert.equal(createdClientName, 'SmokeTestClient');
      assert.equal(createdConnectorUrl, 'ws://test-server:9999');
    });
  });

  describe('Direct Execution CLI (require.main === module)', () => {
    it('should exit with code 1 and log helpful error when executed directly with unreachable Intiface URL', async () => {
      const { execFile } = require('node:child_process');
      const path = require('node:path');

      const scriptPath = path.resolve(__dirname, '../scripts/test-toy.js');
      const procResult = await new Promise((resolve) => {
        execFile(
          process.execPath,
          [scriptPath],
          {
            env: {
              ...process.env,
              INTIFACE_WS_URL: 'ws://127.0.0.1:59999'
            }
          },
          (error, stdout, stderr) => {
            resolve({ error, stdout, stderr });
          }
        );
      });

      assert.notEqual(procResult.error, null);
      assert.equal(procResult.error.code, 1);
      const combined = procResult.stdout + procResult.stderr;
      assert.match(combined, /Failed to connect to Intiface\. Is Intiface Central open and server started\?/);
    });
  });
});

