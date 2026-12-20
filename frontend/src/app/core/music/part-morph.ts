import type { PartControl, PartSettingValue } from './part-settings';

/** Reflect a related low/high pair together so their ordering stays valid. */
export function inversePartControlPair(lowControl: PartControl, highControl: PartControl,
  values: Readonly<Record<string, PartSettingValue>>, locks: ReadonlySet<string>): Readonly<Record<string, number>> | undefined {
  const low = values[lowControl.key], high = values[highControl.key];
  if (typeof low !== 'number' || typeof high !== 'number'
      || lowControl.minimum === undefined || lowControl.maximum === undefined
      || highControl.minimum === undefined || highControl.maximum === undefined) return undefined;
  let nextLow = lowControl.minimum + lowControl.maximum - high;
  let nextHigh = highControl.minimum + highControl.maximum - low;
  if (locks.has(lowControl.key)) nextLow = low;
  if (locks.has(highControl.key)) nextHigh = high;
  if (nextLow > nextHigh) {
    if (locks.has(lowControl.key)) nextHigh = nextLow;
    else if (locks.has(highControl.key)) nextLow = nextHigh;
  }
  return {
    ...(locks.has(lowControl.key) || nextLow === low ? {} : { [lowControl.key]: nextLow }),
    ...(locks.has(highControl.key) || nextHigh === high ? {} : { [highControl.key]: nextHigh }),
  };
}

/** Returns the musical inverse for controls with a defined opposite. */
export function inversePartControl(control: PartControl, value: PartSettingValue): PartSettingValue | undefined {
  if (control.key === 'patternSeed') return undefined;
  if (control.kind === 'number' || control.kind === 'integer') {
    if (typeof value !== 'number' || control.minimum === undefined || control.maximum === undefined) return undefined;
    if (control.allowedValues?.length) {
      const index = control.allowedValues.indexOf(value);
      return index < 0 ? undefined : control.allowedValues[control.allowedValues.length - 1 - index];
    }
    return control.minimum + control.maximum - value;
  }
  if (control.kind === 'boolean') return typeof value === 'boolean' ? !value : undefined;
  if (control.kind === 'pattern' && Array.isArray(value)) {
    return value.map(step => step === 0 ? 1 : step === 1 ? 0 : step);
  }
  if (control.kind === 'velocities' && Array.isArray(value)) return value.map(item => 127 - item);
  if (control.kind === 'integers' && Array.isArray(value)
      && control.minimum !== undefined && control.maximum !== undefined) {
    return value.map(item => control.minimum! + control.maximum! - item);
  }
  if (control.kind !== 'choice' || typeof value !== 'string') return undefined;
  return OPPOSITES[control.key]?.[value];
}

const OPPOSITES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ending: { OPEN: 'CLOSED', CLOSED: 'OPEN', LOOP: 'LOOP' },
  targetDirection: { ASC: 'DESC', DESC: 'ASC', ANY: 'ANY' },
  patternJoinMode: { NOJOIN: 'JOIN', JOIN: 'NOJOIN', EXPAND: 'EXPAND' },
  voicing: { close: 'open', open: 'close' },
  chordSpanFill: { ALL: 'ALL', ODD: 'EVEN', EVEN: 'ODD', HALF1: 'HALF2', HALF2: 'HALF1' },
  strumType: { ARP_U: 'ARP_D', ARP_D: 'ARP_U', RAND_U: 'RAND_D', RAND_D: 'RAND_U', RAND: 'RAND',
    RAND_WU: 'RAND_WU', HUMAN_U: 'HUMAN_D', HUMAN_D: 'HUMAN_U', HUMAN: 'HUMAN' },
};
