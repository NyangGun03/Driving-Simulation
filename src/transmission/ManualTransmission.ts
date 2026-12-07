import { vehicleConfig } from '@/src/vehicle/vehicleConfig';
import { transmissionConfig, type ManualGear } from './transmissionConfig';
import type {
  CreepTorqueInput,
  Transmission,
  TransmissionUpdateInput,
} from './TransmissionType';

export class ManualTransmission implements Transmission {
  readonly type = 'manual';
  readonly label = 'MANUAL';
  private currentGear: ManualGear = transmissionConfig.manual.initialGear;

  reset() {
    this.currentGear = transmissionConfig.manual.initialGear;
  }

  update(input: TransmissionUpdateInput) {
    if (input.gearUp)
      this.shift(1, input.vehicleForwardSpeed, input.clutchPedal);
    if (input.gearDown) {
      this.shift(-1, input.vehicleForwardSpeed, input.clutchPedal);
    }
  }

  getGearRatio() {
    return transmissionConfig.manual.ratios[this.currentGear];
  }

  getFinalDriveRatio() {
    return transmissionConfig.manual.finalDrive;
  }

  getDisplayGear() {
    return this.currentGear;
  }

  getSelector() {
    return null;
  }

  getInternalGear() {
    return null;
  }

  allowsDriveCoupling() {
    return this.currentGear !== 'N';
  }

  isParked() {
    return false;
  }

  getCreepTorque(_: CreepTorqueInput) {
    return 0;
  }

  private shift(direction: -1 | 1, speed: number, clutchPedal: number) {
    const gearOrder = transmissionConfig.manual.gearOrder;
    const currentIndex = gearOrder.indexOf(this.currentGear);
    const nextGear = gearOrder[currentIndex + direction];
    if (!nextGear) return;

    const shiftNeedsClutch = nextGear !== 'N';
    const clutchReady =
      clutchPedal >=
      vehicleConfig.powertrain.manualClutch.shiftClutchPedalThreshold;
    const reverseBlocked =
      nextGear === 'R' &&
      Math.abs(speed) > transmissionConfig.manual.maxReverseSelectionSpeed;
    if (reverseBlocked || (shiftNeedsClutch && !clutchReady)) return;

    this.currentGear = nextGear;
  }
}
