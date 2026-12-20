import { type ArrangedPart, tracksInRoleOrder } from '../music/part-role';
import type { CompositionTrack } from './track.model';

export function assignTrackMidiChannel(role: ArrangedPart, tracks: readonly CompositionTrack[]): number {
  if (role === 'drums') return 10;
  const used = new Set(tracks.filter(track => track.role !== 'drums').map(track => track.midiChannel));
  for (let channel = 1; channel <= 16; channel++) if (channel !== 10 && !used.has(channel)) return channel;
  return 1;
}

export type MidiChannelAssignmentMode = 'track-order-rotate' | 'track-order-stretch' | 'legacy';

/** Return a complete channel map while keeping percussion on channel 10. */
export function reassignTrackMidiChannels(tracks: readonly CompositionTrack[], mode: MidiChannelAssignmentMode): ReadonlyMap<string, number> {
  const orderedTracks = tracksInRoleOrder(tracks);
  const melodic = orderedTracks.filter(track => track.role !== 'drums');
  const channels = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16];
  const assignments = new Map<string, number>();
  for (const track of orderedTracks) {
    if (track.role === 'drums') assignments.set(track.id, 10);
  }

  if (mode === 'legacy') {
    const roleChannels: Record<Exclude<ArrangedPart, 'drums'>, readonly number[]> = {
      melody: [1, 7, 8, 16], arpeggio: [2, 3, 4, 5, 6], chords: [11, 12, 13, 14, 15], bass: [9],
    };
    const indices = new Map<string, number>();
    for (const track of melodic) {
      const options = roleChannels[track.role];
      const index = indices.get(track.role) ?? 0;
      assignments.set(track.id, options[index % options.length]);
      indices.set(track.role, index + 1);
    }
    return assignments;
  }

  if (mode === 'track-order-rotate') {
    melodic.forEach((track, index) => assignments.set(track.id, channels[index % channels.length]));
  } else {
    // Stretch repeats adjacent channels, placing the extra copies at the end.
    const copies = Math.max(1, Math.floor(melodic.length / channels.length));
    const extra = Math.max(0, melodic.length - copies * channels.length);
    let next = 0;
    for (const [index, channel] of channels.entries()) {
      const count = copies + Number(index >= channels.length - extra);
      for (let i = 0; i < count && next < melodic.length; i++) assignments.set(melodic[next++].id, channel);
    }
  }
  return assignments;
}
