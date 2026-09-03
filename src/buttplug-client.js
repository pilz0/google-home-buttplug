const { ButtplugClient, ButtplugNodeWebsocketClientConnector, DeviceOutput } = require('buttplug');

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
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this._attemptConnection();
  }

  _getConnectedDevices() {
    if (!this.client || !this.connected) return [];
    try {
      const devs = this.client.devices;
      if (devs instanceof Map) {
        return Array.from(devs.values());
      }
      if (Array.isArray(devs)) {
        return devs;
      }
      return [];
    } catch {
      return [];
    }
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

      if (this.isShuttingDown) {
        await this.disconnect();
        return;
      }

      this.connected = true;
      this.currentBackoffMs = 2000;
      console.log('[Buttplug] Successfully connected to Intiface Central!');

      console.log('[Buttplug] Scanning for Bluetooth devices...');
      await this.client.startScanning().catch(err => {
        console.warn('[Buttplug] Warning during startScanning:', err.message);
      });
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

    const ratio = Math.max(0, Math.min(1.0, Number(speedRatio) || 0));
    const devices = this._getConnectedDevices();

    if (devices.length === 0) {
      console.log('[Buttplug] No devices currently connected to receive vibration command.');
      return;
    }

    for (const device of devices) {
      try {
        if (ratio > 0) {
          if (typeof device.runOutput === 'function' && DeviceOutput?.Vibrate) {
            await device.runOutput(DeviceOutput.Vibrate.percent(ratio));
          } else if (typeof device.vibrate === 'function') {
            await device.vibrate(ratio);
          }
        } else {
          await device.stop();
        }
      } catch (err) {
        console.error(`[Buttplug] Error sending command to "${device.name}":`, err.message);
      }
    }
  }

  async stopAll() {
    const devices = this._getConnectedDevices();
    if (devices.length === 0) return;

    try {
      await Promise.allSettled(devices.map(device => {
        if (device && typeof device.stop === 'function') {
          return device.stop().catch(() => {});
        }
        return Promise.resolve();
      }));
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
