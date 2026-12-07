import type { RefObject } from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { useBeforePhysicsStep, useRapier } from '@react-three/rapier';
import type { RapierRigidBody } from '@react-three/rapier';
import { Quaternion, Vector3 } from 'three';
import type { DrivingInput } from '@/src/input/useKeyboardControls';
import { Powertrain } from '@/src/powertrain/Powertrain';
import { engineConfig } from '@/src/powertrain/engineConfig';
import { theoreticalSpeedKmh } from '@/src/powertrain/drivetrainMath';
import type { Transmission } from '@/src/transmission/TransmissionType';
import { vehicleConfig } from './vehicleConfig';
import type { VehicleDebugState } from './vehicleState';
import {
  createInitialWheelPhysicsStates,
  wheelDefinitions,
  type WheelPhysicsState,
} from './wheelPhysics';

type VehicleControllerProps = {
  bodyRef: RefObject<RapierRigidBody | null>;
  input: DrivingInput;
  transmission: Transmission;
  wheelStatesRef: RefObject<WheelPhysicsState[]>;
  onVehicleStateChange: (state: VehicleDebugState) => void;
};

const bodyForward = new Vector3();
const bodyRight = new Vector3();
const bodyUp = new Vector3();
const bodyDown = new Vector3();
const localWheelPosition = new Vector3();
const wheelWorldPosition = new Vector3();
const wheelContactPoint = new Vector3();
const wheelForward = new Vector3();
const wheelRight = new Vector3();
const pointVelocity = new Vector3();
const horizontalVelocity = new Vector3();
const travelDirection = new Vector3();
const force = new Vector3();
const rotation = new Quaternion();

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

function signedOpposingForce(
  velocity: number,
  maxForce: number,
  dampingForce: number,
) {
  if (Math.abs(velocity) < vehicleConfig.controls.brakeStopSpeed) {
    return -velocity * dampingForce;
  }

  return -Math.sign(velocity) * maxForce;
}

function signedOpposingWheelTorque(
  angularVelocity: number,
  longitudinalVelocity: number,
  maxTorque: number,
) {
  if (maxTorque <= 0) return 0;

  const rollingAngularVelocity =
    longitudinalVelocity / vehicleConfig.wheels.physicsRadius;
  const reference =
    Math.abs(angularVelocity) > 0.4 ? angularVelocity : rollingAngularVelocity;

  if (Math.abs(reference) < 0.4) {
    return -reference * vehicleConfig.controls.brakeAngularDampingTorque;
  }

  return -Math.sign(reference) * maxTorque;
}

function calculateSlipRatio(
  surfaceSpeed: number,
  longitudinalVelocity: number,
) {
  const denominator = Math.max(
    Math.abs(surfaceSpeed),
    Math.abs(longitudinalVelocity),
    vehicleConfig.controls.slipRatioEpsilon,
  );

  return clamp((surfaceSpeed - longitudinalVelocity) / denominator, -3, 3);
}

function calculateLongitudinalTireForce(
  slipRatio: number,
  maxLongitudinalForce: number,
) {
  const absSlip = Math.abs(slipRatio);
  if (absSlip < 0.0001) return 0;

  const builtForce = Math.tanh(
    absSlip * vehicleConfig.controls.longitudinalSlipStiffness,
  );
  const slideFade = clamp(
    (absSlip - vehicleConfig.controls.longitudinalPeakSlipRatio) /
      (1 - vehicleConfig.controls.longitudinalPeakSlipRatio),
    0,
    1,
  );
  const slidingGrip =
    1 -
    (1 - vehicleConfig.controls.longitudinalSlideGripMultiplier) * slideFade;

  return Math.sign(slipRatio) * maxLongitudinalForce * builtForce * slidingGrip;
}

function calculateFreeRollingWheelForce({
  angularVelocity,
  longitudinalVelocity,
  dt,
}: {
  angularVelocity: number;
  longitudinalVelocity: number;
  dt: number;
}) {
  if (dt <= 0) return 0;

  const radius = vehicleConfig.wheels.physicsRadius;
  const rollingAngularVelocity = longitudinalVelocity / radius;
  const angularError = rollingAngularVelocity - angularVelocity;
  const syncTorqueNm = clamp(
    (angularError * vehicleConfig.controls.wheelInertia) / dt,
    -vehicleConfig.controls.freeRollingWheelSyncTorqueNm,
    vehicleConfig.controls.freeRollingWheelSyncTorqueNm,
  );

  return -syncTorqueNm / radius;
}

