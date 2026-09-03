const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { SinricPro, SinricProDimSwitch } = require('sinricpro');
const { SinricClientManager } = require('../src/sinric-client.js');

describe('SinricClientManager', () => {
  describe('Instantiation', () => {
    it('should initialize with default null properties when no options provided', () => {
      const manager = new SinricClientManager();
      assert.equal(manager.appKey, undefined);
      assert.equal(manager.appSecret, undefined);
      assert.equal(manager.deviceId, undefined);
      assert.equal(manager.sinricPro, null);
      assert.equal(manager.dimSwitch, null);
    });

    it('should store credentials and options', () => {
      const manager = new SinricClientManager({
        appKey: 'test-app-key',
        appSecret: 'test-app-secret',
        deviceId: '5f8d9b1c7a8b9c0d1e2f3a4b'
      });
      assert.equal(manager.appKey, 'test-app-key');
      assert.equal(manager.appSecret, 'test-app-secret');
      assert.equal(manager.deviceId, '5f8d9b1c7a8b9c0d1e2f3a4b');
      assert.equal(manager.sinricPro, null);
      assert.equal(manager.dimSwitch, null);
    });
  });

  describe('Validation on init()', () => {
    it('should throw if appKey is missing', () => {
      const manager = new SinricClientManager({
        appSecret: 'secret',
        deviceId: '5f8d9b1c7a8b9c0d1e2f3a4b'
      });
      assert.throws(
        () => manager.init(),
        /SinricClientManager requires appKey, appSecret, and deviceId/
      );
    });

    it('should throw if appSecret is missing', () => {
      const manager = new SinricClientManager({
        appKey: 'key',
        deviceId: '5f8d9b1c7a8b9c0d1e2f3a4b'
      });
      assert.throws(
        () => manager.init(),
        /SinricClientManager requires appKey, appSecret, and deviceId/
      );
    });

    it('should throw if deviceId is missing', () => {
      const manager = new SinricClientManager({
        appKey: 'key',
        appSecret: 'secret'
      });
      assert.throws(
        () => manager.init(),
        /SinricClientManager requires appKey, appSecret, and deviceId/
      );
    });
  });

  describe('Device registration and callbacks in init()', () => {
    function createMocks() {
      let registeredDevice = null;
      let powerStateCb = null;
      let powerLevelCb = null;
      const mockCalls = {
        add: 0,
        addDevice: 0,
        begin: [],
        stop: 0
      };

      class MockDimSwitch {
        constructor(deviceId) {
          this.deviceId = deviceId;
          this.events = [];
        }
        onPowerState(cb) {
          powerStateCb = cb;
        }
        onPowerLevel(cb) {
          powerLevelCb = cb;
        }
        sendPowerLevelEvent(level) {
          this.events.push({ type: 'level', level });
          return true;
        }
        sendPowerStateEvent(state) {
          this.events.push({ type: 'state', state });
          return true;
        }
      }

      class MockSinricPro {
        constructor(appKey, appSecret) {
          this.appKey = appKey;
          this.appSecret = appSecret;
        }
        add(device) {
          mockCalls.add++;
          registeredDevice = device;
        }
        begin(config) {
          mockCalls.begin.push(config);
        }
        stop() {
          mockCalls.stop++;
        }
      }

      return {
        MockSinricPro,
        MockDimSwitch,
        mockCalls,
        getRegisteredDevice: () => registeredDevice,
        triggerPowerState: (...args) => powerStateCb && powerStateCb(...args),
        triggerPowerLevel: (...args) => powerLevelCb && powerLevelCb(...args)
      };
    }

    it('should instantiate SinricPro and DimSwitch and register via sinricPro.add', () => {
      const mocks = createMocks();
      const manager = new SinricClientManager({
        appKey: 'key1',
        appSecret: 'secret1',
        deviceId: 'dev1',
        SinricPro: mocks.MockSinricPro,
        SinricProDimSwitch: mocks.MockDimSwitch
      });

      manager.init();

      assert.ok(manager.sinricPro instanceof mocks.MockSinricPro);
      assert.ok(manager.dimSwitch instanceof mocks.MockDimSwitch);
      assert.equal(manager.sinricPro.appKey, 'key1');
      assert.equal(manager.sinricPro.appSecret, 'secret1');
      assert.equal(manager.dimSwitch.deviceId, 'dev1');
      assert.equal(mocks.mockCalls.add, 1);
      assert.equal(mocks.getRegisteredDevice(), manager.dimSwitch);
    });

    it('should fallback to sinricPro.addDevice if add is not available', () => {
      const mocks = createMocks();
      delete mocks.MockSinricPro.prototype.add;
      mocks.MockSinricPro.prototype.addDevice = function (dev) {
        mocks.mockCalls.addDevice++;
      };

      const manager = new SinricClientManager({
        appKey: 'key1',
        appSecret: 'secret1',
        deviceId: 'dev1',
        SinricPro: mocks.MockSinricPro,
        SinricProDimSwitch: mocks.MockDimSwitch
      });

      manager.init();
      assert.equal(mocks.mockCalls.addDevice, 1);
    });

    it('should invoke onPowerState handler with boolean state (supports single and double arg)', async () => {
      const mocks = createMocks();
      const manager = new SinricClientManager({
        appKey: 'key1',
        appSecret: 'secret1',
        deviceId: 'dev1',
        SinricPro: mocks.MockSinricPro,
        SinricProDimSwitch: mocks.MockDimSwitch
      });

      const stateCalls = [];
      manager.init({
        onPowerState: async (state) => {
          stateCalls.push(state);
          return true;
        }
      });

      // SDK style: (deviceId, state)
      const res1 = await mocks.triggerPowerState('dev1', true);
      assert.equal(res1, true);
      assert.deepEqual(stateCalls, [true]);

      // Direct style: (state)
      const res2 = await mocks.triggerPowerState(false);
      assert.equal(res2, true);
      assert.deepEqual(stateCalls, [true, false]);
    });

    it('should catch error in onPowerState handler and return false', async () => {
      const mocks = createMocks();
      const manager = new SinricClientManager({
        appKey: 'key1',
        appSecret: 'secret1',
        deviceId: 'dev1',
        SinricPro: mocks.MockSinricPro,
        SinricProDimSwitch: mocks.MockDimSwitch
      });

      manager.init({
        onPowerState: async () => {
          throw new Error('Power state error');
        }
      });

      const res = await mocks.triggerPowerState('dev1', true);
      assert.equal(res, false);
    });

    it('should invoke onPowerLevel handler with numeric level (supports single and double arg)', async () => {
      const mocks = createMocks();
      const manager = new SinricClientManager({
        appKey: 'key1',
        appSecret: 'secret1',
        deviceId: 'dev1',
        SinricPro: mocks.MockSinricPro,
        SinricProDimSwitch: mocks.MockDimSwitch
      });

      const levelCalls = [];
      manager.init({
        onPowerLevel: async (level) => {
          levelCalls.push(level);
          return true;
        }
      });

      // SDK style: (deviceId, level)
      const res1 = await mocks.triggerPowerLevel('dev1', 42);
      assert.equal(res1, true);
      assert.deepEqual(levelCalls, [42]);

      // Direct style: (level)
      const res2 = await mocks.triggerPowerLevel(85);
      assert.equal(res2, true);
      assert.deepEqual(levelCalls, [42, 85]);
    });

    it('should catch error in onPowerLevel handler and return false', async () => {
      const mocks = createMocks();
      const manager = new SinricClientManager({
        appKey: 'key1',
        appSecret: 'secret1',
        deviceId: 'dev1',
        SinricPro: mocks.MockSinricPro,
        SinricProDimSwitch: mocks.MockDimSwitch
      });

      manager.init({
        onPowerLevel: async () => {
          throw new Error('Power level error');
        }
      });

      const res = await mocks.triggerPowerLevel('dev1', 50);
      assert.equal(res, false);
    });
  });

  describe('start()', () => {
    it('should throw if start() called before init()', () => {
      const manager = new SinricClientManager({
        appKey: 'key',
        appSecret: 'secret',
        deviceId: 'dev'
      });
      assert.throws(
        () => manager.start(),
        /SinricClientManager must be initialized before start\(\)/
      );
    });

    it('should call sinricPro.begin with appKey and appSecret config', () => {
      let beginConfig = null;
      class MockSinricPro {
        begin(config) {
          beginConfig = config;
        }
      }
      class MockDimSwitch {
        constructor() {}
      }

      const manager = new SinricClientManager({
        appKey: 'my-app-key',
        appSecret: 'my-app-secret',
        deviceId: 'dev',
        SinricPro: MockSinricPro,
        SinricProDimSwitch: MockDimSwitch
      });

      manager.init();
      manager.start();
      assert.deepEqual(beginConfig, {
        appKey: 'my-app-key',
        appSecret: 'my-app-secret'
      });
    });

    it('should handle begin() rejection gracefully', () => {
      class MockSinricPro {
        begin() {
          return Promise.reject(new Error('Connection failed'));
        }
      }
      class MockDimSwitch {
        constructor() {}
      }

      const manager = new SinricClientManager({
        appKey: 'my-app-key',
        appSecret: 'my-app-secret',
        deviceId: 'dev',
        SinricPro: MockSinricPro,
        SinricProDimSwitch: MockDimSwitch
      });

      manager.init();
      assert.doesNotThrow(() => manager.start());
    });
  });

  describe('Event forwarding', () => {
    it('sendPowerLevelEvent should forward to dimSwitch', () => {
      let forwardedLevel = null;
      class MockDimSwitch {
        sendPowerLevelEvent(level) {
          forwardedLevel = level;
          return true;
        }
      }
      class MockSinricPro {}

      const manager = new SinricClientManager({
        appKey: 'key',
        appSecret: 'secret',
        deviceId: 'dev',
        SinricPro: MockSinricPro,
        SinricProDimSwitch: MockDimSwitch
      });

      // Before init (dimSwitch is null) - should not throw
      assert.doesNotThrow(() => manager.sendPowerLevelEvent(75));

      manager.init();
      manager.sendPowerLevelEvent(80);
      assert.equal(forwardedLevel, 80);
    });

    it('sendPowerStateEvent should forward to dimSwitch', () => {
      let forwardedState = null;
      class MockDimSwitch {
        sendPowerStateEvent(state) {
          forwardedState = state;
          return true;
        }
      }
      class MockSinricPro {}

      const manager = new SinricClientManager({
        appKey: 'key',
        appSecret: 'secret',
        deviceId: 'dev',
        SinricPro: MockSinricPro,
        SinricProDimSwitch: MockDimSwitch
      });

      // Before init (dimSwitch is null) - should not throw
      assert.doesNotThrow(() => manager.sendPowerStateEvent(true));

      manager.init();
      manager.sendPowerStateEvent(true);
      assert.equal(forwardedState, true);
    });
  });

  describe('stop()', () => {
    it('should do nothing if sinricPro is null', async () => {
      const manager = new SinricClientManager();
      await assert.doesNotReject(async () => {
        await manager.stop();
      });
    });

    it('should call sinricPro.stop() on graceful shutdown', async () => {
      let stopCalled = false;
      class MockSinricPro {
        async stop() {
          stopCalled = true;
        }
      }
      class MockDimSwitch {
        constructor() {}
      }

      const manager = new SinricClientManager({
        appKey: 'key',
        appSecret: 'secret',
        deviceId: 'dev',
        SinricPro: MockSinricPro,
        SinricProDimSwitch: MockDimSwitch
      });

      manager.init();
      await manager.stop();
      assert.equal(stopCalled, true);
    });

    it('should handle stop() throwing an error gracefully', async () => {
      class MockSinricPro {
        async stop() {
          throw new Error('Stop failed');
        }
      }
      class MockDimSwitch {
        constructor() {}
      }

      const manager = new SinricClientManager({
        appKey: 'key',
        appSecret: 'secret',
        deviceId: 'dev',
        SinricPro: MockSinricPro,
        SinricProDimSwitch: MockDimSwitch
      });

      manager.init();
      await assert.doesNotReject(async () => {
        await manager.stop();
      });
    });
  });

  describe('Integration with real SinricPro SDK', () => {
    it('should initialize with real SinricPro and SinricProDimSwitch classes', async () => {
      const manager = new SinricClientManager({
        appKey: '00000000-0000-0000-0000-000000000000',
        appSecret: '00000000-0000-0000-0000-000000000000-00000000-0000-0000-0000-000000000000',
        deviceId: '5f8d9b1c7a8b9c0d1e2f3a4b'
      });

      let stateReceived = null;
      let levelReceived = null;

      manager.init({
        onPowerState: async (state) => {
          stateReceived = state;
          return true;
        },
        onPowerLevel: async (level) => {
          levelReceived = level;
          return true;
        }
      });

      assert.ok(manager.sinricPro instanceof SinricPro);
      assert.ok(manager.dimSwitch !== null);
      assert.equal(manager.sinricPro.devices.has('5f8d9b1c7a8b9c0d1e2f3a4b'), true);

      // Verify request routing on real dimSwitch
      const stateReq = {
        action: 'setPowerState',
        requestValue: { state: 'On' },
        responseValue: {}
      };
      const stateSuccess = await manager.dimSwitch.handlePowerStateRequest(stateReq);
      assert.equal(stateSuccess, true);
      assert.equal(stateReceived, true);

      const levelReq = {
        action: 'setPowerLevel',
        requestValue: { powerLevel: 65 },
        responseValue: {}
      };
      const levelSuccess = await manager.dimSwitch.handlePowerLevelRequest(levelReq);
      assert.equal(levelSuccess, true);
      assert.equal(levelReceived, 65);

      // Real SinricPro stop without begin throws inside SDK on this.websocket.disconnect,
      // which manager.stop() handles gracefully:
      await assert.doesNotReject(async () => {
        await manager.stop();
      });
    });
  });
});
