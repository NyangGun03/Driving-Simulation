import { Gauge, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { TransmissionType } from '@/src/transmission/TransmissionType';

type VehicleSelectionProps = {
  onSelect: (type: TransmissionType) => void;
};

export function VehicleSelection({ onSelect }: VehicleSelectionProps) {
  return (
    <section className="flex min-h-screen items-center justify-center bg-[#111816] px-6 text-white">
      <div className="w-full max-w-4xl">
        <div className="mb-8">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#95b7ad]">
            Driving Simulator
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-normal sm:text-6xl">
            Transmission Test Rig
          </h1>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Button
            className="h-auto justify-start rounded-lg border border-[#6d8077] bg-[#172320] p-6 text-left text-white hover:bg-[#20302b]"
            onClick={() => onSelect('manual')}
          >
            <Settings2 className="mr-4 size-8 text-[#e4c55f]" />
            <span>
              <span className="block text-2xl font-semibold">MANUAL</span>
              <span className="mt-2 block text-sm text-[#b6c7c2]">
                수동변속 자동차
              </span>
            </span>
          </Button>
          <Button
            className="h-auto justify-start rounded-lg border border-[#6d8077] bg-[#172320] p-6 text-left text-white hover:bg-[#20302b]"
            onClick={() => onSelect('automatic')}
          >
            <Gauge className="mr-4 size-8 text-[#72c2d8]" />
            <span>
              <span className="block text-2xl font-semibold">AUTOMATIC</span>
              <span className="mt-2 block text-sm text-[#b6c7c2]">
                자동변속 자동차
              </span>
            </span>
          </Button>
        </div>
      </div>
    </section>
  );
}
