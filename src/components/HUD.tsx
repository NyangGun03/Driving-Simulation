import { useState } from 'react';
import type { Transmission } from '@/src/transmission/TransmissionType';
import type { VehicleDebugState } from '@/src/vehicle/vehicleState';

type HUDProps = {
  transmission: Transmission;
  vehicleState: VehicleDebugState;
};

const gaugeStartAngle = -132;
const gaugeEndAngle = 132;

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * clamp(t, 0, 1);
}

function valueToAngle(value: number, min: number, max: number) {
  const ratio = max > min ? (value - min) / (max - min) : 0;
  return lerp(gaugeStartAngle, gaugeEndAngle, ratio);
}

function polarToCartesian(
  centerX: number,
  centerY: number,
  radius: number,
  angleDegrees: number,
) {
  const angleRadians = ((angleDegrees - 90) * Math.PI) / 180;

  return {
    x: centerX + radius * Math.cos(angleRadians),
    y: centerY + radius * Math.sin(angleRadians),
  };
}

function describeArc(
  centerX: number,
  centerY: number,
  radius: number,
  startAngle: number,
  endAngle: number,
) {
  const start = polarToCartesian(centerX, centerY, radius, endAngle);
  const end = polarToCartesian(centerX, centerY, radius, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? 0 : 1;

  return [
    'M',
    start.x,
    start.y,
    'A',
    radius,
    radius,
    0,
    largeArcFlag,
    0,
    end.x,
    end.y,
  ].join(' ');
}

export function HUD({ transmission, vehicleState }: HUDProps) {
  const [showDebug, setShowDebug] = useState(false);
  const displayGear =
    transmission.type === 'automatic'
      ? (vehicleState.selector ?? transmission.getDisplayGear())
      : vehicleState.gear;
  const internalGear =
    transmission.type === 'automatic'
      ? (vehicleState.internalGear ?? vehicleState.gear)
      : null;
  const hasWarning =
    vehicleState.engineState !== 'RUNNING' || vehicleState.handbrake;

  return (
    <aside className="pointer-events-none fixed bottom-4 right-4 z-10 w-[min(88vw,22rem)] text-white">
      <div className="rounded-lg border border-white/12 bg-[#050809]/86 p-2.5 shadow-2xl shadow-black/45 backdrop-blur-md">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#8fa8a1]">
            {transmission.type === 'manual' ? 'MT' : 'AT'}
          </div>
          <div className="flex h-5 items-center justify-end gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em]">
            <button
              className="pointer-events-auto rounded border border-white/15 bg-white/8 px-1.5 py-0.5 text-[#b8c7c2] transition hover:bg-white/14"
              type="button"
              onClick={() => setShowDebug((current) => !current)}
            >
              DBG
            </button>
            {vehicleState.engineState !== 'RUNNING' ? (
              <span className="rounded border border-[#ff6b6b]/70 bg-[#3a1013] px-1.5 py-0.5 text-[#ff9a9a]">
                {vehicleState.engineState}
              </span>
            ) : null}
            {vehicleState.handbrake ? (
              <span className="rounded border border-[#f5c542]/70 bg-[#2a2108] px-1.5 py-0.5 text-[#ffe083]">
                PARK
              </span>
            ) : null}
            {!hasWarning ? <span className="text-[#53645f]">READY</span> : null}
          </div>
        </div>
        <div className="grid grid-cols-[1fr_4.75rem_1fr] items-center gap-2">
          <Gauge
            accentColor="#f4f7ef"
            max={260}
            title="km/h"
            value={vehicleState.speedKmh}
            valueText={vehicleState.speedKmh.toFixed(0)}
            tickValues={[0, 40, 80, 120, 160, 200, 240, 260]}
          />
          <div className="flex flex-col items-center gap-1.5">
            <div className="grid size-16 place-items-center rounded-lg border border-white/12 bg-[#080d0f] shadow-inner shadow-black/70">
              <div className="font-mono text-4xl font-semibold leading-none text-[#f7faf5]">
                {displayGear}
              </div>
            </div>
            <div className="h-4 font-mono text-[10px] uppercase tracking-[0.12em] text-[#9fb5ae]">
              {internalGear}
            </div>
          </div>
          <Gauge
            accentColor="#69c7ff"
            max={8}
            redlineStart={7.3}
            title="RPM x1000"
            value={vehicleState.rpm / 1000}
            valueText={(vehicleState.rpm / 1000).toFixed(1)}
            tickValues={[0, 1, 2, 3, 4, 5, 6, 7, 8]}
          />
        </div>
        <div className="mt-2 grid gap-1.5 px-1">
          <PedalBar color="#6ee7b7" label="THR" value={vehicleState.throttle} />
          <PedalBar color="#f97373" label="BRK" value={vehicleState.brake} />
          {transmission.type === 'manual' ? (
            <PedalBar color="#7dd3fc" label="CLT" value={vehicleState.clutch} />
          ) : null}
        </div>
        {showDebug ? (
          <div className="pointer-events-auto mt-2 grid max-h-[55vh] grid-cols-2 gap-x-3 gap-y-1 overflow-y-auto border-t border-white/10 px-1 pt-2 font-mono text-[10px] text-[#b8c7c2]">
            <DebugValue label="TQ RPM" value={`${vehicleState.torqueSampleRPM.toFixed(0)} rpm`} />
            <DebugValue label="LIMIT" value={`${(vehicleState.revLimiterFactor * 100).toFixed(1)}%`} />
            <DebugValue label="COMB" value={`${vehicleState.combustionTorqueNm.toFixed(0)} Nm`} />
            <DebugValue label="ENG DRAG" value={`${vehicleState.internalDragTorqueNm.toFixed(0)} Nm`} />
            <DebugValue label="EFF" value={`${(vehicleState.drivetrainEfficiency * 100).toFixed(0)}%`} />
            <DebugValue label="RADIUS" value={`${vehicleState.physicsWheelRadiusM.toFixed(3)} m`} />
            <DebugValue label="AXLE TQ" value={`${vehicleState.drivenWheelTorqueNm.toFixed(0)} Nm`} />
            <DebugValue label="V THEORY" value={`${vehicleState.theoreticalSpeedKmh.toFixed(1)} km/h`} />
            <DebugValue
              label="CLT ENG"
              value={`${(vehicleState.clutchEngagement * 100).toFixed(0)}%`}
            />
            <DebugValue
              label="CLT TQ"
              value={`${vehicleState.clutchTorqueNm.toFixed(0)} / ${vehicleState.clutchCapacityNm.toFixed(0)} Nm`}
            />
            <DebugValue
              label="CLT SLIP"
              value={`${vehicleState.clutchSlipRPM.toFixed(0)} rpm`}
            />
            <DebugValue
              label="SHAFT"
              value={`${vehicleState.drivetrainRPM.toFixed(0)} rpm`}
            />
            <DebugValue
              label="PWR"
              value={`${vehicleState.enginePowerHp.toFixed(0)} hp`}
            />
            <DebugValue
              label="TQ"
              value={`${vehicleState.engineTorqueNm.toFixed(0)} Nm`}
            />
            <DebugValue
              label="RATIO"
              value={`${vehicleState.gearRatio.toFixed(2)} x ${vehicleState.finalDrive.toFixed(2)}`}
            />
            <DebugValue
              label="DRIVE"
              value={`${vehicleState.drivenWheelForceN.toFixed(0)} N`}
            />
            <DebugValue
              label="TIRE"
              value={`${vehicleState.actualDrivenWheelForceN.toFixed(0)} N`}
            />
            <DebugValue
              label="WSPD"
              value={`${vehicleState.averageDrivenSurfaceSpeedKmh.toFixed(0)} km/h`}
            />
            <DebugValue
              label="WSLIP"
              value={`${vehicleState.averageDrivenSlipRatio.toFixed(2)}`}
            />
            <DebugValue
              label="DRAG"
              value={`${vehicleState.aerodynamicDragForceN.toFixed(0)} N`}
            />
            <DebugValue
              label="ROLL"
              value={`${vehicleState.rollingResistanceForceN.toFixed(0)} N`}
            />
            <DebugValue
              label="NET"
              value={`${vehicleState.appliedTravelForceN.toFixed(0)} N`}
            />
            <DebugValue label="ROAD RES" value={`${vehicleState.roadResistanceForceN.toFixed(0)} N`} />
            <DebugValue label="REAR FWD" value={`${vehicleState.rearTravelForceN.toFixed(0)} N`} />
            <DebugValue label="SUSP FWD" value={`${vehicleState.suspensionTravelForceN.toFixed(0)} N`} />
            <DebugValue label="LAT FWD" value={`${vehicleState.lateralTravelForceN.toFixed(0)} N`} />
            <DebugValue label="BEAR EQ" value={`${vehicleState.bearingResistanceEquivalentN.toFixed(0)} N`} />
            <DebugValue
              label="ACC"
              value={`${vehicleState.longitudinalAccelerationMs2.toFixed(2)} m/s²`}
            />
            <div className="col-span-2 mt-1 border-t border-white/10 pt-1 text-[#8fa8a1]">
              Per tire · REQ / APPLIED / GRIP (N)
            </div>
            {vehicleState.wheels.map((wheel, index) => (
              <div className="col-span-2 grid grid-cols-[2rem_1fr] gap-1" key={wheel.id}>
                <span>{['FL', 'FR', 'RL', 'RR'][index]}</span>
                <span className="text-right">
                  {wheel.requestedDriveForceN.toFixed(0)} / {wheel.longitudinalForce.toFixed(0)} / {wheel.gripLimitN.toFixed(0)}
                  {' · '}{(wheel.slipRatio * 100).toFixed(1)}% slip
                </span>
              </div>
            ))}
            <p className="col-span-2 text-[#8fa8a1]">
              TIRE includes rear rolling/bearing loss. ROAD RES includes front tire, aero and suspension forces. BEAR EQ is diagnostic only; do not add it twice.
            </p>
          </div>
        ) : null}
      </div>
    </aside>
  );
}

function DebugValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <span className="text-[#70857f]">{label}</span>
      <span className="truncate text-right text-[#e5ece8]">{value}</span>
    </div>
  );
}

