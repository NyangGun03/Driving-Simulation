// Runs the production controller callback, Powertrain, Transmission and tire code
// against real Rapier. Only React lifecycle registration/rendering is adapted.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import RAPIER from '@dimforge/rapier3d-compat';

const require = createRequire(import.meta.url);
await RAPIER.init();

export function createRig({ source = '.', type = 'manual', configure } = {}) {
  const root = path.resolve(source);
  const modules = new Map();
  let beforeStep;
  let telemetry;
  const effects = [];
  const refs = [];
  const hooks = {
    useRef: (value) => { const ref = { current: value }; refs.push(ref); return ref; },
    useCallback: (callback) => callback,
    useEffect: (callback) => effects.push(callback),
  };
  function load(filename) {
    const resolved = [filename, `${filename}.ts`, `${filename}.tsx`,
      `${filename}.ts.baseline`, `${filename}.tsx.baseline`].find(f => fs.existsSync(f));
    if (!resolved) throw new Error(`Missing ${filename}`);
    if (modules.has(resolved)) return modules.get(resolved).exports;
    const loadedModule = { exports: {} };
    modules.set(resolved, loadedModule);
    const code = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), {
      fileName: resolved.replace(/\.baseline$/, ''),
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
    const localRequire = (name) => {
      if (name === 'react') return hooks;
      if (name === '@react-three/rapier') return {
        useRapier: () => ({ world, rapier: RAPIER }),
        useBeforePhysicsStep: (callback) => { beforeStep = callback; },
        RigidBody: 'RigidBody', CuboidCollider: 'CuboidCollider',
      };
      if (name === 'react/jsx-runtime') return {
        jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }),
      };
      if (name.startsWith('@/')) return load(path.join(root, name.slice(2)));
      if (name.startsWith('.')) return load(path.resolve(path.dirname(resolved), name));
      return require(name);
    };
    vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: resolved })(
      localRequire, loadedModule, loadedModule.exports,
    );
    return loadedModule.exports;
  }
  const { vehicleConfig: config } = load(path.join(root, 'src/vehicle/vehicleConfig'));
  const { transmissionConfig } = load(path.join(root, 'src/transmission/transmissionConfig'));
  const { engineConfig } = load(path.join(root, 'src/powertrain/engineConfig'));
  configure?.({ config, transmissionConfig, engineConfig });
  const { createInitialWheelPhysicsStates } = load(path.join(root, 'src/vehicle/wheelPhysics'));
  const { ManualTransmission } = load(path.join(root, 'src/transmission/ManualTransmission'));
  const { AutomaticTransmission } = load(path.join(root, 'src/transmission/AutomaticTransmission'));
  const { VehiclePhysics } = load(path.join(root, 'src/vehicle/VehiclePhysics'));
  const { VehicleController } = load(path.join(root, 'src/vehicle/VehicleController'));
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = config.physics.timeStep;
  // Same flat tiled ground as TestGround. No speed clamp or artificial traction.
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
    world.createCollider(RAPIER.ColliderDesc.cuboid(2500, 0.1, 2500)
      .setTranslation(x * 5000, -0.11, z * 5000));
  }
  const bodyRef = { current: null };
  const wheelStatesRef = { current: createInitialWheelPhysicsStates() };
  const input = { accelerate: false, brake: false, steerLeft: false, steerRight: false,
    handbrake: false, gearUp: false, gearDown: false, clutch: false, resetToken: 0 };
  const transmission = type === 'manual' ? new ManualTransmission() : new AutomaticTransmission();
  const props = { bodyRef, input, transmission, wheelStatesRef,
    onVehicleStateChange: (value) => { telemetry = value; } };
  const element = VehiclePhysics(props);
  const bodyProps = element.props;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(...bodyProps.position).setCanSleep(bodyProps.canSleep)
    .setLinearDamping(bodyProps.linearDamping).setAngularDamping(bodyProps.angularDamping));
  body.setAdditionalSolverIterations(bodyProps.additionalSolverIterations);
  body.setEnabledRotations(...bodyProps.enabledRotations, true);
  const colliderProps = bodyProps.children.find(child => child?.type === 'CuboidCollider').props;
  const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(...colliderProps.args)
    .setTranslation(...colliderProps.position).setMass(colliderProps.mass)
    .setFriction(colliderProps.friction).setRestitution(colliderProps.restitution), body);
  // react-three-rapier applies mass to the collider, not additional body mass.
  bodyRef.current = body;
  VehicleController(props);
  effects.forEach(effect => effect());
  const powertrain = refs.find(ref => ref.current?.engine)?.current;
  // VehicleController's second hook is its throttle ref. Test-only analog
  // pedal adapter; no new production input or tire/powertrain implementation.
  const throttleRef = refs[1];
  let analogThrottle = null;
  let tick = 0;
  const history = [];
  function snapshot() {
    const wheels = wheelStatesRef.current;
    const radius = config.wheels?.physicsRadius ?? config.powertrain.rollingRadius;
    const frontForceN = wheels.slice(0, 2).reduce((sum, w) => sum + w.longitudinalForce, 0);
    const rearForceN = wheels.slice(2).reduce((sum, w) => sum + w.longitudinalForce, 0);
    return { time: tick * config.physics.timeStep, ...telemetry, massKg: body.mass(),
      torqueSampleRPM: telemetry?.torqueSampleRPM ?? powertrain.engine.rpm,
      limiter: powertrain.engine.getRevLimiterFactor(),
      internalDragNm: powertrain.engine.getInternalDragTorque(telemetry?.throttle ?? 0),
      frontForceN, rearForceN,
      bearingEquivalentN: wheels.reduce((sum, w) => sum + Math.abs(w.angularVelocity)
        * config.controls.wheelBearingDragTorque / radius, 0),
      bodyForce: body.userForce(), position: body.translation(),
      wheels: structuredClone(wheels),
    };
  }
  function step(seconds = world.timestep, changes) {
    Object.assign(input, changes);
    for (let i = 0; i < Math.round(seconds / world.timestep); i++) {
      if (analogThrottle !== null) {
        input.accelerate = analogThrottle > 0;
        throttleRef.current = analogThrottle > 0
          ? analogThrottle - config.controls.throttleRiseSpeed * config.physics.timeStep
          : 0;
      }
      beforeStep();
      world.step();
      tick++;
      // Track full-rate scalar values; record per-wheel vectors only on snapshots.
      history.push({ time: tick * config.physics.timeStep, ...telemetry });
    }
    return snapshot();
  }
  function pulse(direction = 'gearUp') {
    step(world.timestep, { [direction]: true });
    step(world.timestep, { [direction]: false });
  }
  function shift() {
    const before = snapshot();
    step(0.1, { clutch: true });
    pulse();
    const selected = snapshot();
    step(world.timestep, { clutch: false });
    const immediate = snapshot();
    step(0.65);
    return { before, selected, immediate, engaged: snapshot() };
  }
  function seed(gear, speedKmh) {
    step(2);
    const shiftInput = { dt: world.timestep, throttle: 0, engineRPM: engineConfig.idleRPM,
      drivenWheelSpeed: 0, vehicleForwardSpeed: 0, gearUp: true, gearDown: false, clutchPedal: 1 };
    for (let i = 0; i < gear; i++) transmission.update(shiftInput);
    const speed = speedKmh / 3.6;
    body.setLinvel({ x: 0, y: 0, z: -speed }, true);
    const radius = config.wheels?.physicsRadius ?? config.powertrain.rollingRadius;
    for (const wheel of wheelStatesRef.current) Object.assign(wheel, {
      angularVelocity: speed / radius, surfaceSpeed: speed, longitudinalVelocity: speed,
    });
    powertrain.engine.rpm = speed / radius * transmission.getGearRatio()
      * transmission.getFinalDriveRatio() * 60 / (2 * Math.PI);
    return step(1, { accelerate: true });
  }
  return { config, transmissionConfig, engineConfig, input, transmission, powertrain,
    world, body, collider, history, step, pulse, shift, seed, snapshot,
    wheelStatesRef,
    setThrottle: (value) => { analogThrottle = value === null ? null : Math.max(0, Math.min(1, value)); },
    free: () => world.free(), load };
}