function integrateWheelAngularVelocity({
  angularVelocity,
  driveTorqueNm,
  brakeTorqueNm,
  tireForce,
  dt,
}: {
  angularVelocity: number;
  driveTorqueNm: number;
  brakeTorqueNm: number;
  tireForce: number;
  dt: number;
}) {
  const tireTorqueNm =
    -tireForce * vehicleConfig.wheels.physicsRadius;
  const bearingTorqueNm =
    -angularVelocity * vehicleConfig.controls.wheelBearingDragTorque;
  const netTorqueNm =
    driveTorqueNm + brakeTorqueNm + tireTorqueNm + bearingTorqueNm;
  const angularAcceleration = netTorqueNm / vehicleConfig.controls.wheelInertia;
  const nextAngularVelocity = clamp(
    angularVelocity + angularAcceleration * dt,
    -vehicleConfig.controls.maxWheelAngularVelocity,
    vehicleConfig.controls.maxWheelAngularVelocity,
  );

  return {
    angularVelocity: nextAngularVelocity,
    tireTorqueNm,
  };
}

function limitTireForceForWheelRotation({
  tireForce,
  angularVelocity,
  longitudinalVelocity,
  driveTorqueNm,
  brakeTorqueNm,
  dt,
}: {
  tireForce: number;
  angularVelocity: number;
  longitudinalVelocity: number;
  driveTorqueNm: number;
  brakeTorqueNm: number;
  dt: number;
}) {
  if (dt <= 0) return tireForce;

  const radius = vehicleConfig.wheels.physicsRadius;
  const bearingTorqueNm =
    -angularVelocity * vehicleConfig.controls.wheelBearingDragTorque;
  const nonTireTorqueNm = driveTorqueNm + brakeTorqueNm + bearingTorqueNm;
  const tireTorqueNm = -tireForce * radius;
  const nextAngularVelocity =
    angularVelocity +
    ((nonTireTorqueNm + tireTorqueNm) / vehicleConfig.controls.wheelInertia) *
      dt;
  const wheelDirection =
    Math.sign(angularVelocity) ||
    Math.sign(nonTireTorqueNm) ||
    Math.sign(driveTorqueNm);

  // Do not trap a wheel rotating against its road motion. It must be allowed
  // to cross zero to recover; otherwise this guard creates positive drive
  // force while holding the wheel at a small negative angular velocity.
  const rollingDirection = Math.sign(longitudinalVelocity) || wheelDirection;
  if (
    wheelDirection === rollingDirection &&
    ((wheelDirection > 0 && nextAngularVelocity < 0) ||
      (wheelDirection < 0 && nextAngularVelocity > 0))
  ) {
    const rollingReserveTorqueNm = Math.min(
      Math.abs(nonTireTorqueNm) * 0.06 + 8,
      90,
    );
    const stoppingTorqueNm =
      (-angularVelocity * vehicleConfig.controls.wheelInertia) / dt;
    return (
      -(
        stoppingTorqueNm +
        wheelDirection * rollingReserveTorqueNm -
        nonTireTorqueNm
      ) / radius
    );
  }

  return tireForce;
}

function relaxWheelAngularVelocityTowardRolling({
  angularVelocity,
  longitudinalVelocity,
  driveTorqueNm,
  brakeTorqueNm,
  dt,
}: {
  angularVelocity: number;
  longitudinalVelocity: number;
  driveTorqueNm: number;
  brakeTorqueNm: number;
  dt: number;
}) {
  const torqueLoad = Math.abs(driveTorqueNm) + Math.abs(brakeTorqueNm);
  const lowTorqueRatio = clamp(
    1 - torqueLoad / vehicleConfig.controls.wheelRollingSyncTorqueLimit,
    0,
    1,
  );
  if (lowTorqueRatio <= 0) return angularVelocity;

  const rollingAngularVelocity =
    longitudinalVelocity / vehicleConfig.wheels.physicsRadius;
  const sync = Math.min(
    vehicleConfig.controls.wheelRollingSyncRate * lowTorqueRatio * dt,
    0.35,
  );

  return angularVelocity + (rollingAngularVelocity - angularVelocity) * sync;
}

function getWheelBrakeTorque({
  angularVelocity,
  longitudinalVelocity,
  wheelCanDrive,
  wheelHasHandbrake,
  brake,
  handbrake,
  parked,
}: {
  angularVelocity: number;
  longitudinalVelocity: number;
  wheelCanDrive: boolean;
  wheelHasHandbrake: boolean;
  brake: number;
  handbrake: boolean;
  parked: boolean;
}) {
  let brakeTorqueNm = 0;

  if (parked && wheelCanDrive) {
    brakeTorqueNm += signedOpposingWheelTorque(
      angularVelocity,
      longitudinalVelocity,
      (vehicleConfig.powertrain.parkingHoldForce / 2) *
        vehicleConfig.wheels.physicsRadius,
    );
  }

  if (brake > 0) {
    brakeTorqueNm +=
      signedOpposingWheelTorque(
        angularVelocity,
        longitudinalVelocity,
        (vehicleConfig.controls.brakeForce / 4) *
          vehicleConfig.wheels.physicsRadius,
      ) * brake;
  }

  if (handbrake && wheelHasHandbrake) {
    brakeTorqueNm += signedOpposingWheelTorque(
      angularVelocity,
      longitudinalVelocity,
      (vehicleConfig.controls.handbrakeForce / 2) *
        vehicleConfig.wheels.physicsRadius,
    );
  }

  return brakeTorqueNm;
}

