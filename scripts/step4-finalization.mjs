import { createRig, compact } from './step4-harness.mjs';

const dt = 1 / 60;
const stoppedSpeedKmh = 0.5;
const speed = (r) => {
  const v = r.body.linvel();
  return Math.hypot(v.x, v.z) * 3.6;
};
const gear = (r) => Number(r.transmission.getDisplayGear().replace('D', ''));

function prepare(type) {
  const r = createRig({ type });
  r.step(2, { brake: true });
  if (type === 'automatic') {
    r.pulse();
    r.pulse();
    r.pulse();
  } else {
    r.step(0.1, { clutch: true });
    r.pulse();
  }
  r.step(1);
  return r;
}

export function accelerationMeasurement(type) {
  const r = prepare(type);
  // Normalize the initial rest state after suspension settling. The current
  // brake/tire solver otherwise leaves sub-km/h jitter even with the pedal held.
  // This is a one-time initial condition, never a constraint during the run.
  r.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  r.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  for (const w of r.wheelStatesRef.current)
    Object.assign(w, {
      angularVelocity: 0,
      surfaceSpeed: 0,
      longitudinalVelocity: 0,
    });
  const initial = {
    speedKmh: speed(r),
    grounded: r.snapshot().groundedWheels,
    engineState: r.snapshot().engineState,
    gear: r.transmission.getDisplayGear(),
  };
  const start = r.snapshot().time;
  const shifts = [];
  let shiftFrame = -1;
  let previousSpeed = speed(r);
  const times = {};
  for (let tick = 0; tick < 120 * 60; tick++) {
    const changes = {
      brake: false,
      accelerate: true,
      clutch: false,
      gearUp: false,
    };
    if (type === 'manual') {
      if (shiftFrame < 0 && r.snapshot().rpm >= 7000 && gear(r) < 6)
        shiftFrame = 0;
      if (shiftFrame >= 0) {
        changes.clutch = shiftFrame < 8;
        changes.accelerate = shiftFrame >= 8;
        changes.gearUp = shiftFrame === 6;
        shiftFrame++;
        if (shiftFrame >= 48) shiftFrame = -1;
      }
    }
    const beforeGear = r.transmission.getDisplayGear();
    r.step(dt, changes);
    const currentSpeed = speed(r);
    if (beforeGear !== r.transmission.getDisplayGear())
      shifts.push({
        time: r.snapshot().time - start,
        from: beforeGear,
        to: r.transmission.getDisplayGear(),
        speedKmh: currentSpeed,
      });
    for (const target of [100, 200])
      if (times[target] === undefined && currentSpeed >= target) {
        const fraction =
          (target - previousSpeed) / (currentSpeed - previousSpeed);
        times[target] = tick * dt + fraction * dt;
      }
    previousSpeed = currentSpeed;
    if (times[200] !== undefined) break;
  }
  const result = {
    initial,
    zeroTo100Seconds: times[100],
    zeroTo200Seconds: times[200],
    shifts,
  };
  r.free();
  return result;
}

