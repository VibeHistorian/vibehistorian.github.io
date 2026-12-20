import type { CompositionProject } from './project.model';
import type { ArrangedPart } from '../music/part-role';
import { layOutTrackPhrase } from '../music/phrase';
import { shouldGenerateTrackInSection } from '../music/arrangement-generator';
import { sectionDurationBeats, sectionTranspose } from '../music/section-context';
import { sectionPhraseBounds } from '../music/phrase-bounds';
import { applyPhraseGlideEdits, appendPhraseGlideEdit, clipGlideSegments, GLIDE_LANES, overlayGlideSegments, type GlideSegment } from '../music/phrase-glides';
import { decodePhraseGlideEdits } from './project-glide-decoder';
import { hasManualPhrase } from '../music/phrase-range-edit';
import { copyPartSettings, partPatchesEqual, resolvePartTrack, sectionTrackSettingsDifferences } from '../music/part-settings';

export interface ArrangementPhraseSource { readonly sectionId: string; readonly trackId?: string; readonly role?: ArrangedPart; }
export interface ArrangementPhraseTarget { readonly sectionId: string; readonly trackId: string; }
export interface ArrangementPhraseCopy { readonly source: ArrangementPhraseSource; readonly target: ArrangementPhraseTarget; }

/** Copy effective parameters between generated peers, otherwise freeze sounding material locally. */
export function copyArrangementPhrase(project: CompositionProject, { source, target }: ArrangementPhraseCopy): CompositionProject {
  const section = project.arrangement.find(section => section.id === source.sectionId);
  const destination = project.arrangement.find(section => section.id === target.sectionId);
  const destinationTrack = project.tracks.find(track => track.id === target.trackId);
  if (!section || !destination || !destinationTrack
    || source.sectionId === target.sectionId && source.trackId === target.trackId
    || !source.trackId && !source.role) return project;
  const sourceTrack = source.trackId ? project.tracks.find(track => track.id === source.trackId) : undefined;
  if (source.trackId && (!sourceTrack || !shouldGenerateTrackInSection(section, sourceTrack))) return project;
  const sourceUsesGeneratedPhrase = sourceTrack && section.trackPhrases?.[sourceTrack.id] === undefined
    && (!hasManualPhrase(sourceTrack) || section.generatedTrackIds?.includes(sourceTrack.id));
  const targetUsesGeneratedPhrase = destination.trackPhrases?.[destinationTrack.id] === undefined
    && (!hasManualPhrase(destinationTrack) || destination.generatedTrackIds?.includes(destinationTrack.id));
  if (sourceTrack?.role === destinationTrack.role && sourceUsesGeneratedPhrase && targetUsesGeneratedPhrase) {
    const settings = resolvePartTrack(sourceTrack, section, project.melodyGlobal).generatorSettings;
    const patch = sectionTrackSettingsDifferences(destinationTrack, destination, settings, project.melodyGlobal);
    if (destination.trackPresence[destinationTrack.id]
      && partPatchesEqual(destination.trackPartOverrides?.[destinationTrack.id], patch)) return project;
    const trackPartOverrides = { ...destination.trackPartOverrides };
    if (Object.keys(patch).length) trackPartOverrides[destinationTrack.id] = copyPartSettings(patch);
    else delete trackPartOverrides[destinationTrack.id];
    return { ...project, arrangement: project.arrangement.map(item => item.id === destination.id
      ? { ...item, trackPresence: { ...item.trackPresence, [destinationTrack.id]: true }, trackPartOverrides }
      : item) };
  }
  const tracks = project.tracks.filter(track => (source.trackId ? track.id === source.trackId : track.role === source.role)
    && shouldGenerateTrackInSection(section, track));
  const startBeat = project.arrangement.slice(0, project.arrangement.indexOf(section))
    .reduce((sum, section) => sum + sectionDurationBeats(project, section), 0);
  // Store pitches relative to the destination section's transpose.
  const untransposed = { ...project, transposeSemitones: 0 };
  const transpose = sectionTranspose(destination, destinationTrack.role);
  const notes = tracks.flatMap(track => layOutTrackPhrase(untransposed, track, false, true)
    .filter(note => note.sectionId === section.id)
    .map((note, index) => ({ id: 'copy-' + track.id + '-' + index, midi: Math.max(0, Math.min(127, note.midi - transpose)),
      startBeat: note.startBeat - startBeat, durationBeats: note.durationBeats, velocity: note.velocity })));
  if (!notes.length) return project;
  const sourceEnd = sectionDurationBeats(project, section), sourceBounds = sectionPhraseBounds(project, section);
  const sourceGlides = tracks.map(track => applyPhraseGlideEdits(track.phraseGlides,
    Object.hasOwn(section.trackGlides ?? {}, track.id) ? section.trackGlides![track.id] : undefined, sourceEnd, sourceBounds));
  const endBeat = sectionDurationBeats(project, destination), bounds = sectionPhraseBounds(project, destination);
  const previous = Object.hasOwn(destination.trackGlides ?? {}, target.trackId) ? destination.trackGlides![target.trackId] : undefined;
  let edits = previous;
  for (const lane of GLIDE_LANES) {
    const segments = clipGlideSegments(sourceGlides.reduce<readonly GlideSegment[]>((base, phrase) =>
      overlayGlideSegments(base, phrase[lane]), []), bounds.startBeat, bounds.endBeat);
    if (!segments.length && !destinationTrack.phraseGlides?.some(edit => edit.lane === lane)
      && !previous?.some(edit => edit.lane === lane)) continue;
    edits = appendPhraseGlideEdit(edits, { lane, startBeat: 0, endBeat,
      pickupBeats: -bounds.startBeat, tailBeats: bounds.endBeat - endBeat, segments });
  }
  if (edits && !decodePhraseGlideEdits(edits)) return project;
  return { ...project, arrangement: project.arrangement.map(section => section.id === target.sectionId
    ? { ...section, trackPresence: { ...section.trackPresence, [target.trackId]: true },
      trackPhrases: { ...section.trackPhrases, [target.trackId]: notes },
      ...(edits ? { trackGlides: { ...section.trackGlides, [target.trackId]: edits } } : {}),
    } : section) };
}
