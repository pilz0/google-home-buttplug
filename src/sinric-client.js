const { SinricPro, SinricProDimSwitch } = require('sinricpro');

class SinricClientManager {
  constructor(options = {}) {
    this.appKey = options.appKey;
    this.appSecret = options.appSecret;
    this.deviceId = options.deviceId;
    this.sinricPro = null;
    this.dimSwitch = null;
    this._SinricPro = options.SinricPro || SinricPro;
    this._SinricProDimSwitch = options.SinricProDimSwitch || SinricProDimSwitch;
  }

  init({ onPowerState, onPowerLevel } = {}) {
    if (!this.appKey || !this.appSecret || !this.deviceId) {
      throw new Error('SinricClientManager requires appKey, appSecret, and deviceId');
    }

    this.sinricPro = new this._SinricPro(this.appKey, this.appSecret);
    this.dimSwitch = new this._SinricProDimSwitch(this.deviceId);

    if (typeof onPowerState === 'function') {
      this.dimSwitch.onPowerState(async (...args) => {
        try {
          const state = args.length > 1 ? args[1] : args[0];
          return await onPowerState(state);
        } catch (err) {
          console.error('[Sinric Pro] Error handling onPowerState:', err);
          return false;
        }
      });
    }

    if (typeof onPowerLevel === 'function') {
      this.dimSwitch.onPowerLevel(async (...args) => {
        try {
          const level = args.length > 1 ? args[1] : args[0];
          return await onPowerLevel(level);
        } catch (err) {
          console.error('[Sinric Pro] Error handling onPowerLevel:', err);
          return false;
        }
      });
    }

    if (typeof this.sinricPro.add === 'function') {
      this.sinricPro.add(this.dimSwitch);
    } else if (typeof this.sinricPro.addDevice === 'function') {
      this.sinricPro.addDevice(this.dimSwitch);
    }
  }

  sendPowerLevelEvent(level) {
    if (this.dimSwitch && typeof this.dimSwitch.sendPowerLevelEvent === 'function') {
      try {
        const res = this.dimSwitch.sendPowerLevelEvent(level);
        if (res && typeof res.catch === 'function') {
          res.catch((err) => {
            console.error('[Sinric Pro] Error sending power level event:', err.message || err);
          });
        }
        return res;
      } catch (err) {
        console.error('[Sinric Pro] Error sending power level event:', err.message || err);
      }
    }
  }

  sendPowerStateEvent(state) {
    if (this.dimSwitch && typeof this.dimSwitch.sendPowerStateEvent === 'function') {
      try {
        const res = this.dimSwitch.sendPowerStateEvent(state);
        if (res && typeof res.catch === 'function') {
          res.catch((err) => {
            console.error('[Sinric Pro] Error sending power state event:', err.message || err);
          });
        }
        return res;
      } catch (err) {
        console.error('[Sinric Pro] Error sending power state event:', err.message || err);
      }
    }
  }

  start() {
    if (!this.sinricPro) {
      throw new Error('SinricClientManager must be initialized before start()');
    }
    const config = {
      appKey: this.appKey,
      appSecret: this.appSecret
    };
    if (typeof this.sinricPro.begin === 'function') {
      try {
        const p = this.sinricPro.begin(config);
        if (p && typeof p.catch === 'function') {
          p.catch((err) => {
            console.error('[Sinric Pro] Error during begin():', err.message || err);
          });
        }
      } catch (err) {
        try {
          this.sinricPro.begin();
        } catch (innerErr) {
          console.error('[Sinric Pro] Error during begin():', innerErr.message || innerErr);
        }
      }
    }
    console.log('[Sinric Pro] Listening for Google Home events...');
  }

  async stop() {
    if (this.sinricPro && typeof this.sinricPro.stop === 'function') {
      try {
        await this.sinricPro.stop();
      } catch (err) {
        console.error('[Sinric Pro] Error stopping client:', err.message || err);
      }
      console.log('[Sinric Pro] Client stopped.');
    }
  }
}

module.exports = { SinricClientManager };
