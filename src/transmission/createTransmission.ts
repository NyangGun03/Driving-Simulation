import { AutomaticTransmission } from './AutomaticTransmission';
import { ManualTransmission } from './ManualTransmission';
import type { Transmission, TransmissionType } from './TransmissionType';

export function createTransmission(type: TransmissionType): Transmission {
  return type === 'manual'
    ? new ManualTransmission()
    : new AutomaticTransmission();
}
