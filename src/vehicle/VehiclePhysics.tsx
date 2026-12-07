import type { RefObject } from 'react';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import type { RapierRigidBody } from '@react-three/rapier';
import type { DrivingInput } from '@/src/input/useKeyboardControls';
import type { Transmission } from '@/src/transmission/TransmissionType';
import { VehicleController } from './VehicleController';
import { vehicleConfig } from './vehicleConfig';
import type { VehicleDebugState } from './vehicleState';
import type { WheelPhysicsState } from './wheelPhysics';

type VehiclePhysicsProps = {
  bodyRef: RefObject<RapierRigidBody | null>;
  children: React.ReactNode;
  input: DrivingInput;
  transmission: Transmission;
  wheelStatesRef: RefObject<WheelPhysicsState[]>;
  onVehicleStateChange: (state: VehicleDebugState) => void;
};

export function VehiclePhysics({
  bodyRef,
  children,
  input,
  transmission,
  wheelStatesRef,
  onVehicleStateChange,
}: VehiclePhysicsProps) {
  return (
    // TODO: apply centerOfMassOffset after validating Rapier mass properties
    // with the force-based wheel model. The previous collider massProperties
    // attempt broke vehicle movement, so keep using the configured body mass.
    <RigidBody
      ref={bodyRef}
      colliders={false}
      enabledRotations={[true, true, true]}
      friction={1.25}
      linearDamping={0}
      angularDamping={3.2}
      mass={vehicleConfig.body.mass}
      additionalSolverIterations={4}
      position={[
        vehicleConfig.spawn.position.x,
        vehicleConfig.spawn.position.y,
        vehicleConfig.spawn.position.z,
      ]}
      canSleep={false}
    >
      <CuboidCollider
        args={[...vehicleConfig.body.colliderHalfExtents]}
        position={[...vehicleConfig.body.colliderOffset]}
        mass={vehicleConfig.body.mass}
        friction={1.35}
        restitution={0}
      />
      {children}
      <VehicleController
        bodyRef={bodyRef}
        input={input}
        transmission={transmission}
        wheelStatesRef={wheelStatesRef}
        onVehicleStateChange={onVehicleStateChange}
      />
    </RigidBody>
  );
}
