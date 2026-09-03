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
