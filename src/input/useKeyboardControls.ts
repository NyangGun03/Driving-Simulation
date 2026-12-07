import { useEffect, useState } from 'react';

export type DrivingInput = {
  accelerate: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  handbrake: boolean;
  gearUp: boolean;
  gearDown: boolean;
  clutch: boolean;
  resetToken: number;
};

const initialInput: DrivingInput = {
  accelerate: false,
  brake: false,
  steerLeft: false,
  steerRight: false,
  handbrake: false,
  gearUp: false,
  gearDown: false,
  clutch: false,
  resetToken: 0,
};

const keyMap: Record<string, keyof Omit<DrivingInput, 'resetToken'>> = {
  KeyW: 'accelerate',
  KeyS: 'brake',
  KeyA: 'steerLeft',
  KeyD: 'steerRight',
  Space: 'handbrake',
  KeyE: 'gearUp',
  KeyQ: 'gearDown',
  ShiftLeft: 'clutch',
};

export function useKeyboardControls() {
  const [input, setInput] = useState<DrivingInput>(initialInput);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'KeyR') {
        setInput((current) => ({
          ...current,
          resetToken: current.resetToken + 1,
        }));
        return;
      }

      const control = keyMap[event.code];
      if (!control) return;
      event.preventDefault();
      setInput((current) => ({ ...current, [control]: true }));
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const control = keyMap[event.code];
      if (!control) return;
      event.preventDefault();
      setInput((current) => ({ ...current, [control]: false }));
    };
    const releaseHeldControls = () => {
      setInput((current) => ({
        ...initialInput,
        resetToken: current.resetToken,
      }));
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseHeldControls);
    document.addEventListener('visibilitychange', releaseHeldControls);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseHeldControls);
      document.removeEventListener('visibilitychange', releaseHeldControls);
    };
  }, []);

  return input;
}
