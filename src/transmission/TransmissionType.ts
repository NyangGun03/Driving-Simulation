export type TransmissionType = 'manual' | 'automatic';

export type TransmissionUpdateInput = {
  dt: number;
  throttle: number;
  engineRPM: number;
  drivenWheelSpeed: number;
  vehicleForwardSpeed: number;
  gearUp: boolean;
  gearDown: boolean;
  clutchPedal: number;
};

export type CreepTorqueInput = {
  throttle: number;
  brake: number;
  engineState: string;
  vehicleForwardSpeed: number;
};

export interface Transmission {
  readonly type: TransmissionType;
  readonly label: 'MANUAL' | 'AUTOMATIC';
  reset(): void;
  update(input: TransmissionUpdateInput): void;
  getGearRatio(): number;
  getFinalDriveRatio(): number;
  getDisplayGear(): string;
  getSelector(): string | null;
  getInternalGear(): string | null;
  allowsDriveCoupling(): boolean;
  isParked(): boolean;
  getCreepTorque(input: CreepTorqueInput): number;
}
