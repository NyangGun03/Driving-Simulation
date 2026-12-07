import type { RefObject } from 'react';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { RapierRigidBody } from '@react-three/rapier';
import type { Group } from 'three';
import type { DrivingInput } from '@/src/input/useKeyboardControls';
import type { Transmission } from '@/src/transmission/TransmissionType';
import { VehiclePhysics } from './VehiclePhysics';
import { vehicleConfig } from './vehicleConfig';
import type { VehicleDebugState } from './vehicleState';
import {
  createInitialWheelPhysicsStates,
  wheelDefinitions,
  type WheelPhysicsState,
} from './wheelPhysics';

type VehicleProps = {
  bodyRef: RefObject<RapierRigidBody | null>;
  visualRef: RefObject<Group | null>;
  input: DrivingInput;
  transmission: Transmission;
  onVehicleStateChange: (state: VehicleDebugState) => void;
};

export function Vehicle({
  bodyRef,
  visualRef,
  input,
  transmission,
  onVehicleStateChange,
}: VehicleProps) {
  const wheelStatesRef = useRef<WheelPhysicsState[]>(
    createInitialWheelPhysicsStates(),
  );

  return (
    <VehiclePhysics
      bodyRef={bodyRef}
      input={input}
      transmission={transmission}
      wheelStatesRef={wheelStatesRef}
      onVehicleStateChange={onVehicleStateChange}
    >
      <VehicleModel visualRef={visualRef} wheelStatesRef={wheelStatesRef} />
    </VehiclePhysics>
  );
}

function VehicleModel({
  visualRef,
  wheelStatesRef,
}: {
  visualRef: RefObject<Group | null>;
  wheelStatesRef: RefObject<WheelPhysicsState[]>;
}) {
  const frontLeftSteer = useRef<Group>(null);
  const frontRightSteer = useRef<Group>(null);
  const frontLeftRoot = useRef<Group>(null);
  const frontRightRoot = useRef<Group>(null);
  const rearLeftRoot = useRef<Group>(null);
  const rearRightRoot = useRef<Group>(null);
  const frontLeftSpin = useRef<Group>(null);
  const frontRightSpin = useRef<Group>(null);
  const rearLeftSpin = useRef<Group>(null);
  const rearRightSpin = useRef<Group>(null);
  const frontSteerRefs = useMemo(() => [frontLeftSteer, frontRightSteer], []);
  const wheelSpinRefs = useMemo(
    () => [frontLeftSpin, frontRightSpin, rearLeftSpin, rearRightSpin],
    [],
  );
  const wheelRootRefs = useMemo(
    () => [frontLeftRoot, frontRightRoot, rearLeftRoot, rearRightRoot],
    [],
  );

  useFrame((_, delta) => {
    const wheelStates = wheelStatesRef.current;

    wheelSpinRefs.forEach((ref, index) => {
      if (!ref.current) return;
      const wheelState = wheelStates[index];
      if (!wheelState) return;
      ref.current.rotation.y = -wheelState.angularPosition;
    });

    frontSteerRefs.forEach((ref, index) => {
      if (!ref.current) return;
      const wheelState = wheelStates[index];
      const targetSteer = wheelState?.steeringAngle ?? 0;
      ref.current.rotation.y +=
        (targetSteer - ref.current.rotation.y) *
        Math.min(vehicleConfig.controls.steeringResponse * delta, 1);
    });

    wheelDefinitions.forEach((wheel, index) => {
      const ref = wheelRootRefs[index];
      const wheelState = wheelStates[index];
      if (!ref.current || !wheelState) return;
      ref.current.position.y = -wheelState.suspensionLength;
    });
  });

  const [width, height, length] = vehicleConfig.body.size;

  return (
    <group ref={visualRef}>
      <mesh position={[0, 0.1, 0]} castShadow>
        <boxGeometry args={[width, height, length]} />
        <meshStandardMaterial color="#23404a" roughness={0.62} />
      </mesh>
      <mesh position={[0, 0.58, -0.55]} castShadow>
        <boxGeometry args={[1.45, 0.54, 1.55]} />
        <meshStandardMaterial color="#375b66" roughness={0.56} />
      </mesh>
      <mesh position={[0, 0.2, -2.22]} castShadow>
        <boxGeometry args={[1.15, 0.18, 0.18]} />
        <meshStandardMaterial
          color="#d7f2ff"
          emissive="#5aa9c7"
          emissiveIntensity={0.35}
        />
      </mesh>
      <mesh position={[0, 0.24, 2.18]} castShadow>
        <boxGeometry args={[1.25, 0.16, 0.16]} />
        <meshStandardMaterial
          color="#7c2426"
          emissive="#5c1114"
          emissiveIntensity={0.25}
        />
      </mesh>
      <Wheel
        rootRef={frontLeftRoot}
        spinRef={frontLeftSpin}
        steerRef={frontLeftSteer}
        position={[-1.18, -vehicleConfig.suspension.restLength, -1.35]}
      />
      <Wheel
        rootRef={frontRightRoot}
        spinRef={frontRightSpin}
        steerRef={frontRightSteer}
        position={[1.18, -vehicleConfig.suspension.restLength, -1.35]}
      />
      <Wheel
        rootRef={rearLeftRoot}
        spinRef={rearLeftSpin}
        position={[-1.18, -vehicleConfig.suspension.restLength, 1.35]}
      />
      <Wheel
        rootRef={rearRightRoot}
        spinRef={rearRightSpin}
        position={[1.18, -vehicleConfig.suspension.restLength, 1.35]}
      />
    </group>
  );
}

function Wheel({
  rootRef,
  spinRef,
  steerRef,
  position,
}: {
  rootRef: RefObject<Group | null>;
  spinRef: RefObject<Group | null>;
  steerRef?: RefObject<Group | null>;
  position: [number, number, number];
}) {
  return (
    <group ref={rootRef} position={position}>
      <group ref={steerRef}>
        <group rotation={[0, 0, Math.PI / 2]}>
          <group ref={spinRef}>
            <mesh castShadow>
              <cylinderGeometry
                args={[
                  vehicleConfig.wheels.visualRadius,
                  vehicleConfig.wheels.visualRadius,
                  0.32,
                  24,
                ]}
              />
              <meshStandardMaterial color="#111416" roughness={0.74} />
            </mesh>
            <mesh>
              <cylinderGeometry args={[0.24, 0.24, 0.34, 20]} />
              <meshStandardMaterial
                color="#a7b0ad"
                metalness={0.25}
                roughness={0.35}
              />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}
