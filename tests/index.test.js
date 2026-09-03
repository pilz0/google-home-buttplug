const { describe, it, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const bridge = require('../src/index.js');
const { StateManager } = require('../src/state-manager.js');

describe('Application Entrypoint (src/index.js)', () => {
  let originalEnv;
  let originalStateManager;
  let originalButtplug;
  let originalSinric;

  beforeEach(() => {
    originalEnv = { ...process.env };
    originalStateManager = bridge.stateManager;
    originalButtplug = bridge.buttplug;
    originalSinric = bridge.sinric;
    bridge._setIsShuttingDown(false);
  });

  afterEach(() => {
    process.env = originalEnv;
    bridge.stateManager = originalStateManager;
    bridge.buttplug = originalButtplug;
    bridge.sinric = originalSinric;
    bridge._setIsShuttingDown(false);
  });

  describe('Exports', () => {
    it('should export all required managers, handlers, and lifecycle functions', () => {
      assert.ok(bridge.stateManager, 'stateManager should be exported');
      assert.ok(bridge.buttplug, 'buttplug should be exported');
      assert.ok(bridge.sinric, 'sinric should be exported');
      assert.equal(typeof bridge.handlePowerLevel, 'function');
      assert.equal(typeof bridge.handlePowerState, 'function');
      assert.equal(typeof bridge.start, 'function');
      assert.equal(typeof bridge.shutdown, 'function');
      assert.equal(typeof bridge.checkEnv, 'function');
      assert.equal(typeof bridge.emergencyStop, 'function');
      assert.equal(typeof bridge.registerProcessHandlers, 'function');
    });
  });

  describe('Environment Validation (checkEnv)', () => {
    it('should return true when all required environment variables are present', () => {
      process.env.SINRIC_APP_KEY = 'test-key';
      process.env.SINRIC_APP_SECRET = 'test-secret';
      process.env.SINRIC_DEVICE_ID = 'test-device';

      const isValid = bridge.checkEnv(false);
      assert.equal(isValid, true);
    });

    it('should return false when SINRIC_APP_KEY is missing', () => {
      delete process.env.SINRIC_APP_KEY;
      process.env.SINRIC_APP_SECRET = 'test-secret';
      process.env.SINRIC_DEVICE_ID = 'test-device';

      const isValid = bridge.checkEnv(false);
      assert.equal(isValid, false);
    });

    it('should return false when SINRIC_APP_SECRET is missing', () => {
      process.env.SINRIC_APP_KEY = 'test-key';
      delete process.env.SINRIC_APP_SECRET;
      process.env.SINRIC_DEVICE_ID = 'test-device';

      const isValid = bridge.checkEnv(false);
      assert.equal(isValid, false);
    });

    it('should return false when SINRIC_DEVICE_ID is missing', () => {
      process.env.SINRIC_APP_KEY = 'test-key';
      process.env.SINRIC_APP_SECRET = 'test-secret';
      delete process.env.SINRIC_DEVICE_ID;

      const isValid = bridge.checkEnv(false);
      assert.equal(isValid, false);
    });

    it('should exit with code 1 and error message when executed directly with missing env vars', () => {
      const scriptPath = path.resolve(__dirname, '../src/index.js');
      const result = spawnSync(process.execPath, [scriptPath], {
        cwd: '/tmp',
        env: {
          PATH: process.env.PATH,
          DOTENV_CONFIG_PATH: '/tmp/.nonexistent-env'
        },
        encoding: 'utf8',
        timeout: 5000
      });

      assert.equal(result.status, 1);
      assert.ok(
        result.stderr.includes('Missing required environment variables'),
        `Expected stderr to include missing env error, got: ${result.stderr}`
      );
      assert.ok(
        result.stderr.includes('npm run setup'),
        `Expected stderr to recommend setup, got: ${result.stderr}`
      );
    });
  });

  describe('handlePowerLevel', () => {
    it('should update stateManager, call buttplug.setVibration, and return true', async () => {
      const sm = new StateManager();
      const vibrationCalls = [];
      const mockButtplug = {
        setVibration: async (ratio) => {
          vibrationCalls.push(ratio);
        }
      };

      bridge.stateManager = sm;
      bridge.buttplug = mockButtplug;

      const res = await bridge.handlePowerLevel(60);

      assert.equal(res, true);
      assert.equal(sm.getState().powerLevel, 60);
      assert.equal(sm.getState().powerState, true);
      assert.deepEqual(vibrationCalls, [0.6]);
    });

    it('should handle level 0 to turn off vibration and update state', async () => {
      const sm = new StateManager();
      sm.setLevel(80);
      const vibrationCalls = [];
      const mockButtplug = {
        setVibration: async (ratio) => {
          vibrationCalls.push(ratio);
        }
      };

      bridge.stateManager = sm;
      bridge.buttplug = mockButtplug;

      const res = await bridge.handlePowerLevel(0);

      assert.equal(res, true);
      assert.equal(sm.getState().powerLevel, 0);
      assert.equal(sm.getState().powerState, false);
      assert.equal(sm.getState().lastNonZeroLevel, 80);
      assert.deepEqual(vibrationCalls, [0]);
    });
  });

  describe('handlePowerState', () => {
    it('should update state to ON, set vibration, sync level with Sinric cloud, and return true', async () => {
      const sm = new StateManager();
      sm.setLevel(45);
      sm.setPower(false); // Turn off, preserving 45 as lastNonZeroLevel

      const vibrationCalls = [];
      const powerLevelEvents = [];

      bridge.stateManager = sm;
      bridge.buttplug = {
        setVibration: async (ratio) => {
          vibrationCalls.push(ratio);
        }
      };
      bridge.sinric = {
        sendPowerLevelEvent: (level) => {
          powerLevelEvents.push(level);
        }
      };

      const res = await bridge.handlePowerState(true);

      assert.equal(res, true);
      assert.equal(sm.getState().powerState, true);
      assert.equal(sm.getState().powerLevel, 45);
      assert.deepEqual(vibrationCalls, [0.45]);
      assert.deepEqual(powerLevelEvents, [45]);
    });

    it('should update state to OFF, set vibration to 0, and not send power level event to Sinric', async () => {
      const sm = new StateManager();
      sm.setLevel(70);

      const vibrationCalls = [];
      const powerLevelEvents = [];

      bridge.stateManager = sm;
      bridge.buttplug = {
        setVibration: async (ratio) => {
          vibrationCalls.push(ratio);
        }
      };
      bridge.sinric = {
        sendPowerLevelEvent: (level) => {
          powerLevelEvents.push(level);
        }
      };

      const res = await bridge.handlePowerState(false);

      assert.equal(res, true);
      assert.equal(sm.getState().powerState, false);
      assert.equal(sm.getState().powerLevel, 0);
      assert.deepEqual(vibrationCalls, [0]);
      assert.equal(powerLevelEvents.length, 0);
    });
  });

  describe('start', () => {
    it('should connect buttplug, initialize sinric with handlers, and start sinric', async () => {
      let buttplugConnected = false;
      let sinricStarted = false;
      let initOptions = null;

      bridge.buttplug = {
        connect: async () => {
          buttplugConnected = true;
        }
      };
      bridge.sinric = {
        init: (opts) => {
          initOptions = opts;
        },
        start: () => {
          sinricStarted = true;
        }
      };

      await bridge.start();

      assert.equal(buttplugConnected, true);
      assert.equal(sinricStarted, true);
      assert.ok(initOptions, 'sinric.init should have been called with options');
      assert.equal(typeof initOptions.onPowerLevel, 'function');
      assert.equal(typeof initOptions.onPowerState, 'function');
    });
  });

  describe('shutdown (graceful teardown)', () => {
    it('should disconnect buttplug and stop sinric cleanly', async () => {
      let buttplugDisconnected = false;
      let sinricStopped = false;

      bridge.buttplug = {
        disconnect: async () => {
          buttplugDisconnected = true;
        }
      };
      bridge.sinric = {
        stop: async () => {
          sinricStopped = true;
        }
      };

      await bridge.shutdown('SIGTERM', false);

      assert.equal(buttplugDisconnected, true);
      assert.equal(sinricStopped, true);
      assert.equal(bridge._getIsShuttingDown(), true);
    });

    it('should prevent duplicate teardowns with guard flag', async () => {
      let disconnectCount = 0;
      let stopCount = 0;

      bridge.buttplug = {
        disconnect: async () => {
          disconnectCount++;
        }
      };
      bridge.sinric = {
        stop: async () => {
          stopCount++;
        }
      };

      await bridge.shutdown('SIGINT', false);
      await bridge.shutdown('SIGINT', false);
      await bridge.shutdown('SIGTERM', false);

      assert.equal(disconnectCount, 1);
      assert.equal(stopCount, 1);
    });

    it('should handle errors in buttplug.disconnect or sinric.stop gracefully', async () => {
      bridge.buttplug = {
        disconnect: async () => {
          throw new Error('Buttplug disconnect fail');
        }
      };
      bridge.sinric = {
        stop: async () => {
          throw new Error('Sinric stop fail');
        }
      };

      // Should not throw
      await assert.doesNotReject(async () => {
        await bridge.shutdown('SIGTERM', false);
      });
      assert.equal(bridge._getIsShuttingDown(), true);
    });
  });

  describe('emergencyStop', () => {
    it('should call buttplug.stopAll and not throw when exit is false', async () => {
      let stopAllCalled = false;
      bridge.buttplug = {
        stopAll: async () => {
          stopAllCalled = true;
        }
      };

      await bridge.emergencyStop(new Error('Fatal boom'), false);
      assert.equal(stopAllCalled, true);
    });

    it('should handle errors in buttplug.stopAll gracefully', async () => {
      bridge.buttplug = {
        stopAll: async () => {
          throw new Error('Stop all fail');
        }
      };

      await assert.doesNotReject(async () => {
        await bridge.emergencyStop(new Error('Fatal boom'), false);
      });
    });
  });

  describe('registerProcessHandlers', () => {
    it('should register listeners for SIGINT, SIGTERM, SIGHUP, uncaughtException, and unhandledRejection', () => {
      const addedListeners = [];
      const origProcessOn = process.on;

      process.on = (event, handler) => {
        addedListeners.push(event);
        return process;
      };

      try {
        bridge.registerProcessHandlers();
        assert.ok(addedListeners.includes('SIGINT'), 'should register SIGINT');
        assert.ok(addedListeners.includes('SIGTERM'), 'should register SIGTERM');
        assert.ok(addedListeners.includes('SIGHUP'), 'should register SIGHUP');
        assert.ok(addedListeners.includes('uncaughtException'), 'should register uncaughtException');
        assert.ok(addedListeners.includes('unhandledRejection'), 'should register unhandledRejection');
      } finally {
        process.on = origProcessOn;
      }
    });
  });
});
