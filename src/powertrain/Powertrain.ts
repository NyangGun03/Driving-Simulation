import type { DrivingInput } from '@/src/input/useKeyboardControls';
import type { Transmission } from '@/src/transmission/TransmissionType';
import { vehicleConfig } from '@/src/vehicle/vehicleConfig';
import { Engine } from './Engine';
import { engineConfig } from './engineConfig';
import { drivetrainRPMFromSpeed } from './drivetrainMath';

export type PowertrainOutput = {
  torqueSampleRPM: number;
  combustionTorqueNm: number;
  internalDragTorqueNm: number;
  revLimiterFactor: number;
  engineRPM: number;
  engineState: string;
  engineTorqueNm: number;
  clutchPedal: number;
  clutchEngagement: number;
  clutchCapacityNm: number;
  clutchTorqueNm: number;
  clutchSlipRPM: number;
  drivenWheelTorqueNm: number;
  drivenWheelForceN: number;
  drivetrainRPM: number;
};

type PowertrainUpdateInput = {
  dt: number;
  throttle: number;
  brake: number;
  input: DrivingInput;
  transmission: Transmission;
  drivenWheelSpeed: number;
  vehicleForwardSpeed: number;
};

type DrivetrainTorque = {
  transferredCrankTorqueNm: number;
  engineLoadTorqueNm: number;
  clutchCapacityNm: number;
  clutchSlipRPM: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * clamp(t, 0, 1);
}

function moveToward(value: number, target: number, amount: number) {
  if (value < target) return Math.min(value + amount, target);
  if (value > target) return Math.max(value - amount, target);
  return target;
}

function clutchEngagementFromPedal(pedal: number) {
  const { bitePoint, fullEngagementPoint, engagementExponent } =
    vehicleConfig.powertrain.manualClutch;

  if (pedal >= bitePoint) return 0;
  if (pedal <= fullEngagementPoint) return 1;

  const ratio = (bitePoint - pedal) / (bitePoint - fullEngagementPoint);
  return clamp(ratio, 0, 1) ** engagementExponent;
}

function clutchPedalForInput(current: number, pressed: boolean, dt: number) {
  const { pedalPressSpeed, pedalReleaseSpeed } =
    vehicleConfig.powertrain.manualClutch;
  return moveToward(
    current,
    pressed ? 1 : 0,
    (pressed ? pedalPressSpeed : pedalReleaseSpeed) * dt,
  );
}

function computeManualTransferredCrankTorque(
  engineTorqueNm: number,
  engineRPM: number,
  drivetrainRPM: number,
  clutchEngagement: number,
  throttle: number,
): DrivetrainTorque {
  const clutch = vehicleConfig.powertrain.manualClutch;
  const capacity = clutch.maxTransferTorqueNm * clutchEngagement;
  if (capacity <= 0) {
    return {
      transferredCrankTorqueNm: 0,
      engineLoadTorqueNm: 0,
      clutchCapacityNm: 0,
      clutchSlipRPM: 0,
    };
  }

  const slipRPM = engineRPM - drivetrainRPM;
  if (clutchEngagement >= clutch.lockEngagementThreshold) {
    const transferredCrankTorqueNm = clamp(engineTorqueNm, -capacity, capacity);
    return {
      transferredCrankTorqueNm,
      engineLoadTorqueNm: transferredCrankTorqueNm,
      clutchCapacityNm: capacity,
      clutchSlipRPM: slipRPM,
    };
  }

  const couplingCapacity =
    capacity * lerp(0.06, 1, Math.sqrt(clamp(throttle, 0, 1)));
  const couplingTorque = clamp(
    slipRPM * clutch.torqueStiffnessNmPerRPM,
    -couplingCapacity,
    couplingCapacity,
  );
  const directEngineTorque = engineTorqueNm * clutchEngagement;
  const transferredCrankTorqueNm = clamp(
    directEngineTorque + couplingTorque,
    -capacity,
    capacity,
  );

  return {
    transferredCrankTorqueNm,
    engineLoadTorqueNm: transferredCrankTorqueNm,
    clutchCapacityNm: capacity,
    clutchSlipRPM: slipRPM,
  };
}

