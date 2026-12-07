import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRig, compact, runAcceleration, summarize } from './step4-harness.mjs';
import { runFinalizationChecks } from './step4-finalization.mjs';

const source = process.argv[2] ?? '.';
const recordingBaseline = source !== '.';
const output = process.argv[3] ?? 'docs/step4/checks.json';
const report = { checks: [], scenarios: {} };
function check(name, condition) {
  report.checks.push({ name, passed: Boolean(condition) });
  if (!recordingBaseline) assert.ok(condition, name);
}
function record(name, value) { report.scenarios[name] = value; }

const manual = runAcceleration({ source });
const automatic = runAcceleration({ source, type: 'automatic' });
fs.writeFileSync(`docs/step4/${recordingBaseline ? 'before' : 'after'}.json`, JSON.stringify(manual, null, 2));
fs.writeFileSync(`docs/step4/${recordingBaseline ? 'before' : 'after'}-automatic.json`, JSON.stringify(automatic, null, 2));
record('manualAcceleration', manual.gears);
record('automaticShifts', automatic.shifts);

if (!recordingBaseline) {
  const frozen = JSON.parse(fs.readFileSync('docs/step4/pre-finalization-manual.json', 'utf8'));
  check('Finalization preserves every vehicle calibration value', JSON.stringify(manual.config) === JSON.stringify(frozen.config));
  check('Finalization preserves complete manual transmission configuration', JSON.stringify(manual.transmissionConfig.manual) === JSON.stringify(frozen.transmissionConfig.manual));
  check('Finalization preserves automatic ratios and final drive', JSON.stringify(automatic.transmissionConfig.automatic.ratios) === JSON.stringify(frozen.transmissionConfig.automatic.ratios) && automatic.transmissionConfig.automatic.finalDrive === frozen.transmissionConfig.automatic.finalDrive);
  const before = JSON.parse(fs.readFileSync('docs/step4/before.json', 'utf8'));
  for (let i = 0; i < 4; i++) {
    const old = before.gears[i];
    const next = manual.gears[i];
    const duration = g => g.samples.at(-1).time - g.samples[0].time;
    check(`MT${i + 1}: 7000 RPM pull duration changes < 8%`, Math.abs(duration(next) / duration(old) - 1) < 0.08);
    check(`MT${i + 1}: shift speed changes < 1 km/h`, Math.abs(next.maxSpeedKmh - old.maxSpeedKmh) < 1);
    for (const type of ['manual', 'automatic']) check(`${type} ${i + 1}: ratio preserved`,
      manual.transmissionConfig[type].ratios[i + 1] === before.transmissionConfig[type].ratios[i + 1]);
  }
  check('Entire torque curve and engine config preserved', JSON.stringify(manual.engineConfig) === JSON.stringify(before.engineConfig));
  check('Manual clutch calibration preserved', JSON.stringify(manual.config.powertrain.manualClutch) === JSON.stringify(before.config.powertrain.manualClutch));
  check('Suspension calibration preserved', JSON.stringify(manual.config.suspension) === JSON.stringify(before.config.suspension));
  check('Air drag and rolling resistance preserved', manual.config.controls.aerodynamicDrag === before.config.controls.aerodynamicDrag && manual.config.controls.rollingResistance === before.config.controls.rollingResistance);
}

for (const [type, run] of [['MT', manual], ['AT', automatic]]) {
  const s = run.final;
  record(`${type}Balance`, { snapshot: s, window: run.finalWindow });
  check(`${type}: natural 250-260 km/h terminal`, s.speedKmh > 250 && s.speedKmh < 260);
  check(`${type}: sixth is selected`, ['6', 'D6'].includes(s.gear));
  check(`${type}: limiter inactive at terminal`, (s.revLimiterFactor ?? s.limiter) === 1 && s.rpm < 7490);
  check(`${type}: WOT, no residual brake, clutch fully engaged`, s.throttle === 1 && s.brake === 0 && s.clutchEngagement === 1 && s.wheels.every(w => w.brakeTorqueNm === 0));
  check(`${type}: no WOT engine drag`, s.internalDragNm === 0);
  check(`${type}: no tire grip clipping at terminal`, s.wheels.slice(2).every(w => Math.abs(w.slipRatio) < 0.1 && Math.abs(w.longitudinalForce) < w.wheelLoad * run.config.controls.longitudinalGrip * 0.8));
  check(`${type}: actual applied horizontal force within 5 N of equilibrium`, Math.abs(s.appliedTravelForceN ?? -s.bodyForce.z) < 5);
  check(`${type}: last 5s speed range < 0.05 km/h`, run.finalWindow.speedKmh.max - run.finalWindow.speedKmh.min < 0.05);
}
const upperShifts = automatic.shifts.filter(s => /D[456]/.test(s.before.gear) && /D[56]/.test(s.after.gear));
check('AT upper gears do not hunt at WOT', automatic.shifts.filter(s => s.before.gear === 'D6' && s.after.gear === 'D5').length === 0);
check('AT passes D4 -> D5 -> D6', upperShifts.length === 2);

