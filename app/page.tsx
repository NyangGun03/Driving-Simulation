'use client';

import { useMemo, useState } from 'react';
import { DrivingScene } from '@/src/components/DrivingScene';
import { HUD } from '@/src/components/HUD';
import { VehicleSelection } from '@/src/components/VehicleSelection';
import type { TransmissionType } from '@/src/transmission/TransmissionType';
import { createTransmission } from '@/src/transmission/createTransmission';
import {
  initialVehicleDebugState,
  type VehicleDebugState,
} from '@/src/vehicle/vehicleState';

export default function Home() {
  const [transmissionType, setTransmissionType] =
    useState<TransmissionType | null>(null);
  const [vehicleState, setVehicleState] = useState<VehicleDebugState>(
    initialVehicleDebugState,
  );

  const transmission = useMemo(
    () => (transmissionType ? createTransmission(transmissionType) : null),
    [transmissionType],
  );

  return (
    <main className="h-screen w-screen overflow-hidden bg-background text-foreground">
      {transmissionType && transmission ? (
        <>
          <DrivingScene
            transmission={transmission}
            onVehicleStateChange={setVehicleState}
          />
          <HUD transmission={transmission} vehicleState={vehicleState} />
        </>
      ) : (
        <VehicleSelection onSelect={setTransmissionType} />
      )}
    </main>
  );
}