export function VehicleController({
  bodyRef,
  input,
  transmission,
  wheelStatesRef,
  onVehicleStateChange,
}: VehicleControllerProps) {
  const { world, rapier } = useRapier();
  const lastHudUpdate = useRef(0);
  const throttle = useRef(0);
  const brake = useRef(0);
  const steeringInput = useRef(0);
  const steeringAngle = useRef(0);
  const powertrain = useRef(new Powertrain());
  const initialized = useRef(false);
  const previousGearUp = useRef(false);
  const previousGearDown = useRef(false);
  const previousSuspensionLengths = useRef(
    wheelDefinitions.map(() => vehicleConfig.suspension.restLength),
  );
  const previousGrounded = useRef(wheelDefinitions.map(() => false));
  const previousForwardSpeed = useRef(0);

  const resetVehicleState = useCallback(
    (body: RapierRigidBody) => {
      throttle.current = 0;
      brake.current = 0;
      steeringInput.current = 0;
      steeringAngle.current = 0;
      previousGearUp.current = false;
      previousGearDown.current = false;
      transmission.reset();
      powertrain.current.reset();
      previousSuspensionLengths.current = wheelDefinitions.map(
        () => vehicleConfig.suspension.restLength,
      );
      previousGrounded.current = wheelDefinitions.map(() => false);
      previousForwardSpeed.current = 0;
      wheelStatesRef.current = createInitialWheelPhysicsStates();
      body.resetForces(true);
      body.resetTorques(true);
      body.setTranslation(vehicleConfig.spawn.position, true);
      body.setRotation(vehicleConfig.spawn.rotation, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      body.wakeUp();
      initialized.current = true;
    },
    [transmission, wheelStatesRef],
  );

  useEffect(() => {
    const body = bodyRef.current;
    initialized.current = false;
    if (body) resetVehicleState(body);
  }, [bodyRef, input.resetToken, resetVehicleState, wheelStatesRef]);

  useBeforePhysicsStep(() => {
    const body = bodyRef.current;
    if (!body) return;
    if (!initialized.current) {
      resetVehicleState(body);
      return;
    }

    const dt = vehicleConfig.physics.timeStep;
    const previousWheelStates = wheelStatesRef.current;
    const translation = body.translation();
    const bodyRotation = body.rotation();
    const linvel = body.linvel();
    body.resetForces(true);
    body.resetTorques(true);
    rotation.set(
      bodyRotation.x,
      bodyRotation.y,
      bodyRotation.z,
      bodyRotation.w,
    );
    bodyForward.set(0, 0, -1).applyQuaternion(rotation).normalize();
    bodyRight.set(1, 0, 0).applyQuaternion(rotation).normalize();
    bodyUp.set(0, 1, 0).applyQuaternion(rotation).normalize();
    bodyDown.copy(bodyUp).multiplyScalar(-1);
    horizontalVelocity.set(linvel.x, 0, linvel.z);
    travelDirection.copy(horizontalVelocity).normalize();

    const vehicleForwardSpeed = bodyForward.dot(horizontalVelocity);
    const absForwardSpeed = Math.abs(vehicleForwardSpeed);
    const rawSteerInput =
      (input.steerLeft ? 1 : 0) - (input.steerRight ? 1 : 0);
    const steerRate =
      rawSteerInput === 0
        ? vehicleConfig.controls.steeringReturnSpeed
        : vehicleConfig.controls.steeringResponse;

    throttle.current = moveToward(
      throttle.current,
      input.accelerate ? 1 : 0,
      (input.accelerate
        ? vehicleConfig.controls.throttleRiseSpeed
        : vehicleConfig.controls.throttleFallSpeed) * dt,
    );
    brake.current = moveToward(
      brake.current,
      input.brake ? 1 : 0,
      (input.brake
        ? vehicleConfig.controls.brakeRiseSpeed
        : vehicleConfig.controls.brakeFallSpeed) * dt,
    );
    steeringInput.current = moveToward(
      steeringInput.current,
      rawSteerInput,
      steerRate * dt,
    );
    steeringAngle.current =
      steeringInput.current * vehicleConfig.controls.maxVisualSteerAngle;

    const steeringSpeedRatio = clamp(
      (absForwardSpeed - vehicleConfig.controls.steeringHighSpeedFadeStart) /
        (vehicleConfig.controls.steeringHighSpeedFadeEnd -
          vehicleConfig.controls.steeringHighSpeedFadeStart),
      0,
      1,
    );
    const roadSteeringLimit = lerp(
      vehicleConfig.controls.maxSteeringAngleLowSpeed,
      vehicleConfig.controls.maxSteeringAngleHighSpeed,
      steeringSpeedRatio,
    );
    const effectiveSteeringAngle = steeringInput.current * roadSteeringLimit;
    const drivenWheelSpeed = getPowertrainDrivenWheelSpeed(
      previousWheelStates,
      vehicleForwardSpeed,
      throttle.current,
    );
    const gearUp = input.gearUp && !previousGearUp.current;
    const gearDown = input.gearDown && !previousGearDown.current;
    const clutchPedalForShift =
      transmission.type === 'manual'
        ? Math.max(powertrain.current.clutchPedal, input.clutch ? 1 : 0)
        : 0;
    transmission.update({
      dt,
      throttle: throttle.current,
      engineRPM: powertrain.current.engine.rpm,
      drivenWheelSpeed,
      vehicleForwardSpeed,
      gearUp,
      gearDown,
      clutchPedal: clutchPedalForShift,
    });
    previousGearUp.current = input.gearUp;
    previousGearDown.current = input.gearDown;

    const powertrainOutput = powertrain.current.update({
      dt,
      throttle: throttle.current,
      brake: brake.current,
      input,
      transmission,
      drivenWheelSpeed,
      vehicleForwardSpeed,
    });
    const drivenWheelTorque =
      powertrainOutput.drivenWheelTorqueNm *
      vehicleConfig.powertrain.rearTorqueBias;

    let groundedWheels = 0;
    let totalCompression = 0;
    let totalGrip = 0;
    let totalSlipRatio = 0;
    let totalDrivenLongitudinalForce = 0;
    let totalDrivenSurfaceSpeed = 0;
    let totalDrivenSlipRatio = 0;
    let drivenSamples = 0;
    let totalRollingResistance = 0;
    let suspensionTravelForceN = 0;
    let lateralTravelForceN = 0;
    let rearTravelForceN = 0;
    let frontTravelForceN = 0;
    let slipSamples = 0;
    const nextWheelStates: WheelPhysicsState[] = [];
    const rayLength =
      vehicleConfig.suspension.restLength +
      vehicleConfig.wheels.physicsRadius +
      vehicleConfig.suspension.raycastExtraLength;

    wheelDefinitions.forEach((wheel, index) => {
      const previousWheelState = previousWheelStates[index];
      const previousAngularVelocity = previousWheelState?.angularVelocity ?? 0;
      const previousAngularPosition = previousWheelState?.angularPosition ?? 0;
      const handbrakeDriveSuppressed =
        input.handbrake && wheel.hasHandbrake && throttle.current < 0.08;
      const driveTorqueNm =
        wheel.canDrive && !handbrakeDriveSuppressed ? drivenWheelTorque : 0;

      localWheelPosition.set(...wheel.localPosition);
      wheelWorldPosition
        .copy(localWheelPosition)
        .applyQuaternion(rotation)
        .add(translation)
        .addScaledVector(bodyUp, vehicleConfig.wheels.raycastMountOffsetY);

      const ray = new rapier.Ray(
        {
          x: wheelWorldPosition.x,
          y: wheelWorldPosition.y,
          z: wheelWorldPosition.z,
        },
        { x: bodyDown.x, y: bodyDown.y, z: bodyDown.z },
      );
      const hit = world.castRay(
        ray,
        rayLength,
        true,
        undefined,
        undefined,
        undefined,
        body,
        (collider) => collider.parent() !== body,
      );
      const state: WheelPhysicsState = {
        id: wheel.id,
        grounded: false,
        suspensionLength: vehicleConfig.suspension.restLength,
        suspensionCompression: 0,
        suspensionVelocity: 0,
        wheelLoad: 0,
        steeringAngle: wheel.canSteer ? steeringAngle.current : 0,
        longitudinalVelocity: 0,
        lateralVelocity: 0,
        longitudinalForce: 0,
        lateralForce: 0,
        angularVelocity: previousAngularVelocity,
        angularPosition: previousAngularPosition,
        surfaceSpeed:
          previousAngularVelocity *
          vehicleConfig.wheels.physicsRadius,
        slipRatio: 0,
        driveTorqueNm,
        brakeTorqueNm: 0,
        tireTorqueNm: 0,
        requestedDriveForceN: driveTorqueNm / vehicleConfig.wheels.physicsRadius,
        tireSlipForceN: 0,
        gripLimitN: 0,
        rollingResistanceN: 0,
        bearingDragTorqueNm: -previousAngularVelocity * vehicleConfig.controls.wheelBearingDragTorque,
        rollingSyncTorqueNm: 0,
      };

      if (!hit) {
        const brakeTorqueNm = getWheelBrakeTorque({
          angularVelocity: previousAngularVelocity,
          longitudinalVelocity: 0,
          wheelCanDrive: wheel.canDrive,
          wheelHasHandbrake: wheel.hasHandbrake,
          brake: brake.current,
          handbrake: input.handbrake,
          parked: transmission.isParked(),
        });
        const wheelIntegration = integrateWheelAngularVelocity({
          angularVelocity: previousAngularVelocity,
          driveTorqueNm,
          brakeTorqueNm,
          tireForce: 0,
          dt,
        });

        state.brakeTorqueNm = brakeTorqueNm;
        state.angularVelocity = wheelIntegration.angularVelocity;
        state.angularPosition =
          previousAngularPosition + wheelIntegration.angularVelocity * dt;
        state.surfaceSpeed =
          wheelIntegration.angularVelocity *
          vehicleConfig.wheels.physicsRadius;
        previousSuspensionLengths.current[index] =
          vehicleConfig.suspension.restLength;
        previousGrounded.current[index] = false;
        nextWheelStates.push(state);
        return;
      }

      const suspensionLength = clamp(
        hit.timeOfImpact - vehicleConfig.wheels.physicsRadius,
        0,
        vehicleConfig.suspension.restLength,
      );
      const compression =
        vehicleConfig.suspension.restLength - suspensionLength;
      const rawSuspensionVelocity = previousGrounded.current[index]
        ? (previousSuspensionLengths.current[index] - suspensionLength) / dt
        : 0;
      const suspensionVelocity = clamp(
        rawSuspensionVelocity,
        -vehicleConfig.suspension.maxVelocity,
        vehicleConfig.suspension.maxVelocity,
      );
      const suspensionForce = clamp(
        compression * vehicleConfig.suspension.stiffness +
          suspensionVelocity * vehicleConfig.suspension.damping,
        0,
        vehicleConfig.suspension.maxForce,
      );

      previousSuspensionLengths.current[index] = suspensionLength;
      previousGrounded.current[index] = true;
      wheelContactPoint
        .copy(bodyDown)
        .multiplyScalar(hit.timeOfImpact)
        .add(wheelWorldPosition);
      force.copy(bodyUp).multiplyScalar(suspensionForce);
      suspensionTravelForceN += force.dot(travelDirection);
      body.addForceAtPoint(force, wheelContactPoint, true);

      const wheelSteeringAngle = wheel.canSteer ? steeringAngle.current : 0;
      const tireSteeringAngle = wheel.canSteer
        ? effectiveSteeringAngle
        : wheelSteeringAngle;
      wheelForward
        .set(0, 0, -1)
        .applyAxisAngle({ x: 0, y: 1, z: 0 }, tireSteeringAngle)
        .applyQuaternion(rotation)
        .normalize();
      wheelRight
        .set(1, 0, 0)
        .applyAxisAngle({ x: 0, y: 1, z: 0 }, tireSteeringAngle)
        .applyQuaternion(rotation)
        .normalize();

      const velocityAtWheel = body.velocityAtPoint(wheelContactPoint);
      pointVelocity.set(
        velocityAtWheel.x,
        velocityAtWheel.y,
        velocityAtWheel.z,
      );
      const longitudinalVelocity = wheelForward.dot(pointVelocity);
      const lateralVelocity = wheelRight.dot(pointVelocity);
      const steeringLoad = Math.abs(steeringInput.current) * steeringSpeedRatio;
      const dynamicGripMultiplier = clamp(
        1 - vehicleConfig.controls.highSpeedLateralGripLoss * steeringLoad,
        vehicleConfig.controls.minimumLateralGripMultiplier,
        1,
      );
      const handbrakeGripMultiplier =
        input.handbrake && wheel.hasHandbrake
          ? vehicleConfig.controls.handbrakeLateralGripMultiplier
          : 1;
      const tireGrip = dynamicGripMultiplier * handbrakeGripMultiplier;
      const maxLongitudinalForce =
        suspensionForce * vehicleConfig.controls.longitudinalGrip;
      const brakeTorqueNm = getWheelBrakeTorque({
        angularVelocity: previousAngularVelocity,
        longitudinalVelocity,
        wheelCanDrive: wheel.canDrive,
        wheelHasHandbrake: wheel.hasHandbrake,
        brake: brake.current,
        handbrake: input.handbrake,
        parked: transmission.isParked(),
      });
      const surfaceSpeed =
        previousAngularVelocity *
        vehicleConfig.wheels.physicsRadius;
      const slipRatio = calculateSlipRatio(surfaceSpeed, longitudinalVelocity);
      const rawTireSlipForce = calculateLongitudinalTireForce(
        slipRatio,
        maxLongitudinalForce,
      );
      const freeRolling =
        Math.abs(driveTorqueNm) < 1 && Math.abs(brakeTorqueNm) < 1;
      let tireSlipForce = limitTireForceForWheelRotation({
        tireForce: freeRolling
          ? calculateFreeRollingWheelForce({
              angularVelocity: previousAngularVelocity,
              longitudinalVelocity,
              dt,
            })
          : rawTireSlipForce,
        angularVelocity: previousAngularVelocity,
        longitudinalVelocity,
        driveTorqueNm,
        brakeTorqueNm,
        dt,
      });
      if (input.handbrake && wheel.hasHandbrake && throttle.current < 0.08) {
        tireSlipForce = clamp(
          signedOpposingForce(
            longitudinalVelocity,
            maxLongitudinalForce *
              vehicleConfig.controls.handbrakeLongitudinalGripMultiplier,
            vehicleConfig.controls.brakeVelocityDamping,
          ),
          -maxLongitudinalForce,
          maxLongitudinalForce,
        );
      }
      const rollingResistance =
        Math.sign(longitudinalVelocity) *
        Math.min(
          Math.abs(longitudinalVelocity) *
            vehicleConfig.controls.tireLongitudinalStiffness,
          vehicleConfig.controls.rollingResistance / 4,
        );
      totalRollingResistance += Math.abs(rollingResistance);
      let longitudinalForce = clamp(
        tireSlipForce - rollingResistance,
        -maxLongitudinalForce,
        maxLongitudinalForce,
      );

      if (
        Math.abs(previousAngularVelocity) < 0.25 &&
        Math.abs(longitudinalVelocity) < vehicleConfig.controls.brakeStopSpeed
      ) {
        if (transmission.isParked()) {
          longitudinalForce += signedOpposingForce(
            longitudinalVelocity,
            vehicleConfig.powertrain.parkingHoldForce / 4,
            vehicleConfig.controls.brakeVelocityDamping,
          );
        } else if (input.handbrake && wheel.hasHandbrake) {
          longitudinalForce += signedOpposingForce(
            longitudinalVelocity,
            vehicleConfig.controls.handbrakeForce / 4,
            vehicleConfig.controls.brakeVelocityDamping,
          );
        } else if (brake.current > 0) {
          longitudinalForce +=
            signedOpposingForce(
              longitudinalVelocity,
              vehicleConfig.controls.brakeForce / 4,
              vehicleConfig.controls.brakeVelocityDamping,
            ) * brake.current;
        }

        longitudinalForce = clamp(
          longitudinalForce,
          -maxLongitudinalForce,
          maxLongitudinalForce,
        );
      }

      const maxLateralForce =
        suspensionForce * vehicleConfig.controls.lateralGrip * tireGrip;
      const longitudinalUsage =
        maxLongitudinalForce > 0
          ? Math.min(Math.abs(longitudinalForce) / maxLongitudinalForce, 1)
          : 0;
      const lateralForceBudget =
        maxLateralForce *
        Math.sqrt(Math.max(0, 1 - longitudinalUsage * longitudinalUsage));
      const lateralForce = clamp(
        -lateralVelocity * vehicleConfig.controls.tireLateralStiffness,
        -lateralForceBudget,
        lateralForceBudget,
      );
      const wheelIntegration = integrateWheelAngularVelocity({
        angularVelocity: previousAngularVelocity,
        driveTorqueNm,
        brakeTorqueNm,
        tireForce: tireSlipForce,
        dt,
      });
      const relaxedAngularVelocity = relaxWheelAngularVelocityTowardRolling({
        angularVelocity: wheelIntegration.angularVelocity,
        longitudinalVelocity,
        driveTorqueNm,
        brakeTorqueNm,
        dt,
      });
      state.rollingSyncTorqueNm = (relaxedAngularVelocity - wheelIntegration.angularVelocity)
        * vehicleConfig.controls.wheelInertia / dt;
      const relaxedSurfaceSpeed =
        relaxedAngularVelocity *
        vehicleConfig.wheels.physicsRadius;
      const displaySlipRatio = calculateSlipRatio(
        relaxedSurfaceSpeed,
        longitudinalVelocity,
      );
      if (wheel.canDrive) {
        totalDrivenLongitudinalForce += longitudinalForce;
        totalDrivenSurfaceSpeed += relaxedSurfaceSpeed;
        totalDrivenSlipRatio += Math.abs(displaySlipRatio);
        drivenSamples += 1;
      }

      force
        .copy(wheelForward)
        .multiplyScalar(longitudinalForce)
        .addScaledVector(wheelRight, lateralForce);
      lateralTravelForceN += wheelRight.dot(travelDirection) * lateralForce;
      const tireTravelForceN = wheelForward.dot(travelDirection) * longitudinalForce;
      if (wheel.canDrive) rearTravelForceN += tireTravelForceN;
      else frontTravelForceN += tireTravelForceN;
      body.addForceAtPoint(force, wheelContactPoint, true);

      state.grounded = true;
      state.suspensionLength = suspensionLength;
      state.suspensionCompression = compression;
      state.suspensionVelocity = suspensionVelocity;
      state.wheelLoad = suspensionForce;
      state.longitudinalVelocity = longitudinalVelocity;
      state.lateralVelocity = lateralVelocity;
      state.longitudinalForce = longitudinalForce;
      state.lateralForce = lateralForce;
      state.angularVelocity = relaxedAngularVelocity;
      state.angularPosition =
        previousAngularPosition + relaxedAngularVelocity * dt;
      state.surfaceSpeed = relaxedSurfaceSpeed;
      state.slipRatio = displaySlipRatio;
      state.brakeTorqueNm = brakeTorqueNm;
      state.tireTorqueNm = wheelIntegration.tireTorqueNm;
      state.tireSlipForceN = tireSlipForce;
      state.gripLimitN = maxLongitudinalForce;
      state.rollingResistanceN = rollingResistance;

      groundedWheels += 1;
      totalCompression += compression;
      totalGrip += tireGrip;
      totalSlipRatio += Math.abs(displaySlipRatio);
      slipSamples += 1;
      nextWheelStates.push(state);
    });

    applyAntiRollForce(body, nextWheelStates);

    const speed = horizontalVelocity.length();
    let aerodynamicDragForce = 0;
    if (speed > vehicleConfig.controls.idleStopSpeed) {
      aerodynamicDragForce = vehicleConfig.controls.aerodynamicDrag * speed * speed;
      force
        .copy(horizontalVelocity)
        .normalize()
        .multiplyScalar(-aerodynamicDragForce);
      body.addForce(force, true);
    }
    const netLongitudinalForce = rearTravelForceN + frontTravelForceN +
      suspensionTravelForceN + lateralTravelForceN - aerodynamicDragForce;
    const longitudinalAcceleration =
      dt > 0 ? (vehicleForwardSpeed - previousForwardSpeed.current) / dt : 0;
    previousForwardSpeed.current = vehicleForwardSpeed;

    wheelStatesRef.current = nextWheelStates;

    lastHudUpdate.current += dt;
    if (lastHudUpdate.current >= vehicleConfig.controls.hudUpdateInterval) {
      onVehicleStateChange({
        torqueSampleRPM: powertrainOutput.torqueSampleRPM,
        combustionTorqueNm: powertrainOutput.combustionTorqueNm,
        internalDragTorqueNm: powertrainOutput.internalDragTorqueNm,
        revLimiterFactor: powertrainOutput.revLimiterFactor,
        drivetrainEfficiency: vehicleConfig.powertrain.drivetrainEfficiency,
        physicsWheelRadiusM: vehicleConfig.wheels.physicsRadius,
        theoreticalSpeedKmh: theoreticalSpeedKmh(engineConfig.redlineRPM, transmission.getGearRatio(), transmission.getFinalDriveRatio()),
        rearTireSlipForceN: nextWheelStates.filter(w => w.id.startsWith('rear')).reduce((sum, w) => sum + w.tireSlipForceN, 0),
        rearTravelForceN,
        frontLongitudinalForceN: frontTravelForceN,
        bearingResistanceEquivalentN: nextWheelStates.reduce((sum, w) => sum + Math.abs(w.bearingDragTorqueNm) / vehicleConfig.wheels.physicsRadius, 0),
        suspensionTravelForceN,
        lateralTravelForceN,
        // All terms projected onto the horizontal direction of travel. Bearing
        // and front rolling losses are already in tire force: never add twice.
        appliedTravelForceN: netLongitudinalForce,
        roadResistanceForceN: aerodynamicDragForce - frontTravelForceN - suspensionTravelForceN - lateralTravelForceN,
        wheels: nextWheelStates,
        speedKmh: speed * 3.6,
        throttle: throttle.current,
        brake: brake.current,
        steeringInput: steeringInput.current,
        steeringAngleRad: steeringAngle.current,
        effectiveSteeringAngleRad: effectiveSteeringAngle,
        tireGrip: groundedWheels > 0 ? totalGrip / groundedWheels : 0,
        groundedWheels,
        averageSuspensionCompression:
          groundedWheels > 0 ? totalCompression / groundedWheels : 0,
        handbrake: input.handbrake,
        gear: transmission.getDisplayGear(),
        selector: transmission.getSelector(),
        internalGear: transmission.getInternalGear(),
        rpm: powertrainOutput.engineRPM,
        engineState: powertrainOutput.engineState,
        engineTorqueNm: powertrainOutput.engineTorqueNm,
        enginePowerHp:
          Math.max(0, powertrainOutput.engineTorqueNm) *
          powertrainOutput.torqueSampleRPM /
          7127,
        clutch: powertrainOutput.clutchPedal,
        clutchEngagement: powertrainOutput.clutchEngagement,
        clutchCapacityNm: powertrainOutput.clutchCapacityNm,
        clutchTorqueNm: powertrainOutput.clutchTorqueNm,
        clutchSlipRPM: powertrainOutput.clutchSlipRPM,
        gearRatio: transmission.getGearRatio(),
        finalDrive: transmission.getFinalDriveRatio(),
        drivenWheelTorqueNm: powertrainOutput.drivenWheelTorqueNm,
        drivenWheelForceN: powertrainOutput.drivenWheelForceN,
        actualDrivenWheelForceN: totalDrivenLongitudinalForce,
        averageDrivenSurfaceSpeedKmh:
          drivenSamples > 0
            ? (totalDrivenSurfaceSpeed / drivenSamples) * 3.6
            : 0,
        averageDrivenSlipRatio:
          drivenSamples > 0 ? totalDrivenSlipRatio / drivenSamples : 0,
        aerodynamicDragForceN: aerodynamicDragForce,
        rollingResistanceForceN: totalRollingResistance,
        netLongitudinalForceN: netLongitudinalForce,
        longitudinalAccelerationMs2: longitudinalAcceleration,
        drivetrainRPM: powertrainOutput.drivetrainRPM,
        drivenWheelRPM: getDrivenWheelRPM(nextWheelStates),
        averageSlipRatio: slipSamples > 0 ? totalSlipRatio / slipSamples : 0,
      });
      lastHudUpdate.current = 0;
    }
  });

  return null;
}

function getPowertrainDrivenWheelSpeed(
  wheelStates: WheelPhysicsState[],
  fallbackForwardSpeed: number,
  throttleAmount: number,
) {
  const drivenStates = wheelDefinitions
    .map((wheel, index) => (wheel.canDrive ? wheelStates[index] : null))
    .filter((state): state is WheelPhysicsState => Boolean(state));
  const groundedDrivenStates = drivenStates.filter((state) => state.grounded);
  const states =
    groundedDrivenStates.length > 0 ? groundedDrivenStates : drivenStates;

  if (states.length === 0) return fallbackForwardSpeed;

  const averageSurfaceSpeed =
    states.reduce((sum, state) => sum + state.surfaceSpeed, 0) / states.length;
  const averageLongitudinalSpeed =
    states.reduce((sum, state) => sum + state.longitudinalVelocity, 0) /
    states.length;
  const sampledWheelSpeed =
    Math.abs(averageSurfaceSpeed) > 0.05
      ? averageSurfaceSpeed
      : averageLongitudinalSpeed;
  const maxSlipSpeed = Math.min(
    vehicleConfig.powertrain.maxDrivetrainSpeedSlip,
    vehicleConfig.powertrain.minimumDrivetrainSpeedSlip +
      Math.abs(fallbackForwardSpeed) *
        vehicleConfig.powertrain.maxDrivetrainSlipRatio,
  );
  const throttleSlipSpeed = maxSlipSpeed * lerp(0.035, 1, throttleAmount);

  return (
    fallbackForwardSpeed +
    clamp(
      sampledWheelSpeed - fallbackForwardSpeed,
      -throttleSlipSpeed,
      throttleSlipSpeed,
    )
  );
}

function getDrivenWheelRPM(wheelStates: WheelPhysicsState[]) {
  const drivenStates = wheelDefinitions
    .map((wheel, index) => (wheel.canDrive ? wheelStates[index] : null))
    .filter((state): state is WheelPhysicsState => Boolean(state));

  if (drivenStates.length === 0) return 0;

  const averageAngularVelocity =
    drivenStates.reduce((sum, state) => sum + state.angularVelocity, 0) /
    drivenStates.length;
  return (averageAngularVelocity * 60) / (Math.PI * 2);
}

function applyAntiRollForce(
  body: RapierRigidBody,
  wheelStates: WheelPhysicsState[],
) {
  const pairs = [
    ['frontLeft', 'frontRight'],
    ['rearLeft', 'rearRight'],
  ] as const;
  const translation = body.translation();
  const bodyRotation = body.rotation();

  rotation.set(bodyRotation.x, bodyRotation.y, bodyRotation.z, bodyRotation.w);
  bodyUp.set(0, 1, 0).applyQuaternion(rotation).normalize();

  pairs.forEach(([leftId, rightId]) => {
    const leftIndex = wheelDefinitions.findIndex(
      (wheel) => wheel.id === leftId,
    );
    const rightIndex = wheelDefinitions.findIndex(
      (wheel) => wheel.id === rightId,
    );
    const left = wheelStates[leftIndex];
    const right = wheelStates[rightIndex];
    if (!left?.grounded || !right?.grounded) return;

    const antiRollForce = clamp(
      (left.suspensionCompression - right.suspensionCompression) *
        vehicleConfig.suspension.antiRollStiffness,
      -vehicleConfig.suspension.maxAntiRollForce,
      vehicleConfig.suspension.maxAntiRollForce,
    );
    const leftPoint = localWheelPosition
      .set(...wheelDefinitions[leftIndex].localPosition)
      .applyQuaternion(rotation)
      .add(translation);
    const rightPoint = wheelWorldPosition
      .set(...wheelDefinitions[rightIndex].localPosition)
      .applyQuaternion(rotation)
      .add(translation);

    body.addForceAtPoint(
      force.copy(bodyUp).multiplyScalar(antiRollForce),
      leftPoint,
      true,
    );
    body.addForceAtPoint(
      force.copy(bodyUp).multiplyScalar(-antiRollForce),
      rightPoint,
      true,
    );
  });
}
