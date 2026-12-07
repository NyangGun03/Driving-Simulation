export type ManualGear = 'R' | 'N' | '1' | '2' | '3' | '4' | '5' | '6';
export type AutomaticSelector = 'P' | 'R' | 'N' | 'D';
export type AutomaticDriveGear = 1 | 2 | 3 | 4 | 5 | 6;

export const transmissionConfig = {
  manual: {
    gearOrder: ['R', 'N', '1', '2', '3', '4', '5', '6'] as ManualGear[],
    initialGear: 'N' as ManualGear,
    maxReverseSelectionSpeed: 0.8,
    finalDrive: 4,
    ratios: {
      R: -3.3,
      N: 0,
      '1': 3.5,
      '2': 2.19,
      '3': 1.52,
      '4': 1.19,
      '5': 0.97,
      // Leave headroom below the limiter at the drag-limited terminal speed.
      '6': 0.78,
    } satisfies Record<ManualGear, number>,
  },
  automatic: {
    selectorOrder: ['P', 'R', 'N', 'D'] as AutomaticSelector[],
    initialSelector: 'P' as AutomaticSelector,
    initialDriveGear: 1 as AutomaticDriveGear,
    maxReverseSelectionSpeed: 0.8,
    finalDrive: 3.58,
    minimumShiftDelay: 0.55,
    oppositeShiftHoldSeconds: 1.2,
    kickdownUpshiftMarginRPM: 300,
    downshiftRedlineMarginRPM: 500,
    bogDownshiftRPM: 1100,
    kickdownMinimumTorqueGain: 1.05,
    lightThrottleUpshiftRPM: 2700,
    heavyThrottleUpshiftRPM: 5600,
    lightThrottleDownshiftRPM: 1250,
    heavyThrottleDownshiftRPM: 2500,
    kickdownThrottle: 0.88,
    kickdownMaximumRPMAfterShift: 5900,
    creepTorqueNm: 760,
    creepTargetForwardSpeed: 1.9,
    creepTargetReverseSpeed: -1.55,
    ratios: {
      R: -3.1,
      N: 0,
      '1': 3.45,
      '2': 2.05,
      '3': 1.42,
      '4': 1,
      // Coupled high gears use actual crank torque; keep the engine in its
      // power band and give sixth a higher attainable speed than fifth.
      '5': 0.94,
      '6': 0.87,
    } satisfies Record<'R' | 'N' | `${AutomaticDriveGear}`, number>,
  },
};