function computeAutomaticTransferredCrankTorque(
  engineTorqueNm: number,
  engineRPM: number,
  drivetrainRPM: number,
  throttle: number,
  coupledHighGear: boolean,
): DrivetrainTorque {
  const converter = vehicleConfig.powertrain.torqueConverter;
  const throttleCapacity =
    converter.idleSlipTorqueNm +
    (converter.maxTransferTorqueNm - converter.idleSlipTorqueNm) *
      clamp(throttle, 0, 1);
  const slipRPM = engineRPM - drivetrainRPM;
  if (coupledHighGear) {
    // D5/D6 represent a coupled cruising shaft. The old converter added slip
    // torque indefinitely at high speed (~1.65x crank torque at steady WOT).
    // Match output and engine reaction; retain the existing RPM sync and the
    // STEP 3 low-gear converter/creep behaviour.
    const transferredCrankTorqueNm = clamp(engineTorqueNm, -throttleCapacity, throttleCapacity);
    return { transferredCrankTorqueNm, engineLoadTorqueNm: transferredCrankTorqueNm,
      clutchCapacityNm: throttleCapacity, clutchSlipRPM: slipRPM };
  }
  const couplingTorque = clamp(
    slipRPM * converter.torqueStiffnessNmPerRPM,
    -throttleCapacity,
    throttleCapacity,
  );

  const transferredCrankTorqueNm = clamp(
    engineTorqueNm + couplingTorque,
    -throttleCapacity,
    throttleCapacity,
  );

  return {
    transferredCrankTorqueNm,
    engineLoadTorqueNm: couplingTorque,
    clutchCapacityNm: throttleCapacity,
    clutchSlipRPM: slipRPM,
  };
}

function computeManualIdleCrawlWheelTorque({
  throttle,
  brake,
  handbrake,
  gearRatio,
  clutchEngagement,
  vehicleForwardSpeed,
}: {
  throttle: number;
  brake: number;
  handbrake: boolean;
  gearRatio: number;
  clutchEngagement: number;
  vehicleForwardSpeed: number;
}) {
  if (
    gearRatio === 0 ||
    handbrake ||
    throttle > vehicleConfig.powertrain.manualIdleCrawlThrottleLimit ||
    brake > 0.04 ||
    clutchEngagement < 0.35
  ) {
    return 0;
  }

  const direction = Math.sign(gearRatio);
  const signedSpeed = vehicleForwardSpeed * direction;
  const targetSpeed = vehicleConfig.powertrain.manualIdleCrawlTargetSpeed;
  if (signedSpeed >= targetSpeed) return 0;

  const speedFactor = clamp(1 - Math.max(signedSpeed, 0) / targetSpeed, 0, 1);
  return (
    direction *
    vehicleConfig.powertrain.manualIdleCrawlTorqueNm *
    clutchEngagement *
    speedFactor
  );
}

export class Powertrain {
  readonly engine = new Engine();
  clutchPedal = 0;
  private stallTimer = 0;
  private output: PowertrainOutput = {
    torqueSampleRPM: engineConfig.idleRPM,
    combustionTorqueNm: 0,
    internalDragTorqueNm: 0,
    revLimiterFactor: 1,
    engineRPM: engineConfig.idleRPM,
    engineState: 'RUNNING',
    engineTorqueNm: 0,
    clutchPedal: 0,
    clutchEngagement: 0,
    clutchCapacityNm: 0,
    clutchTorqueNm: 0,
    clutchSlipRPM: 0,
    drivenWheelTorqueNm: 0,
    drivenWheelForceN: 0,
    drivetrainRPM: 0,
  };

  reset() {
    this.engine.reset();
    this.clutchPedal = 0;
    this.stallTimer = 0;
    this.output = {
      torqueSampleRPM: this.engine.rpm,
      combustionTorqueNm: 0,
      internalDragTorqueNm: 0,
      revLimiterFactor: 1,
      engineRPM: this.engine.rpm,
      engineState: this.engine.state,
      engineTorqueNm: 0,
      clutchPedal: this.clutchPedal,
      clutchEngagement: 0,
      clutchCapacityNm: 0,
      clutchTorqueNm: 0,
      clutchSlipRPM: 0,
      drivenWheelTorqueNm: 0,
      drivenWheelForceN: 0,
      drivetrainRPM: 0,
    };
  }

