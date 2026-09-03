const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { DeviceOutput } = require('buttplug');
const { ButtplugClientManager } = require('../src/buttplug-client.js');

describe('ButtplugClientManager', () => {
  describe('Instantiation', () => {
    it('should initialize with default options', () => {
      const manager = new ButtplugClientManager();
      assert.equal(manager.wsUrl, 'ws://127.0.0.1:12345');
      assert.equal(manager.clientName, 'GoogleHomeButtplugBridge');
      assert.equal(manager.client, null);
      assert.equal(manager.connected, false);
      assert.equal(manager.reconnectTimer, null);
      assert.equal(manager.currentBackoffMs, 2000);
      assert.equal(manager.maxBackoffMs, 15000);
      assert.equal(manager.isShuttingDown, false);
    });

    it('should initialize with custom options', () => {
      const manager = new ButtplugClientManager({
        wsUrl: 'ws://192.168.1.100:12345',
        clientName: 'CustomButtplugBridge'
      });
      assert.equal(manager.wsUrl, 'ws://192.168.1.100:12345');
      assert.equal(manager.clientName, 'CustomButtplugBridge');
    });
  });

  describe('_getConnectedDevices', () => {
    it('should return empty array if not connected or client is null', () => {
      const manager = new ButtplugClientManager();
      assert.deepEqual(manager._getConnectedDevices(), []);

      manager.connected = true;
      assert.deepEqual(manager._getConnectedDevices(), []);
    });

    it('should return empty array if client.devices throws', () => {
      const manager = new ButtplugClientManager();
      manager.connected = true;
      manager.client = {
        get devices() {
          throw new Error('ButtplugClient not connected');
        }
      };
      assert.deepEqual(manager._getConnectedDevices(), []);
    });

    it('should return array of devices when client.devices is a Map (Buttplug v5)', () => {
      const manager = new ButtplugClientManager();
      manager.connected = true;
      const dev1 = { name: 'Device 1' };
      const dev2 = { name: 'Device 2' };
      manager.client = {
        devices: new Map([
          [0, dev1],
          [1, dev2]
        ])
      };

      const result = manager._getConnectedDevices();
      assert.equal(Array.isArray(result), true);
      assert.equal(result.length, 2);
      assert.equal(result[0], dev1);
      assert.equal(result[1], dev2);
    });

    it('should return array of devices when client.devices is an Array', () => {
      const manager = new ButtplugClientManager();
      manager.connected = true;
      const dev1 = { name: 'Device 1' };
      manager.client = {
        devices: [dev1]
      };

      const result = manager._getConnectedDevices();
      assert.equal(Array.isArray(result), true);
      assert.equal(result.length, 1);
      assert.equal(result[0], dev1);
    });
  });

  describe('setVibration when not connected or no devices', () => {
    it('should not throw when not connected', async () => {
      const manager = new ButtplugClientManager();
      await assert.doesNotReject(async () => {
        await manager.setVibration(0.5);
      });
    });

    it('should not throw when connected but no devices are present', async () => {
      const manager = new ButtplugClientManager();
      manager.connected = true;
      manager.client = { devices: new Map() };

      await assert.doesNotReject(async () => {
        await manager.setVibration(0.5);
      });
    });
  });

  describe('setVibration with Buttplug v5 runOutput API', () => {
    function createV5MockDevice(name = 'V5Toy') {
      const calls = { runOutput: [], stop: [] };
      const device = {
        name,
        runOutput: async (cmd) => {
          calls.runOutput.push(cmd);
        },
        stop: async () => {
          calls.stop.push(true);
        },
        calls
      };
      return device;
    }

    it('should dispatch DeviceOutput.Vibrate to v5 devices with clamped values', async () => {
      const manager = new ButtplugClientManager();
      const dev1 = createV5MockDevice('V5Toy1');
      const dev2 = createV5MockDevice('V5Toy2');

      manager.connected = true;
      manager.client = { devices: new Map([[0, dev1], [1, dev2]]) };

      // Normal vibration 60%
      await manager.setVibration(0.6);
      assert.equal(dev1.calls.runOutput.length, 1);
      assert.equal(dev1.calls.runOutput[0]._value._percent, 0.6);
      assert.equal(dev2.calls.runOutput.length, 1);
      assert.equal(dev2.calls.runOutput[0]._value._percent, 0.6);

      // Clamping > 1.0 to 1.0
      await manager.setVibration(1.5);
      assert.equal(dev1.calls.runOutput.length, 2);
      assert.equal(dev1.calls.runOutput[1]._value._percent, 1.0);

      // Clamping 0 / negative to stop()
      await manager.setVibration(0);
      assert.equal(dev1.calls.stop.length, 1);
      assert.equal(dev2.calls.stop.length, 1);

      await manager.setVibration(-0.5);
      assert.equal(dev1.calls.stop.length, 2);

      await manager.setVibration('invalid');
      assert.equal(dev1.calls.stop.length, 3);
    });
  });

  describe('setVibration with legacy vibrate() fallback', () => {
    function createLegacyMockDevice(name = 'LegacyToy') {
      const calls = { vibrate: [], stop: [] };
      const device = {
        name,
        vibrate: async (ratio) => {
          calls.vibrate.push(ratio);
        },
        stop: async () => {
          calls.stop.push(true);
        },
        calls
      };
      return device;
    }

    it('should fallback to device.vibrate(ratio) when runOutput is not available', async () => {
      const manager = new ButtplugClientManager();
      const dev = createLegacyMockDevice('LegacyToy1');

      manager.connected = true;
      manager.client = { devices: [dev] };

      await manager.setVibration(0.7);
      assert.deepEqual(dev.calls.vibrate, [0.7]);

      await manager.setVibration(0);
      assert.equal(dev.calls.stop.length, 1);
    });

    it('should handle device errors gracefully without throwing', async () => {
      const manager = new ButtplugClientManager();
      const faultyDevice = {
        name: 'FaultyToy',
        runOutput: async () => {
          throw new Error('Communication error');
        },
        stop: async () => {
          throw new Error('Stop error');
        }
      };

      manager.connected = true;
      manager.client = { devices: [faultyDevice] };

      await assert.doesNotReject(async () => {
        await manager.setVibration(0.8);
      });

      await assert.doesNotReject(async () => {
        await manager.setVibration(0);
      });
    });
  });

  describe('stopAll', () => {
    it('should do nothing if devices list is empty or client disconnected', async () => {
      const manager = new ButtplugClientManager();
      await assert.doesNotReject(async () => {
        await manager.stopAll();
      });
    });

    it('should stop all devices using Promise.allSettled and handle individual failures gracefully', async () => {
      const manager = new ButtplugClientManager();
      let dev1Stopped = false;
      let dev2Stopped = false;

      const dev1 = {
        name: 'Toy1',
        stop: async () => {
          dev1Stopped = true;
        }
      };
      const dev2 = {
        name: 'Toy2',
        stop: async () => {
          throw new Error('Failed to stop');
        }
      };
      const dev3 = {
        name: 'Toy3',
        stop: async () => {
          dev2Stopped = true;
        }
      };

      manager.connected = true;
      manager.client = { devices: new Map([[0, dev1], [1, dev2], [2, dev3]]) };

      await assert.doesNotReject(async () => {
        await manager.stopAll();
      });

      assert.equal(dev1Stopped, true);
      assert.equal(dev2Stopped, true);
    });
  });

  describe('disconnect and teardown', () => {
    it('should clear reconnect timer, stop devices, disconnect client, and set flags', async () => {
      const manager = new ButtplugClientManager();
      let stopAllCalled = false;
      let clientDisconnectCalled = false;

      manager.connected = true;
      manager.reconnectTimer = setTimeout(() => {}, 10000);
      manager.stopAll = async () => {
        stopAllCalled = true;
      };
      manager.client = {
        disconnect: async () => {
          clientDisconnectCalled = true;
        }
      };

      await manager.disconnect();

      assert.equal(manager.isShuttingDown, true);
      assert.equal(manager.reconnectTimer, null);
      assert.equal(stopAllCalled, true);
      assert.equal(clientDisconnectCalled, true);
      assert.equal(manager.connected, false);
    });

    it('should handle disconnect cleanly if reconnectTimer is null and client disconnect throws', async () => {
      const manager = new ButtplugClientManager();
      manager.connected = true;
      manager.client = {
        devices: new Map(),
        disconnect: async () => {
          throw new Error('Disconnect socket failure');
        }
      };

      await assert.doesNotReject(async () => {
        await manager.disconnect();
      });

      assert.equal(manager.isShuttingDown, true);
      assert.equal(manager.connected, false);
    });
  });

  describe('connect()', () => {
    it('should clear existing reconnectTimer before attempting connection', async () => {
      const manager = new ButtplugClientManager();
      let timerCleared = false;
      manager.reconnectTimer = setTimeout(() => {}, 10000);
      manager._attemptConnection = async () => {
        timerCleared = manager.reconnectTimer === null;
      };

      await manager.connect();
      assert.equal(timerCleared, true);
      assert.equal(manager.isShuttingDown, false);
    });
  });
});