export function compact(s) {
  return Object.fromEntries(Object.entries(s).filter(([, value]) =>
    value === null || ['number', 'string', 'boolean'].includes(typeof value)));
}

export function runAcceleration(options = {}) {
  const rig = createRig(options);
  const shifts = [];
  const gears = [];
  rig.step(2);
  rig.step(0.1, { clutch: true, accelerate: true });
  if (options.type === 'automatic') {
    rig.pulse(); rig.pulse(); rig.pulse();
    rig.step(0.1, { clutch: false });
    let previous = rig.snapshot();
    for (let i = 0; i < 180 * 60; i++) {
      const s = rig.step();
      if (s.gear !== previous.gear) shifts.push({ before: compact(previous), after: compact(s) });
      if (i % 300 === 0) gears.push(compact(s));
      previous = s;
    }
    for (const shift of shifts) {
      shift.after5s = compact(rig.history.find(s => s.time >= shift.after.time + 5) ?? rig.history.at(-1));
      shift.after10s = compact(rig.history.find(s => s.time >= shift.after.time + 10) ?? rig.history.at(-1));
    }
  } else {
    rig.pulse();
    rig.step(0.7, { clutch: false });
    for (let gear = 1; gear <= 6; gear++) {
      const entry = rig.snapshot();
      const samples = [{ label: 'entry', ...compact(entry) }];
      const limit = gear < 5 ? 40 : gear === 5 ? 100 : 160;
      let max = entry.speedKmh;
      for (let i = 1; i <= limit * 60; i++) {
        const s = rig.step();
        max = Math.max(max, s.speedKmh);
        if (i === 300 || i === 600) samples.push({ label: `${i / 60}s`, ...compact(s) });
        if (gear < 5 && s.rpm >= 7000) break;
        // Shift 5th at 7300 rpm; if drag-limited, retain enough time to measure plateau.
        if (gear === 5 && s.rpm >= 7300 && i >= 600) break;
      }
      samples.push({ label: 'end', ...compact(rig.snapshot()) });
      gears.push({ gear, maxSpeedKmh: max, samples });
      if (gear < 6) shifts.push(rig.shift());
    }
  }
  const result = { gears, shifts, final: rig.snapshot(),
    gearStatistics: [...new Set(rig.history.map(s => s.gear))].map(gear => ({ gear,
      values: summarize(rig.history.filter(s => s.gear === gear)) })),
    finalWindow: summarize(rig.history.slice(-300)),
    theory: Object.fromEntries(['manual', 'automatic'].map(type => [type,
      Object.entries(rig.transmissionConfig[type].ratios).filter(([gear]) => /^[1-6]$/.test(gear))
        .map(([gear, ratio]) => ({ gear, ratio, speedKmh: rig.engineConfig.redlineRPM
          * (2 * Math.PI) * (rig.config.wheels?.physicsRadius ?? rig.config.powertrain.rollingRadius)
          / (ratio * rig.transmissionConfig[type].finalDrive * 60) * 3.6 }))])),
    config: rig.config, transmissionConfig: rig.transmissionConfig, engineConfig: rig.engineConfig };
  rig.free();
  return result;
}

export function summarize(samples) {
  const result = {};
  for (const key of Object.keys(samples[0] ?? {})) {
    const values = samples.map(s => s[key]);
    if (values.every(v => typeof v === 'number')) result[key] = {
      min: Math.min(...values), max: Math.max(...values),
      mean: values.reduce((sum, v) => sum + v, 0) / values.length,
    };
  }
  return result;
}

if (process.argv[1] === import.meta.filename) {
  const source = process.argv[2] ?? '.';
  const result = runAcceleration({ source, type: process.argv[4] ?? 'manual' });
  if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ gears: result.gears.filter(g => g.samples).map(g => ({ gear: g.gear, speedKmh: g.maxSpeedKmh })),
    final: compact(result.final), theory: result.theory }, null, 2));
}