  update({
    dt,
    throttle,
    brake,
    input,
    transmission,
    drivenWheelSpeed,
    vehicleForwardSpeed,
  }: PowertrainUpdateInput) {
    const gearRatio = transmission.getGearRatio();
    const finalDrive = transmission.getFinalDriveRatio();
    const drivetrainRPM =
      gearRatio === 0
        ? 0
        : drivetrainRPMFromSpeed(drivenWheelSpeed, gearRatio, finalDrive);

    if (transmission.type === 'manual') {
      this.clutchPedal = clutchPedalForInput(
        this.clutchPedal,
        input.clutch,
        dt,
      );
    } else {
      this.clutchPedal = 0;
    }

    const manualClutchEngagement =
      transmission.type === 'manual'
        ? clutchEngagementFromPedal(this.clutchPedal)
        : 1;
    const clutchEngagement = transmission.allowsDriveCoupling()
      ? manualClutchEngagement
      : 0;

    if (this.engine.state === 'STALLED') {
      this.output = {
        torqueSampleRPM: 0,
        combustionTorqueNm: 0,
        internalDragTorqueNm: 0,
        revLimiterFactor: 0,
        engineRPM: 0,
        engineState: this.engine.state,
        engineTorqueNm: 0,
        clutchPedal: this.clutchPedal,
        clutchEngagement,
        clutchCapacityNm: 0,
        clutchTorqueNm: 0,
        clutchSlipRPM: 0,
        drivenWheelTorqueNm: 0,
        drivenWheelForceN: 0,
        drivetrainRPM,
      };
      return this.output;
    }

    // Torque is sampled before RPM integration; expose this RPM separately so
    // shift telemetry never pairs old-step torque with new-step RPM.
    const torqueSampleRPM = this.engine.rpm;
    const revLimiterFactor = this.engine.getRevLimiterFactor();
    const combustionTorque = this.engine.getCombustionTorque(throttle);
    const idleTorque = this.engine.getIdleControlTorque(throttle);
    const internalDragTorque = this.engine.getInternalDragTorque(throttle);
    let engineTorqueNm = combustionTorque + idleTorque - internalDragTorque;

    let transferredCrankTorque = 0;
    let engineLoadTorque = 0;
    let clutchCapacityNm = 0;
    let clutchSlipRPM = 0;
    if (gearRatio !== 0 && clutchEngagement > 0) {
      const clutchTorque =
        transmission.type === 'automatic'
          ? computeAutomaticTransferredCrankTorque(
              engineTorqueNm,
              this.engine.rpm,
              drivetrainRPM,
              throttle,
              transmission.getInternalGear() === 'D5' || transmission.getInternalGear() === 'D6',
            )
          : computeManualTransferredCrankTorque(
              engineTorqueNm,
              this.engine.rpm,
              drivetrainRPM,
              clutchEngagement,
              throttle,
            );
      transferredCrankTorque = clutchTorque.transferredCrankTorqueNm;
      engineLoadTorque = clutchTorque.engineLoadTorqueNm;
      clutchCapacityNm = clutchTorque.clutchCapacityNm;
      clutchSlipRPM = clutchTorque.clutchSlipRPM;
    }

    this.engine.integrateRPM(engineTorqueNm - engineLoadTorque, dt);

    if (
      transmission.type === 'automatic' &&
      transmission.allowsDriveCoupling()
    ) {
      const converter = vehicleConfig.powertrain.torqueConverter;
      const lowSpeedStallRatio = clamp(
        1 - Math.abs(vehicleForwardSpeed) / 9,
        0,
        1,
      );
      const stallTargetRPM = lerp(
        engineConfig.idleRPM,
        converter.stallRPM,
        clamp(
          (throttle - converter.stallThrottleThreshold) /
            (1 - converter.stallThrottleThreshold),
          0,
          1,
        ) * lowSpeedStallRatio,
      );
      this.engine.rpm = this.engine.clampRunningRPM(
        Math.max(this.engine.rpm, stallTargetRPM),
      );
    }

    this.applyDrivetrainRPMCoupling({
      dt,
      throttle,
      brake,
      handbrake: input.handbrake,
      transmission,
      gearRatio,
      clutchEngagement,
      drivetrainRPM,
      vehicleForwardSpeed,
    });

    let totalDrivenWheelTorque =
      transferredCrankTorque *
      gearRatio *
      finalDrive *
      vehicleConfig.powertrain.drivetrainEfficiency;
    if (transmission.type === 'manual' && this.engine.state === 'RUNNING') {
      totalDrivenWheelTorque += computeManualIdleCrawlWheelTorque({
        throttle,
        brake,
        handbrake: input.handbrake,
        gearRatio,
        clutchEngagement,
        vehicleForwardSpeed,
      });
    }

    if (input.handbrake && throttle < 0.08) {
      totalDrivenWheelTorque = 0;
    }

    const rawCreepTorque = transmission.getCreepTorque({
      throttle,
      brake,
      engineState: this.engine.state,
      vehicleForwardSpeed,
    });
    const creepTorque = input.handbrake && throttle < 0.08 ? 0 : rawCreepTorque;

    const stalled = this.updateStallState({
      dt,
      throttle,
      gearRatio,
      clutchEngagement,
      vehicleForwardSpeed,
    });

    if (stalled) {
      engineTorqueNm = 0;
      totalDrivenWheelTorque = 0;
    }

    const drivenWheelTorqueNm =
      totalDrivenWheelTorque +
      (this.engine.state === 'RUNNING' ? creepTorque : 0);
    const drivenWheelForceN =
      drivenWheelTorqueNm / vehicleConfig.wheels.physicsRadius;

    this.output = {
      torqueSampleRPM,
      combustionTorqueNm: combustionTorque,
      internalDragTorqueNm: internalDragTorque,
      revLimiterFactor,
      engineRPM: this.engine.rpm,
      engineState: this.engine.state,
      engineTorqueNm,
      clutchPedal: this.clutchPedal,
      clutchEngagement,
      clutchCapacityNm,
      clutchTorqueNm: transferredCrankTorque,
      clutchSlipRPM,
      drivenWheelTorqueNm,
      drivenWheelForceN,
      drivetrainRPM,
    };
    return this.output;
  }

