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
