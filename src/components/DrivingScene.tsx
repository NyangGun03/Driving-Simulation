import { memo, Suspense, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import type { RapierRigidBody } from '@react-three/rapier';
import type { Group } from 'three';
import { FollowCamera } from './FollowCamera';
import { useKeyboardControls } from '@/src/input/useKeyboardControls';
import type { Transmission } from '@/src/transmission/TransmissionType';
import { Vehicle } from '@/src/vehicle/Vehicle';
import { vehicleConfig } from '@/src/vehicle/vehicleConfig';
import type { VehicleDebugState } from '@/src/vehicle/vehicleState';
import { TestGround } from '@/src/world/TestGround';

type DrivingSceneProps = {
  transmission: Transmission;
  onVehicleStateChange: (state: VehicleDebugState) => void;
};

export const DrivingScene = memo(function DrivingScene({
  transmission,
  onVehicleStateChange,
}: DrivingSceneProps) {
  const vehicleRef = useRef<RapierRigidBody | null>(null);
  const vehicleVisualRef = useRef<Group | null>(null);
  const input = useKeyboardControls();

  return (
    <Canvas
      shadows="basic"
      camera={{ fov: 58, near: 0.5, far: 16000, position: [0, 5.5, 10] }}
      className="h-full w-full bg-[#7d908f]"
    >
      <color attach="background" args={['#7f9290']} />
      <fog attach="fog" args={['#7f9290', 1000, 12000]} />
      <ambientLight intensity={0.42} />
      <directionalLight
        castShadow
        position={[14, 26, 18]}
        intensity={2.1}
        shadow-mapSize={[2048, 2048]}
      />
      <Suspense fallback={null}>
        <Physics
          gravity={[0, -9.81, 0]}
          interpolate
          timeStep={vehicleConfig.physics.timeStep}
        >
          <TestGround />
          <Vehicle
            bodyRef={vehicleRef}
            input={input}
            transmission={transmission}
            visualRef={vehicleVisualRef}
            onVehicleStateChange={onVehicleStateChange}
          />
        </Physics>
      </Suspense>
      <FollowCamera targetRef={vehicleVisualRef} />
    </Canvas>
  );
});
