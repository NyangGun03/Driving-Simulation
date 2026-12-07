export type WheelId = 'frontLeft' | 'frontRight' | 'rearLeft' | 'rearRight';

export type WheelAxle = 'front' | 'rear';

export type WheelDefinition = {
  id: WheelId;
  axle: WheelAxle;
  localPosition: [number, number, number];
  canSteer: boolean;
  canDrive: boolean;
  hasHandbrake: boolean;
};

export type WheelPhysicsState = {
  id: WheelId;
  grounded: boolean;
  suspensionLength: number;
  suspensionCompression: number;
  suspensionVelocity: number;
  wheelLoad: number;
  steeringAngle: number;
  longitudinalVelocity: number;
  lateralVelocity: number;
  longitudinalForce: number;
  lateralForce: number;
  angularVelocity: number;
  angularPosition: number;
  surfaceSpeed: number;
  slipRatio: number;
  driveTorqueNm: number;
  brakeTorqueNm: number;
  tireTorqueNm: number;
  requestedDriveForceN: number;
  tireSlipForceN: number;
  gripLimitN: number;
  rollingResistanceN: number;
  bearingDragTorqueNm: number;
  rollingSyncTorqueNm: number;
};

export const wheelDefinitions: WheelDefinition[] = [
  {
    id: 'frontLeft',
    axle: 'front',
    localPosition: [-1.18, 0, -1.35],
    canSteer: true,
    canDrive: false,
    hasHandbrake: false,
  },
  {
    id: 'frontRight',
    axle: 'front',
    localPosition: [1.18, 0, -1.35],
    canSteer: true,
    canDrive: false,
    hasHandbrake: false,
  },
  {
    id: 'rearLeft',
    axle: 'rear',
    localPosition: [-1.18, 0, 1.35],
    canSteer: false,
    canDrive: true,
    hasHandbrake: true,
  },
  {
    id: 'rearRight',
    axle: 'rear',
    localPosition: [1.18, 0, 1.35],
    canSteer: false,
    canDrive: true,
    hasHandbrake: true,
  },
];

export function createInitialWheelPhysicsStates(): WheelPhysicsState[] {
  return wheelDefinitions.map((wheel) => ({
    id: wheel.id,
    grounded: false,
    suspensionLength: 0,
    suspensionCompression: 0,
    suspensionVelocity: 0,
    wheelLoad: 0,
    steeringAngle: 0,
    longitudinalVelocity: 0,
    lateralVelocity: 0,
    longitudinalForce: 0,
    lateralForce: 0,
    angularVelocity: 0,
    angularPosition: 0,
    surfaceSpeed: 0,
    slipRatio: 0,
    driveTorqueNm: 0,
    brakeTorqueNm: 0,
    tireTorqueNm: 0,
    requestedDriveForceN: 0,
    tireSlipForceN: 0,
    gripLimitN: 0,
    rollingResistanceN: 0,
    bearingDragTorqueNm: 0,
    rollingSyncTorqueNm: 0,
  }));
}