export function brakingMeasurement(type) {
  const r = prepare(type);
  // Common neutral brake test isolates the existing foot-brake/tire model.
  // One initial-state assignment, never a repeated velocity constraint/impulse.
  r.transmission.reset();
  if (type === 'automatic') {
    r.pulse();
    r.pulse();
  }
  r.step(1, { clutch: false, brake: false, accelerate: false });
  r.body.setLinvel({ x: 0, y: 0, z: -100 / 3.6 }, true);
  for (const w of r.wheelStatesRef.current)
    Object.assign(w, {
      angularVelocity: 100 / 3.6 / r.config.wheels.physicsRadius,
      surfaceSpeed: 100 / 3.6,
      longitudinalVelocity: 100 / 3.6,
    });
  const initial = {
    speedKmh: speed(r),
    grounded: r.snapshot().groundedWheels,
    gear: r.transmission.getDisplayGear(),
    engineState: r.powertrain.engine.state,
  };
  const startZ = r.body.translation().z;
  let firstStopped = null;
  let stableTicks = 0;
  let previous = 100;
  let maxAfterFirstStop = 0;
  let previousForward = 100 / 3.6;
  let zeroCrossingSeconds = null;
  for (let tick = 0; tick < 30 * 60; tick++) {
    r.step(dt, { brake: true });
    const v = speed(r);
    const forward = -r.body.linvel().z;
    if (zeroCrossingSeconds === null && previousForward > 0 && forward <= 0) {
      zeroCrossingSeconds =
        tick * dt + (previousForward / (previousForward - forward)) * dt;
    }
    previousForward = forward;
    if (v <= stoppedSpeedKmh) {
      if (firstStopped === null)
        firstStopped = {
          timeSeconds:
            tick * dt +
            Math.max(
              0,
              Math.min(1, (previous - stoppedSpeedKmh) / (previous - v)),
            ) *
              dt,
          distanceM: Math.abs(r.body.translation().z - startZ),
        };
      stableTicks++;
      maxAfterFirstStop = Math.max(maxAfterFirstStop, v);
      if (stableTicks >= 30) break;
    } else {
      stableTicks = 0;
      firstStopped = null;
    }
    previous = v;
  }
  const result = {
    initial,
    ...firstStopped,
    zeroCrossingSeconds,
    stableTicks,
    maxAfterFirstStop,
    finalSpeedKmh: speed(r),
    final: compact(r.snapshot()),
  };
  r.free();
  return result;
}

function physicsSchedule(throttleForTime, seconds = 40) {
  const r = prepare('automatic');
  r.step(dt, { brake: false });
  const changes = [];
  const start = r.snapshot().time;
  let previousGear = gear(r);
  for (let i = 0; i < seconds * 60; i++) {
    const target = throttleForTime(i * dt, r);
    r.setThrottle(target);
    r.step();
    if (Math.abs(r.snapshot().throttle - target) > 1e-8)
      throw new Error('Analog test input adapter mismatch');
    if (gear(r) !== previousGear) {
      changes.push({
        time: r.snapshot().time - start,
        from: previousGear,
        to: gear(r),
        speedKmh: speed(r),
        rpm: r.snapshot().rpm,
        throttle: target,
      });
      previousGear = gear(r);
    }
  }
  const result = { changes, final: compact(r.snapshot()) };
  r.free();
  return result;
}

