import { CuboidCollider, RigidBody } from '@react-three/rapier';

const groundSize = 30000;
const runwayLength = 14000;
const runwayWidth = 44;
const groundColliderTileSize = 5000;
const groundColliderTileHalfSize = groundColliderTileSize / 2;
const groundColliderCenters = Array.from(
  { length: 7 },
  (_, index) => (index - 3) * groundColliderTileSize,
);
const runwayY = 0.025;
const edgeLineY = 0.062;
const centerLineY = 0.078;
const markerY = 0.096;
const markerDistances = [
  250, 500, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000, 12000, 13500,
];
const centerDashSpacing = 34;
const centerDashDistances = Array.from(
  { length: Math.floor((runwayLength - 40) / centerDashSpacing) },
  (_, index) => index * centerDashSpacing + 24,
);
const slalomCones = [
  [-3, -42],
  [3, -66],
  [-3, -90],
  [3, -114],
  [-3, -138],
  [3, -162],
] as const;

export function TestGround() {
  return (
    <group>
      <RigidBody type="fixed" colliders={false}>
        <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[groundSize, groundSize]} />
          <meshStandardMaterial color="#2f3533" roughness={0.92} />
        </mesh>
        {groundColliderCenters.flatMap((x) =>
          groundColliderCenters.map((z) => (
            <CuboidCollider
              key={`ground-${x}-${z}`}
              args={[
                groundColliderTileHalfSize,
                0.1,
                groundColliderTileHalfSize,
              ]}
              position={[x, -0.11, z]}
            />
          )),
        )}
      </RigidBody>

      <mesh
        position={[0, runwayY, -runwayLength / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[runwayWidth, runwayLength]} />
        <meshStandardMaterial
          color="#222927"
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
          roughness={0.94}
        />
      </mesh>

      <mesh position={[0, markerY, -4]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[3, 3.08, 96]} />
        <meshBasicMaterial
          color="#e6cf67"
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-4}
          polygonOffsetUnits={-4}
        />
      </mesh>

      {centerDashDistances.map((distance) => (
        <mesh
          key={`dash-${distance}`}
          position={[0, centerLineY, -distance]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[0.28, 7]} />
          <meshBasicMaterial
            color="#e2e7e5"
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-3}
            polygonOffsetUnits={-3}
          />
        </mesh>
      ))}

      {[-runwayWidth / 2 + 2.6, runwayWidth / 2 - 2.6].map((x) => (
        <mesh
          key={`edge-${x}`}
          position={[x, edgeLineY, -runwayLength / 2]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[0.34, runwayLength]} />
          <meshBasicMaterial
            color="#d8dfdd"
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
      ))}

      {markerDistances.map((distance) => (
        <group key={distance} position={[0, markerY, -distance]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[18, 0.35]} />
            <meshBasicMaterial
              color="#c6ced0"
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-4}
              polygonOffsetUnits={-4}
            />
          </mesh>
          <mesh position={[-7.2, 0.2, 0]}>
            <boxGeometry args={[0.22, 0.38, 4]} />
            <meshStandardMaterial color="#d9e1e2" />
          </mesh>
          <mesh position={[7.4, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[3.6, 1.2]} />
            <meshBasicMaterial
              color="#d9e1e2"
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-4}
              polygonOffsetUnits={-4}
            />
          </mesh>
        </group>
      ))}

      {slalomCones.map(([x, z], index) => (
        <group key={`${x}-${z}`} position={[x, 0.34, z]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.38, 0.62, 0.68, 18]} />
            <meshStandardMaterial color="#e97832" roughness={0.68} />
          </mesh>
          <mesh position={[0, 0.36, 0]}>
            <cylinderGeometry args={[0.06, 0.18, 0.12, 16]} />
            <meshStandardMaterial
              color={index % 2 === 0 ? '#f7ead7' : '#363f3b'}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}