  getOutput() {
    return this.output;
  }

  private applyDrivetrainRPMCoupling({
    dt,
    throttle,
    brake,
    handbrake,
    transmission,
    gearRatio,
    clutchEngagement,
    drivetrainRPM,
    vehicleForwardSpeed,
  }: {
    dt: number;
    throttle: number;
    brake: number;
    handbrake: boolean;
    transmission: Transmission;
    gearRatio: number;
    clutchEngagement: number;
    drivetrainRPM: number;
    vehicleForwardSpeed: number;
  }) {
    if (
      this.engine.state !== 'RUNNING' ||
      gearRatio === 0 ||
      clutchEngagement <= 0
    ) {
      return;
    }

    const lowGearIdleProtectionRPM =
      transmission.type === 'manual' &&
      Math.abs(gearRatio) >= 4 &&
      brake < 0.04 &&
      !handbrake &&
      Math.abs(vehicleForwardSpeed) <
        vehicleConfig.powertrain.manualIdleCrawlTargetSpeed * 1.25 &&
      (throttle < vehicleConfig.powertrain.manualIdleCrawlThrottleLimit ||
        throttle > 0.12)
        ? engineConfig.idleRPM *
          vehicleConfig.powertrain.manualAntiStallRPMRatio
        : 0;
    const targetRPM = Math.max(drivetrainRPM, lowGearIdleProtectionRPM);
    const syncRate =
      transmission.type === 'automatic'
        ? vehicleConfig.powertrain.automaticRPMSyncRate
        : clutchEngagement >=
            vehicleConfig.powertrain.manualClutch.lockEngagementThreshold
          ? vehicleConfig.powertrain.manualClutch.lockSyncRate
          : vehicleConfig.powertrain.manualRPMSyncRate * clutchEngagement;
    const maxSync =
      transmission.type === 'automatic'
        ? 0.16
        : clutchEngagement >=
            vehicleConfig.powertrain.manualClutch.lockEngagementThreshold
          ? 0.58
          : 0.24;
    const sync = Math.min(syncRate * dt, maxSync);
    const rpmCorrection =
      transmission.type === 'manual' &&
      clutchEngagement >=
        vehicleConfig.powertrain.manualClutch.lockEngagementThreshold
        ? clamp(
            (targetRPM - this.engine.rpm) * sync,
            -vehicleConfig.powertrain.manualClutch
              .lockMaxRPMCorrectionPerSecond * dt,
            vehicleConfig.powertrain.manualClutch
              .lockMaxRPMCorrectionPerSecond * dt,
          )
        : (targetRPM - this.engine.rpm) * sync;

    this.engine.rpm = this.engine.clampRunningRPM(
      this.engine.rpm + rpmCorrection,
    );
  }

  private updateStallState({
    dt,
    throttle,
    gearRatio,
    clutchEngagement,
    vehicleForwardSpeed,
  }: {
    dt: number;
    throttle: number;
    gearRatio: number;
    clutchEngagement: number;
    vehicleForwardSpeed: number;
  }) {
    const shouldAccumulateStall =
      this.engine.state === 'RUNNING' &&
      gearRatio !== 0 &&
      clutchEngagement > vehicleConfig.powertrain.stallClutchEngagement &&
      Math.abs(vehicleForwardSpeed) < vehicleConfig.powertrain.stallSpeed &&
      throttle < vehicleConfig.powertrain.stallThrottleLimit &&
      this.engine.rpm < engineConfig.stallRPM;

    this.stallTimer = shouldAccumulateStall ? this.stallTimer + dt : 0;
    if (this.stallTimer >= vehicleConfig.powertrain.stallDelay) {
      this.engine.stall();
      this.stallTimer = 0;
      return true;
    }

    return false;
  }
}
