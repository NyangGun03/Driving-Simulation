import type { TorqueCurvePoint } from './TorqueCurve';

export const engineTorqueCurve: TorqueCurvePoint[] = [
  { rpm: 850, torqueNm: 92 },
  { rpm: 1000, torqueNm: 118 },
  { rpm: 2000, torqueNm: 168 },
  { rpm: 3000, torqueNm: 215 },
  { rpm: 4000, torqueNm: 248 },
  { rpm: 5000, torqueNm: 270 },
  { rpm: 6000, torqueNm: 282 },
  { rpm: 7000, torqueNm: 272 },
  { rpm: 7500, torqueNm: 220 },
];

export const engineConfig = {
  idleRPM: 850,
  stallRPM: 520,
  redlineRPM: 7500,
  engineInertia: 0.22,
  maxRPMChangePerSecond: 13000,
  frictionTorqueNm: 13,
  frictionTorquePer1000RPM: 5.8,
  idleControlTorqueNm: 170,
  idleControlRangeRPM: 420,
  closedThrottleBrakeTorqueNm: 38,
  limiterStartRPM: 7490,
  limiterCutRPM: 7500,
  torqueCurve: engineTorqueCurve,
};