// Hold fifth to its actual maximum separately from the normal 4 -> 5 -> 6 pull.
{
  const r = createRig({ source });
  r.seed(5, 160);
  const samples = [{ label: 'entry', ...compact(r.snapshot()) }];
  samples.push({ label: '5s', ...compact(r.step(5)) });
  samples.push({ label: '10s', ...compact(r.step(5)) });
  samples.push({ label: 'end', ...compact(r.step(60)) });
  record('fifthHold', samples);
  record('fifthHoldMaximum', {
    speedKmh: Math.max(...r.history.map(s => s.speedKmh)),
    final5s: summarize(r.history.slice(-300)),
  });
  check('MT fifth continues accelerating at 5s and 10s', samples[1].speedKmh > samples[0].speedKmh && samples[2].speedKmh > samples[1].speedKmh);
  const shift = r.shift();
  const five = r.step(5);
  const ten = r.step(5);
  record('late5to6', { shift, five, ten });
  check('MT late 5 -> 6 regains pre-shift speed and keeps accelerating', five.speedKmh > shift.before.speedKmh && ten.speedKmh > five.speedKmh);
  check('MT6 reaches higher speed than held MT5', manual.final.speedKmh > samples.at(-1).speedKmh + 10);
  r.free();
}
// Normal shift before the limiter; sample 60 Hz during and after torque interruption.
{
  const r = createRig({ source });
  r.seed(5, 185);
  while (r.snapshot().rpm < 7000) r.step();
  const startIndex = r.history.length;
  const shift = r.shift();
  const five = r.step(5);
  const ten = r.step(5);
  record('normal5to6', { shift, five, ten,
    transition: r.history.slice(startIndex, startIndex + 120).map(compact) });
  check('MT normal 5 -> 6 positive acceleration after clutch engagement', five.speedKmh > shift.before.speedKmh && ten.speedKmh > five.speedKmh);
  r.free();
}
// Above-target initial speed must decay through force balance, not a velocity clamp.
{
  const r = createRig({ source });
  const entry = r.seed(6, 270);
  const after = r.step(20);
  record('overspeedCoastToBalance', { entry, after });
  check('Overspeed remains above 260 initially (no clamp)', entry.speedKmh > 260);
  check('Overspeed converges downward through opposing forces', after.speedKmh < entry.speedKmh && after.speedKmh > 250);
  r.free();
}
// Existing manual controls and clutch transitions, driven by real controller inputs.
{
  const r = createRig({ source });
  r.step(2);
  r.pulse();
  check('Manual shift blocked without clutch', r.snapshot().gear === 'N');
  const neutralBefore = r.snapshot();
  const rev = r.step(1, { accelerate: true });
  check('Neutral free rev with no drive torque', rev.rpm > neutralBefore.rpm + 1000 && rev.drivenWheelTorqueNm === 0);
  r.step(0.1, { clutch: true }); r.pulse();
  const open = r.snapshot();
  const release = [];
  for (let i = 0; i < 42; i++) release.push(compact(r.step(undefined, { clutch: false })));
  record('clutchRelease', { open, release });
  check('Clutch open transmits no torque', open.clutchEngagement === 0 && open.drivenWheelTorqueNm === 0);
  check('Bite point includes partial engagement', release.some(s => s.clutchEngagement > 0 && s.clutchEngagement < 1));
  check('Clutch reaches full engagement', release.at(-1).clutchEngagement === 1);
  r.free();
}
{
  const r = createRig({ source });
  r.step(2, { brake: true }); r.step(0.1, { clutch: true }); r.pulse();
  const stalled = r.step(4, { clutch: false });
  record('stall', stalled);
  check('Manual stall when stopped, in gear, clutch released', stalled.engineState === 'STALLED' && stalled.rpm === 0 && stalled.drivenWheelTorqueNm === 0);
  r.free();
}
{
  const r = createRig({ source });
  r.seed(4, 100);
  const before = r.snapshot();
  const coast = r.step(4, { accelerate: false });
  record('engineBraking', { before, coast });
  check('Manual closed-throttle engine braking preserved', coast.engineTorqueNm < 0 && coast.drivenWheelTorqueNm < 0 && coast.speedKmh < before.speedKmh);
  const brake = r.step(3, { brake: true });
  check('Foot brake acts on all wheels', brake.wheels.every(w => w.brakeTorqueNm !== 0) && brake.speedKmh < coast.speedKmh);
  r.free();
}
{
  const r = createRig({ source });
  r.seed(3, 80);
  const turn = r.step(0.6, { steerLeft: true });
  record('steeringSuspension', turn);
  check('Steering and lateral tire forces remain active', turn.effectiveSteeringAngleRad > 0 && turn.wheels.some(w => Math.abs(w.lateralForce) > 10) && turn.groundedWheels === 4);
  const handbrake = r.step(0.4, { steerLeft: false, accelerate: false, handbrake: true });
  check('Handbrake only applies brake torque on rear wheels', handbrake.wheels.slice(0, 2).every(w => w.brakeTorqueNm === 0) && handbrake.wheels.slice(2).every(w => w.brakeTorqueNm !== 0));
  r.free();
}
{
  const r = createRig({ source, type: 'automatic' });
  const parked = r.step(2, { accelerate: true });
  check('Automatic P holds and has no drive torque', parked.gear === 'P' && parked.speedKmh < 0.1 && parked.drivenWheelTorqueNm === 0);
  r.step(1, { accelerate: false }); r.pulse();
  const reverse = r.step(3);
  check('Automatic R creeps backward', reverse.gear === 'R' && reverse.position.z > 0 && reverse.drivenWheelTorqueNm < 0);
  r.pulse();
  const neutral = r.step(1);
  check('Automatic N decouples', neutral.gear === 'N' && neutral.drivenWheelTorqueNm === 0);
  r.pulse(); const creep = r.step(5);
  check('Automatic D creep and no stall', creep.gear === 'D1' && creep.speedKmh > 0.5 && creep.engineState === 'RUNNING');
  r.step(20, { accelerate: true });
  // Coast into the new safe kickdown window (including converter/RPM margin),
  // rather than expecting a kickdown at the old overlapping upshift boundary.
  r.step(10, { accelerate: false });
  const beforeKickdown = r.snapshot();
  r.step(0.6, { accelerate: true });
  const kickdown = r.snapshot();
  record('automaticModes', { parked, reverse, neutral, creep, beforeKickdown, kickdown });
  check('Automatic kickdown still works', Number(kickdown.gear.slice(1)) < Number(beforeKickdown.gear.slice(1)));
  const beforeBrake = r.snapshot();
  r.step(14, { accelerate: false, brake: true });
  const downshift = r.snapshot();
  record('automaticDownshift', { beforeBrake, downshift });
  check('Automatic brake/downshift and no stall', Number(downshift.gear.slice(1)) < Number(beforeBrake.gear.slice(1)) && downshift.engineState === 'RUNNING');
  r.free();
}
// Compare applied body-force projection and diagnostic sum over a real high-speed pull.
if (!recordingBaseline) {
  const r = createRig({ source }); r.seed(6, 220);
  const differences = [];
  for (let i = 0; i < 300; i++) {
    const s = r.step();
    const v = r.body.linvel();
    const forceAlongTravel = (s.bodyForce.x * v.x + s.bodyForce.z * v.z) / Math.hypot(v.x, v.z);
    differences.push(Math.abs(forceAlongTravel - s.appliedTravelForceN));
  }
  check('Telemetry matches actual summed Rapier force within 0.1 N', Math.max(...differences) < 0.1);
  record('forceDiagnosticErrorN', summarize(differences.map(error => ({ error }))));
  r.free();
}

if (!recordingBaseline) runFinalizationChecks({ check, record });
fs.writeFileSync(output, JSON.stringify(report, null, 2));
console.log(`${report.checks.filter(c => c.passed).length}/${report.checks.length} checks passed`);
for (const failed of report.checks.filter(c => !c.passed)) console.log('BASELINE:', failed.name);