function Gauge({
  accentColor,
  max,
  redlineStart,
  tickValues,
  title,
  value,
  valueText,
}: {
  accentColor: string;
  max: number;
  redlineStart?: number;
  tickValues: number[];
  title: string;
  value: number;
  valueText: string;
}) {
  const clampedValue = clamp(value, 0, max);
  const needleAngle = valueToAngle(clampedValue, 0, max);
  const center = 110;
  const activeArc = describeArc(
    center,
    center,
    82,
    gaugeStartAngle,
    needleAngle,
  );
  const redlineArc =
    redlineStart === undefined
      ? null
      : describeArc(
          center,
          center,
          86,
          valueToAngle(redlineStart, 0, max),
          gaugeEndAngle,
        );

  return (
    <div className="mx-auto aspect-square w-full max-w-[7.75rem]">
      <svg
        className="h-full w-full drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]"
        viewBox="0 0 220 220"
      >
        <circle
          cx={center}
          cy={center}
          fill="#070b0d"
          r="98"
          stroke="#283435"
          strokeWidth="2"
        />
        <circle cx={center} cy={center} fill="#0b1113" r="78" />
        <path
          d={describeArc(center, center, 82, gaugeStartAngle, gaugeEndAngle)}
          fill="none"
          stroke="#243032"
          strokeLinecap="round"
          strokeWidth="8"
        />
        <path
          d={activeArc}
          fill="none"
          stroke={accentColor}
          strokeLinecap="round"
          strokeWidth="5"
        />
        {redlineArc ? (
          <path
            d={redlineArc}
            fill="none"
            stroke="#ff4d57"
            strokeLinecap="round"
            strokeWidth="5"
          />
        ) : null}
        {tickValues.map((tick) => {
          const angle = valueToAngle(tick, 0, max);
          const tickStart = polarToCartesian(center, center, 73, angle);
          const tickEnd = polarToCartesian(center, center, 88, angle);
          const labelPoint = polarToCartesian(center, center, 57, angle);

          return (
            <g key={tick}>
              <line
                stroke="#b8c7c2"
                strokeLinecap="round"
                strokeWidth="2.8"
                x1={tickStart.x}
                x2={tickEnd.x}
                y1={tickStart.y}
                y2={tickEnd.y}
              />
              <text
                dominantBaseline="middle"
                fill="#d8e1de"
                fontFamily="monospace"
                fontSize="12"
                textAnchor="middle"
                x={labelPoint.x}
                y={labelPoint.y}
              >
                {tick}
              </text>
            </g>
          );
        })}
        {/* Telemetry already updates at physics-frame cadence. A repeatedly
            restarted CSS transition can leave the composited SVG needle stale.
            Keep needle and arc on the same SVG coordinate system and sample. */}
        <g transform={`rotate(${needleAngle} ${center} ${center})`}>
          <line
            stroke={accentColor}
            strokeLinecap="round"
            strokeWidth="4"
            x1={center}
            x2={center}
            y1={center + 7}
            y2={center - 68}
          />
        </g>
        <circle cx={center} cy={center} fill="#dce7e4" r="5" />
        <text
          dominantBaseline="middle"
          fill="#f8fbf8"
          fontFamily="monospace"
          fontSize="26"
          fontWeight="700"
          textAnchor="middle"
          x={center}
          y="132"
        >
          {valueText}
        </text>
        <text
          dominantBaseline="middle"
          fill="#8fa8a1"
          fontFamily="monospace"
          fontSize="10"
          fontWeight="700"
          textAnchor="middle"
          x={center}
          y="154"
        >
          {title}
        </text>
      </svg>
    </div>
  );
}

function PedalBar({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: number;
}) {
  return (
    <div className="grid grid-cols-[2rem_1fr] items-center gap-2">
      <div className="font-mono text-[10px] font-semibold text-[#8fa8a1]">
        {label}
      </div>
      <div className="h-1.5 overflow-hidden rounded bg-white/10">
        <div
          className="h-full rounded"
          style={{
            backgroundColor: color,
            width: `${clamp(value, 0, 1) * 100}%`,
          }}
        />
      </div>
    </div>
  );
}
