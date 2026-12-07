import { engineConfig } from './engineConfig';
import { TorqueCurve } from './TorqueCurve';

export type EngineState = 'OFF' | 'RUNNING' | 'STALLED';

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const ratio = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return ratio * ratio * (3 - 2 * ratio);
}

export class Engine {
  readonly torqueCurve = new TorqueCurve(engineConfig.torqueCurve);
  state: EngineState = 'RUNNING';
  rpm = engineConfig.idleRPM;

  reset() {
    this.state = 'RUNNING';
    this.rpm = engineConfig.idleRPM;
  }

  stall() {
    this.state = 'STALLED';
    this.rpm = 0;
  }

  getRevLimiterFactor() {
    if (this.state !== 'RUNNING') return 0;
    return (
      1 -
      smoothstep(
        engineConfig.limiterStartRPM,
        engineConfig.limiterCutRPM,
        this.rpm,
      )
    );
  }

  getCombustionTorque(throttle: number) {
    if (this.state !== 'RUNNING') return 0;
    return (
      this.torqueCurve.sample(this.rpm) * throttle * this.getRevLimiterFactor()
    );
  }

  getIdleControlTorque(throttle: number) {
    if (this.state !== 'RUNNING' || throttle > 0.08) return 0;

    const rpmError = engineConfig.idleRPM + 80 - this.rpm;
    return clamp(
      (rpmError / engineConfig.idleControlRangeRPM) *
        engineConfig.idleControlTorqueNm,
      0,
      engineConfig.idleControlTorqueNm,
    );
  }

  getInternalDragTorque(throttle: number) {
    if (this.state !== 'RUNNING') return 0;

    const closedThrottleRatio = 1 - clamp(throttle, 0, 1);
    const frictionTorque =
      engineConfig.frictionTorqueNm +
      (this.rpm / 1000) * engineConfig.frictionTorquePer1000RPM;
    const engineBrakeRatio = clamp(
      (this.rpm - engineConfig.idleRPM) /
        (engineConfig.redlineRPM - engineConfig.idleRPM),
      0,
      1,
    );
    const pumpingLoss =
      engineConfig.closedThrottleBrakeTorqueNm * engineBrakeRatio;

    return (frictionTorque + pumpingLoss) * closedThrottleRatio;
  }

  integrateRPM(netTorqueNm: number, dt: number) {
    if (this.state !== 'RUNNING') {
      this.rpm = 0;
      return this.rpm;
    }

    const angularAcceleration = netTorqueNm / engineConfig.engineInertia;
    const rpmDelta = (angularAcceleration * dt * 60) / (Math.PI * 2);
    const maxRPMDelta = engineConfig.maxRPMChangePerSecond * dt;
    this.rpm = this.clampRunningRPM(
      this.rpm + clamp(rpmDelta, -maxRPMDelta, maxRPMDelta),
    );
    return this.rpm;
  }

  clampRunningRPM(rpm: number) {
    if (this.state !== 'RUNNING') return 0;
    return clamp(rpm, 0, engineConfig.redlineRPM);
  }
}