export function runFinalizationChecks({ check, record }) {
  const trials = [];
  for (let repeat = 0; repeat < 3; repeat++) {
    for (const throttle of [0.4, 0.55, 0.7, 1]) {
      const run = physicsSchedule(() => throttle);
      const up = run.changes.filter((s) => s.from === 2 && s.to === 3);
      const down = run.changes.filter((s) => s.from === 3 && s.to === 2);
      check(
        `AT trial ${repeat + 1}, throttle ${throttle}: single D2 -> D3, no reversal`,
        up.length === 1 && down.length === 0,
      );
      trials.push({ repeat, throttle, ...run });
    }
    let d3Time = null;
    const partial = physicsSchedule((time, r) => {
      if (gear(r) >= 3 && d3Time === null) d3Time = time;
      if (d3Time === null || time < d3Time + 0.6) return 1;
      return time < d3Time + 3.6 ? 0.4 : 0.8;
    });
    check(
      `AT partial trial ${repeat + 1}: 100 -> 40 -> 80% without D3 -> D2 hunting`,
      partial.changes.some((s) => s.from === 2 && s.to === 3) &&
        !partial.changes.some((s) => s.from === 3 && s.to === 2),
    );
    trials.push({ repeat, throttle: '100/40/80', ...partial });
  }
  record('automaticRepeatedPhysicsTrials', trials);

  const kickdownTrials = [];
  for (let repeat = 0; repeat < 3; repeat++) {
    const k = prepare('automatic');
    k.setThrottle(0.55);
    k.step(dt, { brake: false });
    for (let tick = 0; tick < 30 * 60 && gear(k) !== 3; tick++) k.step();
    k.setThrottle(0);
    const before = compact(k.step(2));
    check(
      `AT physical kickdown trial ${repeat + 1}: settled D3 before WOT`,
      gear(k) === 3,
    );
    k.setThrottle(1);
    const changes = [];
    let previousGear = gear(k);
    for (let tick = 0; tick < 5 * 60; tick++) {
      k.step();
      if (gear(k) !== previousGear) {
        changes.push({
          time: tick * dt,
          from: previousGear,
          to: gear(k),
          ...compact(k.snapshot()),
        });
        previousGear = gear(k);
      }
    }
    const down = changes.filter((s) => s.from === 3 && s.to === 2);
    const up = changes.filter((s) => s.from === 2 && s.to === 3);
    check(
      `AT physical kickdown trial ${repeat + 1}: one kickdown followed by delayed upshift`,
      down.length === 1 && up.length === 1 && up[0].time - down[0].time >= 1.2,
    );
    kickdownTrials.push({ repeat, before, changes });
    k.free();
  }
  record('automaticPhysicalKickdownTrials', kickdownTrials);

  const cruiseTrials = [];
  for (let repeat = 0; repeat < 3; repeat++) {
    const c = prepare('automatic');
    c.setThrottle(0.55);
    c.step(dt, { brake: false });
    for (let tick = 0; tick < 30 * 60 && gear(c) !== 3; tick++) c.step();
    check(
      `AT boundary cruise trial ${repeat + 1}: reaches D3 normally`,
      gear(c) === 3,
    );
    const targetKmh = c.snapshot().speedKmh;
    let integral = 0;
    let reversals = 0;
    let previousGear = gear(c);
    const finalSpeeds = [];
    for (let tick = 0; tick < 30 * 60; tick++) {
      // Test driver varies only throttle to hold the observed shift-boundary
      // speed. No body velocity assignment or added force during this test.
      const error = targetKmh - c.snapshot().speedKmh;
      integral = Math.max(-10, Math.min(10, integral + error * dt));
      c.setThrottle(
        Math.max(0, Math.min(1, 0.1 + error * 0.1 + integral * 0.025)),
      );
      c.step();
      if (previousGear === 3 && gear(c) === 2) reversals++;
      previousGear = gear(c);
      if (tick >= 20 * 60) finalSpeeds.push(speed(c));
    }
    const minKmh = Math.min(...finalSpeeds);
    const maxKmh = Math.max(...finalSpeeds);
    check(
      `AT boundary cruise trial ${repeat + 1}: holds speed and D3 without hunting`,
      reversals === 0 &&
        gear(c) === 3 &&
        minKmh > targetKmh - 1 &&
        maxKmh < targetKmh + 1,
    );
    cruiseTrials.push({
      repeat,
      targetKmh,
      minKmh,
      maxKmh,
      reversals,
      final: compact(c.snapshot()),
    });
    c.free();
  }
  record('automaticPhysicalBoundaryCruise', cruiseTrials);

  // Replayed transmission inputs isolate the boundary/hold protections from
  // acceleration. These are logic tests, not the physical performance timings.
  const r = createRig({ type: 'automatic' });
  const tr = r.transmission;
  const base = {
    dt,
    throttle: 0.5,
    engineRPM: 6000,
    drivenWheelSpeed: 20,
    vehicleForwardSpeed: 20,
    gearUp: false,
    gearDown: false,
    clutchPedal: 0,
  };
  function selectGear(n) {
    tr.reset();
    for (let i = 0; i < 3; i++)
      tr.update({
        ...base,
        engineRPM: 850,
        vehicleForwardSpeed: 0,
        gearUp: true,
      });
    for (let i = 1; i < n; i++) tr.update({ ...base, dt: 2 });
    tr.update({ ...base, dt: 2, throttle: 0.4, engineRPM: 2500 });
    check(`AT fixture selects D${n}`, gear(r) === n);
  }
  selectGear(2);
  tr.update({
    ...base,
    throttle: 1,
    engineRPM: 6400,
    vehicleForwardSpeed: 28,
    drivenWheelSpeed: 28,
  });
  check('AT normal D2 -> D3 upshift', gear(r) === 3);
  tr.update({ ...base, dt: 0.6, throttle: 1, engineRPM: 3000 });
  check(
    'AT opposite downshift held after base cooldown expires',
    gear(r) === 3,
  );
  tr.update({ ...base, dt: 0.65, throttle: 1, engineRPM: 3000 });
  check('AT legitimate D3 -> D2 kickdown after hold', gear(r) === 2);
  tr.update({
    ...base,
    dt: 0.6,
    throttle: 1,
    engineRPM: 6500,
    vehicleForwardSpeed: 30,
    drivenWheelSpeed: 30,
  });
  check('AT kickdown prevents immediate re-upshift', gear(r) === 2);
  tr.update({
    ...base,
    dt: 0.65,
    throttle: 1,
    engineRPM: 6500,
    vehicleForwardSpeed: 30,
    drivenWheelSpeed: 30,
  });
  check('AT upshift resumes after opposite hold expires', gear(r) === 3);
  tr.update({
    ...base,
    dt: 0.1,
    throttle: 0,
    engineRPM: 900,
    drivenWheelSpeed: 3,
    vehicleForwardSpeed: 3,
  });
  check('AT bogging still observes minimum shift interval', gear(r) === 3);
  tr.update({
    ...base,
    dt: 0.46,
    throttle: 0,
    engineRPM: 900,
    drivenWheelSpeed: 3,
    vehicleForwardSpeed: 3,
  });
  check('AT severe bog can bypass opposite hold safely', gear(r) === 2);
  selectGear(3);
  tr.update({
    ...base,
    throttle: 1,
    engineRPM: 5000,
    drivenWheelSpeed: 10,
    vehicleForwardSpeed: 10,
  });
  check(
    'AT converter-slip prediction prevents unsafe kickdown despite low wheel RPM',
    gear(r) === 3,
  );
  tr.update({
    ...base,
    throttle: 0,
    engineRPM: 900,
    drivenWheelSpeed: 60,
    vehicleForwardSpeed: 60,
  });
  check(
    'AT redline protection also applies to bog/downshift path',
    gear(r) === 3,
  );
  selectGear(2);
  const boundaries = [];
  let old = gear(r);
  for (let i = 0; i < 30 * 60; i++) {
    const velocity = 25.5 + Math.sin(i * dt * 2) * 0.15;
    const currentRPM =
      ((velocity / r.config.wheels.physicsRadius) *
        tr.getGearRatio() *
        tr.getFinalDriveRatio() *
        60) /
        (2 * Math.PI) +
      600;
    tr.update({
      ...base,
      throttle: 1,
      engineRPM: currentRPM,
      drivenWheelSpeed: velocity,
      vehicleForwardSpeed: velocity,
    });
    if (gear(r) !== old) {
      boundaries.push({ time: i * dt, from: old, to: gear(r) });
      old = gear(r);
    }
  }
  check(
    'AT 30s speed-boundary replay: one upshift, no hunting',
    boundaries.length === 1 &&
      boundaries[0].from === 2 &&
      boundaries[0].to === 3,
  );
  record('automaticBoundaryReplay', {
    speedRangeKmh: [25.35 * 3.6, 25.65 * 3.6],
    changes: boundaries,
  });
  tr.reset();
  check(
    'AT reset clears shift hold and returns P',
    tr.getDisplayGear() === 'P' &&
      tr.getShiftDebugState().oppositeShiftHoldRemaining === 0,
  );
  r.free();

  for (const sign of [1, -1]) {
    const w = createRig();
    if (sign === 1) w.seed(6, 200);
    else {
      w.step(2);
      w.step(0.1, { clutch: true });
      w.pulse('gearDown');
      w.step(1, { clutch: false, accelerate: true });
    }
    for (const wheel of w.wheelStatesRef.current.slice(2)) {
      wheel.angularVelocity = -sign * 0.5;
      wheel.surfaceSpeed =
        wheel.angularVelocity * w.config.wheels.physicsRadius;
    }
    const recovered = w.step(3, { accelerate: true });
    check(
      `Wheel zero-crossing recovery, direction ${sign}`,
      recovered.wheels
        .slice(2)
        .every((wheel) => wheel.angularVelocity * sign > 0),
    );
    w.free();
  }
  {
    const m = createRig();
    m.seed(4, 100);
    m.step(0.1, { clutch: true });
    m.pulse('gearDown');
    check(
      'Manual Q downshift with clutch remains D4 -> D3',
      m.snapshot().gear === '3',
    );
    m.free();
    const crawl = prepare('manual');
    const state = crawl.step(5, {
      brake: false,
      clutch: false,
      accelerate: false,
    });
    check(
      'Manual idle crawl remains running',
      state.engineState === 'RUNNING' && state.speedKmh > 1,
    );
    crawl.free();
  }

  const performance = {
    conditions: {
      dt,
      repeats: 3,
      ground: 'flat; all four wheels grounded before start',
      acceleration:
        'After suspension settling, set body and wheel velocities to exact rest once. Engine running, first/D1, foot brake held; timer starts at WOT request + brake release. Manual clutch initially open; 7000 RPM lift/press/shift/release sequence. Existing pedal ramp included.',
      braking:
        'Both neutral; initial 100 km/h, matching rolling wheel speeds; no throttle/handbrake. Full foot brake request including existing pedal ramp, no ABS. Report interpolated first forward-velocity zero crossing. Also verify <=0.5 km/h sustained 0.5s (low-speed numerical jitter retained).',
      stoppedSpeedKmh,
    },
  };
  for (const type of ['manual', 'automatic']) {
    const runs = Array.from({ length: 3 }, () => ({
      ...accelerationMeasurement(type),
      brake: brakingMeasurement(type),
    }));
    check(
      `${type}: all performance runs start grounded, stopped and running`,
      runs.every(
        (s) =>
          s.initial.speedKmh < 0.001 &&
          s.initial.grounded === 4 &&
          s.initial.engineState === 'RUNNING',
      ),
    );
    check(
      `${type}: 0-100 and 0-200 crossings measured`,
      runs.every(
        (s) =>
          s.zeroTo100Seconds > 0 && s.zeroTo200Seconds > s.zeroTo100Seconds,
      ),
    );
    check(
      `${type}: 100-0 stable stop measured from same initial speed`,
      runs.every(
        (s) =>
          Math.abs(s.brake.initial.speedKmh - 100) < 0.001 &&
          s.brake.stableTicks === 30 &&
          s.brake.timeSeconds > 0,
      ),
    );
    check(
      `${type}: actual forward-velocity zero crossing measured`,
      runs.every((s) => s.brake.zeroCrossingSeconds > 0),
    );
    const range = (key) =>
      Math.max(...runs.map((s) => s[key])) -
      Math.min(...runs.map((s) => s[key]));
    check(
      `${type}: repeated acceleration timing agrees within one physics step`,
      range('zeroTo100Seconds') < dt && range('zeroTo200Seconds') < dt,
    );
    performance[type] = runs;
    check(
      `${type}: repeated braking timing agrees within one physics step`,
      Math.max(...runs.map((s) => s.brake.zeroCrossingSeconds)) -
        Math.min(...runs.map((s) => s.brake.zeroCrossingSeconds)) <
        dt,
    );
    console.log(
      `${type}: 0-100 ${runs[0].zeroTo100Seconds.toFixed(3)}s; 0-200 ${runs[0].zeroTo200Seconds.toFixed(3)}s; 100-0 ${runs[0].brake.zeroCrossingSeconds.toFixed(3)}s`,
    );
  }
  record('performanceBaseline', performance);
}
