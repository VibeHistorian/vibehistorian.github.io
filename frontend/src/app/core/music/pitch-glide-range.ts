export const DEFAULT_PITCH_GLIDE_RANGE = 2;
export const PITCH_GLIDE_RANGES = [2, 3, 4, 5, 6, 7] as const;
export const MIDI_CHANNEL_COUNT = 16;
export const MAX_PITCH_GLIDE_RANGE = PITCH_GLIDE_RANGES[PITCH_GLIDE_RANGES.length - 1];

export function validPitchGlideRange(value: unknown): value is number {
  return typeof value === 'number' && PITCH_GLIDE_RANGES.some(range => range === value);
}

export function decodePitchGlideRanges(value: unknown, fallback = DEFAULT_PITCH_GLIDE_RANGE): readonly number[] | undefined {
  if (!validPitchGlideRange(fallback)) return undefined;
  if (value === undefined) return Array(MIDI_CHANNEL_COUNT).fill(fallback);
  return validPitchGlideRanges(value) ? [...value] : undefined;
}

export function validPitchGlideRanges(value: unknown): value is readonly number[] {
  if (!Array.isArray(value) || value.length !== MIDI_CHANNEL_COUNT) return false;
  for (const range of value) if (!validPitchGlideRange(range)) return false;
  return true;
}
