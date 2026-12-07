import type { RefObject } from 'react';
import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { Group } from 'three';
import { Quaternion, Vector3 } from 'three';
import { vehicleConfig } from '@/src/vehicle/vehicleConfig';

type FollowCameraProps = {
  targetRef: RefObject<Group | null>;
};

export function FollowCamera({ targetRef }: FollowCameraProps) {
  const { camera } = useThree();
  const desiredPosition = useMemo(() => new Vector3(), []);
  const basePosition = useMemo(() => new Vector3(), []);
  const lookTarget = useMemo(() => new Vector3(), []);
  const smoothedTarget = useMemo(() => new Vector3(), []);
  const rotation = useMemo(() => new Quaternion(), []);
  const initialized = useRef(false);

  useFrame((_, delta) => {
    const target = targetRef.current;
    if (!target) return;

    target.getWorldPosition(basePosition);
    target.getWorldQuaternion(rotation);

    desiredPosition
      .set(...vehicleConfig.camera.localOffset)
      .applyQuaternion(rotation)
      .add(basePosition);

    lookTarget
      .set(...vehicleConfig.camera.lookAtOffset)
      .applyQuaternion(rotation)
      .add(basePosition);

    if (!initialized.current) {
      camera.position.copy(desiredPosition);
      smoothedTarget.copy(lookTarget);
      initialized.current = true;
    }

    const frameScale = Math.min(delta, 0.1) * 60;
    const positionAlpha = 1 -
      (1 - vehicleConfig.camera.positionLerp) ** frameScale;
    const targetAlpha = 1 -
      (1 - vehicleConfig.camera.targetLerp) ** frameScale;
    camera.position.lerp(desiredPosition, positionAlpha);
    smoothedTarget.lerp(lookTarget, targetAlpha);
    camera.lookAt(smoothedTarget);
  });

  return null;
}
