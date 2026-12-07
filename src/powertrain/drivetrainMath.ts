import { vehicleConfig } from '@/src/vehicle/vehicleConfig';

/** Signed wheel surface speed (m/s) -> positive crank RPM, including reverse. */
export function drivetrainRPMFromSpeed(speedMs: number, ratio: number, finalDrive: number) {
  return Math.max(0, speedMs / vehicleConfig.wheels.physicsRadius * ratio * finalDrive * 60 / (2 * Math.PI));
}

/** Kinematic ceiling only: ignores slip, losses, available torque and limiter. */
export function theoreticalSpeedKmh(rpm: number, ratio: number, finalDrive: number) {
  if (ratio === 0) return 0;
  return rpm * 2 * Math.PI * vehicleConfig.wheels.physicsRadius / (Math.abs(ratio) * finalDrive * 60) * 3.6;
}
