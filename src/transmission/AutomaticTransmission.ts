import { drivetrainRPMFromSpeed } from '@/src/powertrain/drivetrainMath';
import { engineConfig } from '@/src/powertrain/engineConfig';
import { TorqueCurve } from '@/src/powertrain/TorqueCurve';
import {
  transmissionConfig,
  type AutomaticDriveGear,
  type AutomaticSelector,
} from './transmissionConfig';
import type {
  CreepTorqueInput,
  Transmission,
  TransmissionUpdateInput,
} from './TransmissionType';

export class AutomaticTransmission implements Transmission {
  readonly type = 'automatic';
  readonly label = 'AUTOMATIC';
  private selector: AutomaticSelector =
    transmissionConfig.automatic.initialSelector;
  private driveGear: AutomaticDriveGear =
    transmissionConfig.automatic.initialDriveGear;
  private shiftDelay = 0;
  private oppositeShiftHold = 0;
  private lastShiftDirection: -1 | 0 | 1 = 0;
  private readonly torqueCurve = new TorqueCurve(engineConfig.torqueCurve);

  reset() {
    this.selector = transmissionConfig.automatic.initialSelector;
    this.driveGear = transmissionConfig.automatic.initialDriveGear;
    this.shiftDelay = 0;
    this.oppositeShiftHold = 0;
    this.lastShiftDirection = 0;
  }

  update(input: TransmissionUpdateInput) {
    this.shiftDelay = Math.max(0, this.shiftDelay - input.dt);
    this.oppositeShiftHold = Math.max(0, this.oppositeShiftHold - input.dt);
    if (input.gearUp) this.shiftSelector(1, input.vehicleForwardSpeed);
    if (input.gearDown) this.shiftSelector(-1, input.vehicleForwardSpeed);

    if (this.selector !== 'D') return;
    this.updateDriveGear(input);
  }

  getShiftDebugState() {
    return {
      shiftCooldownRemaining: this.shiftDelay,
      oppositeShiftHoldRemaining: this.oppositeShiftHold,
      lastShiftDirection: this.lastShiftDirection,
    };
  }

  getGearRatio() {
    if (this.selector === 'P' || this.selector === 'N') return 0;
    if (this.selector === 'R') return transmissionConfig.automatic.ratios.R;
    return transmissionConfig.automatic.ratios[`${this.driveGear}`];
  }

  getFinalDriveRatio() {
    return transmissionConfig.automatic.finalDrive;
  }

  getDisplayGear() {
    if (this.selector === 'D') return `D${this.driveGear}`;
    return this.selector;
  }

  getSelector() {
    return this.selector;
  }

  getInternalGear() {
    return this.selector === 'D' ? `D${this.driveGear}` : null;
  }

  allowsDriveCoupling() {
    return this.selector === 'R' || this.selector === 'D';
  }

  isParked() {
    return this.selector === 'P';
  }

  getCreepTorque({
    throttle,
    brake,
    engineState,
    vehicleForwardSpeed,
  }: CreepTorqueInput) {
    if (
      engineState !== 'RUNNING' ||
      throttle > 0.04 ||
      brake > 0.04 ||
      (this.selector !== 'D' && this.selector !== 'R')
    ) {
      return 0;
    }

    if (this.selector === 'D') {
      const target = transmissionConfig.automatic.creepTargetForwardSpeed;
      if (vehicleForwardSpeed >= target) return 0;
      return (
        transmissionConfig.automatic.creepTorqueNm *
        Math.max(0, 1 - Math.max(vehicleForwardSpeed, 0) / target)
      );
    }

    const target = transmissionConfig.automatic.creepTargetReverseSpeed;
    if (vehicleForwardSpeed <= target) return 0;
    return (
      -transmissionConfig.automatic.creepTorqueNm *
      Math.max(0, 1 - Math.max(-vehicleForwardSpeed, 0) / Math.abs(target))
    );
  }

  private shiftSelector(direction: -1 | 1, speed: number) {
    const selectorOrder = transmissionConfig.automatic.selectorOrder;
    const currentIndex = selectorOrder.indexOf(this.selector);
    const nextSelector = selectorOrder[currentIndex + direction];
    if (!nextSelector) return;

    const locksDriveline = nextSelector === 'P' || nextSelector === 'R';
    if (
      locksDriveline &&
      Math.abs(speed) > transmissionConfig.automatic.maxReverseSelectionSpeed
    ) {
      return;
    }

    this.selector = nextSelector;
    this.shiftDelay = transmissionConfig.automatic.minimumShiftDelay;
    this.oppositeShiftHold = 0;
    this.lastShiftDirection = 0;
  }

  private updateDriveGear({
    throttle,
    engineRPM,
    drivenWheelSpeed,
    vehicleForwardSpeed,
  }: TransmissionUpdateInput) {
    if (this.shiftDelay > 0) return;

    const throttleFactor = Math.max(0, Math.min(throttle, 1)) ** 1.25;
    const upshiftRPM =
      transmissionConfig.automatic.lightThrottleUpshiftRPM +
      (transmissionConfig.automatic.heavyThrottleUpshiftRPM -
        transmissionConfig.automatic.lightThrottleUpshiftRPM) *
        throttleFactor;
    const downshiftRPM =
      transmissionConfig.automatic.lightThrottleDownshiftRPM +
      (transmissionConfig.automatic.heavyThrottleDownshiftRPM -
        transmissionConfig.automatic.lightThrottleDownshiftRPM) *
        throttleFactor;

    const lowerGearRPM = this.predictLowerGearRPM(
      engineRPM,
      drivenWheelSpeed,
      vehicleForwardSpeed,
    );
    const safeDownshift =
      this.driveGear > 1 &&
      lowerGearRPM <
        engineConfig.redlineRPM -
          transmissionConfig.automatic.downshiftRedlineMarginRPM;
    const bogging = engineRPM < transmissionConfig.automatic.bogDownshiftRPM;
    const canDownshift =
      safeDownshift && this.allowsShiftDirection(-1, bogging);

    if (
      canDownshift &&
      this.shouldKickDown(throttle, engineRPM, lowerGearRPM, upshiftRPM)
    ) {
      this.changeDriveGear(-1);
      return;
    }

    // Retain the STEP 4 road-RPM gate for D5/D6 and apply the same hysteresis
    // to lower gears. Converter RPM alone can rise without corresponding road
    // speed and trigger an upshift into the previous gear's kickdown region.
    const upshiftWouldKickDown =
      throttle >= transmissionConfig.automatic.kickdownThrottle &&
      estimateEngineRPM(vehicleForwardSpeed, this.getGearRatio()) <
        transmissionConfig.automatic.kickdownMaximumRPMAfterShift;
    if (
      engineRPM > upshiftRPM &&
      this.driveGear < 6 &&
      !upshiftWouldKickDown &&
      this.allowsShiftDirection(1)
    ) {
      this.changeDriveGear(1);
      return;
    }

    if (engineRPM < downshiftRPM && canDownshift) {
      this.changeDriveGear(-1);
    }
  }

  private allowsShiftDirection(direction: -1 | 1, bogging = false) {
    return (
      bogging ||
      direction !== -this.lastShiftDirection ||
      this.oppositeShiftHold <= 0
    );
  }

  private changeDriveGear(direction: -1 | 1) {
    this.driveGear = (this.driveGear + direction) as AutomaticDriveGear;
    this.lastShiftDirection = direction;
    this.shiftDelay = transmissionConfig.automatic.minimumShiftDelay;
    this.oppositeShiftHold =
      transmissionConfig.automatic.oppositeShiftHoldSeconds;
  }

  private predictLowerGearRPM(
    engineRPM: number,
    drivenWheelSpeed: number,
    vehicleForwardSpeed: number,
  ) {
    if (this.driveGear <= 1) return Infinity;
    const lowerRatio =
      transmissionConfig.automatic.ratios[
        `${this.driveGear - 1}` as `${AutomaticDriveGear}`
      ];
    // Conservatively include converter/wheel slip rather than assuming an
    // already coupled engine. Also protect against wheel-speed undersampling.
    return Math.max(
      estimateEngineRPM(drivenWheelSpeed, lowerRatio),
      estimateEngineRPM(vehicleForwardSpeed, lowerRatio),
      (engineRPM * lowerRatio) / this.getGearRatio(),
    );
  }

  private shouldKickDown(
    throttle: number,
    engineRPM: number,
    lowerGearRPM: number,
    upshiftRPM: number,
  ) {
    if (
      throttle < transmissionConfig.automatic.kickdownThrottle ||
      this.driveGear <= 1
    ) {
      return false;
    }

    const config = transmissionConfig.automatic;
    // A kickdown must land below the next upshift boundary, not just below
    // redline. This separates the two decisions even at constant WOT.
    if (
      lowerGearRPM >=
      Math.min(
        config.kickdownMaximumRPMAfterShift,
        upshiftRPM - config.kickdownUpshiftMarginRPM,
      )
    )
      return false;
    const lowerRatio =
      config.ratios[`${this.driveGear - 1}` as `${AutomaticDriveGear}`];
    const currentTorque =
      this.torqueCurve.sample(engineRPM) * this.getGearRatio();
    const lowerTorque = this.torqueCurve.sample(lowerGearRPM) * lowerRatio;
    return lowerTorque > currentTorque * config.kickdownMinimumTorqueGain;
  }
}

function estimateEngineRPM(drivenWheelSpeed: number, gearRatio: number) {
  return drivetrainRPMFromSpeed(
    drivenWheelSpeed,
    gearRatio,
    transmissionConfig.automatic.finalDrive,
  );
}
