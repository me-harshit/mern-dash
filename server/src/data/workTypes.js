/**
 * Project work types × media — the single registry every project page asks (plan: claude.ai artifact "Dash project routes").
 * A project is one WORK TYPE (what the worker does) on one or two MEDIA (what data). Each work type is its own module
 * with its own admin / user / QC pages; media only changes the viewer or uploader inside a page.
 *
 * Legacy projects only have `type` (14 values). They are NOT rewritten (convert:legacy would overwrite a backfill on
 * re-sync): `workTypeOf()` derives work type + media from `type` whenever `workType` is missing. New projects store
 * `workType` + `media` and keep `type` set to the closest legacy value.
 */
export const MEDIA = [
  { value: 'image', label: 'Image', icon: 'fa-image' },
  { value: 'audio', label: 'Audio', icon: 'fa-waveform-lines' },
  { value: 'video', label: 'Video', icon: 'fa-video' },
  { value: 'document', label: 'Document', icon: 'fa-file-lines' },
  { value: 'text', label: 'Text', icon: 'fa-text' },
];

export const WORK_TYPES = [
  { value: 'collection', label: 'Collection', description: 'Workers upload their own files into folders', icon: 'fa-folder-arrow-up', media: ['image', 'audio', 'video', 'document'], maxMedia: 2, built: true },
  { value: 'speech', label: 'Speech', description: 'Participants record audio in the browser from a text or image prompt', icon: 'fa-microphone-lines', media: ['text', 'image'], maxMedia: 1, built: true },
  { value: 'transcription', label: 'Transcription', description: 'Workers listen, then write what was said', icon: 'fa-keyboard', media: ['audio', 'video'], maxMedia: 1 },
  { value: 'translation', label: 'Translation', description: 'Workers rewrite a text in another language', icon: 'fa-language', media: ['text'], maxMedia: 1 },
  { value: 'annotation', label: 'Annotation', description: 'Workers answer tasks about data', icon: 'fa-draw-square', media: ['text', 'image', 'audio', 'video', 'document'], maxMedia: 1 },
];

/** Legacy `projects.type` → work type, media and options. */
export const LEGACY_TYPES = {
  image: { workType: 'collection', media: ['image'] },
  video: { workType: 'collection', media: ['video'] },
  video_image: { workType: 'collection', media: ['image', 'video'] },
  document: { workType: 'collection', media: ['document'] },
  text_to_speech: { workType: 'speech', media: ['text'] },
  image_to_speech: { workType: 'speech', media: ['image'] },
  audio_to_text: { workType: 'transcription', media: ['audio'] },
  podcast: { workType: 'transcription', media: ['audio'], options: { segments: true } },
  text_to_text: { workType: 'translation', media: ['text'] },
  annotation_text_question: { workType: 'annotation', media: ['text'], options: { format: 'question-form' } },
  annotation_question_answer: { workType: 'annotation', media: ['text'], options: { format: 'qa' } },
  annotation_task: { workType: 'annotation', media: ['text'], options: { format: 'external-link' } },
  qa_annotation: { workType: 'annotation', media: ['text'], options: { format: 'json-review' } },
  annotation: { workType: 'annotation', media: ['text'], options: { format: 'buckets' } }, // skipped module, no project uses it
};

/**
 * `projects.type` for a new project, so the user pages (categories keyed by type) keep working: the legacy value when one
 * exists (image, video, video_image, document), otherwise `collection_<media…>` (e.g. collection_audio), listed in the
 * "Data Collection" user category. Only Collection can be created so far (its module is the first one built).
 */
export function legacyTypeFor(workType, media) {
  const key = [...media].sort().join('+');
  const hit = Object.entries(LEGACY_TYPES).find(([, l]) => l.workType === workType && [...l.media].sort().join('+') === key && !l.options);
  return hit ? hit[0] : `${workType.replace(/-/g, '_')}_${[...media].sort().join('_')}`;
}

/** Every collection_<media> type that has no legacy value (user category "Data Collection"). */
export const NEW_COLLECTION_TYPES = (() => {
  const m = WORK_TYPES[0].media;
  const sets = [...m.map((a) => [a]), ...m.flatMap((a, i) => m.slice(i + 1).map((b) => [a, b]))];
  return [...new Set(sets.map((s) => legacyTypeFor('collection', s)))].filter((t) => !LEGACY_TYPES[t]);
})();

export const WORK_TYPE_VALUES = WORK_TYPES.map((w) => w.value);
export const MEDIA_VALUES = MEDIA.map((m) => m.value);
const byValue = (list, v) => list.find((x) => x.value === v);

/** { workType, media: [..], options, legacy: bool } for any project (new or converted). */
/** Old work-type names that may still be stored on a project (Read Aloud was renamed Speech on 2026-12-10). */
const RENAMED = { 'read-aloud': 'speech' };

export function workTypeOf(p) {
  const stored = RENAMED[p?.workType] || p?.workType;
  if (stored && byValue(WORK_TYPES, stored)) {
    return { workType: stored, media: Array.isArray(p.media) && p.media.length ? p.media : [], options: p.options || {}, legacy: false };
  }
  const l = LEGACY_TYPES[p?.type];
  return l ? { workType: l.workType, media: l.media, options: { ...(l.options || {}) }, legacy: true } : { workType: null, media: [], options: {}, legacy: true };
}

/** "Collection · Image + Video" */
export function workTypeLabel(p) {
  const { workType, media } = workTypeOf(p);
  const w = byValue(WORK_TYPES, workType);
  if (!w) return p?.type ? String(p.type).replace(/_/g, ' ') : 'Unknown';
  const m = media.map((v) => byValue(MEDIA, v)?.label || v).join(' + ');
  return m ? `${w.label} · ${m}` : w.label;
}

/** Mongo filter: projects of this work type (and optionally this media), new or legacy. */
export function workTypeFilter(workType, media) {
  const legacy = Object.entries(LEGACY_TYPES)
    .filter(([, l]) => (!workType || l.workType === workType) && (!media || l.media.includes(media)))
    .map(([t]) => t);
  const modern = { workType: workType || { $exists: true, $ne: null } };
  if (media) modern.media = media;
  return { $or: [modern, { workType: { $in: [null] }, type: { $in: legacy } }] };
}

/**
 * Collection options: the admin defines the project's folders (no folder names in code). Each folder says which of the
 * project's media it takes, how many files, the size limit per file and instructions. Folders are created for a user
 * from this list when the user starts work (Collection module).
 */
export const COLLECTION_LIMITS = { maxFolders: 50, maxFiles: 10000, maxSizeMb: 2048, defaultSizeMb: { image: 20, audio: 100, video: 500, document: 25 } };

/**
 * Speech (user decisions 2026-12-10; was "Read Aloud"): one shared pool of text or image prompts, handed out in import order.
 * Each participant holds `perParticipant` prompts at a time (services/speechPool.js); recordings are mono WAV at the project's
 * sample rate (legacy audioKHZ: 16000 / 18000 / 44100, default 44100); pay = accepted audio time, per minute or per hour.
 */
export const SPEECH = {
  sampleRates: [16000, 18000, 22050, 44100, 48000],
  defaultSampleRate: 44100,
  maxPerParticipant: 100,
  defaultPerParticipant: 5,
  maxAcceptedCap: 1000000,
  maxRejections: 3, // the third rejection sends the prompt back to the pool for someone else
  idleDays: 14, // a participant's unrecorded prompts go back to the pool after this many days without activity
  skipReasons: [
    { value: 'unreadable', label: 'I can’t read it (blurry, cut off, too small)' },
    { value: 'language', label: 'It’s not in the project’s language' },
    { value: 'offensive', label: 'It’s offensive or inappropriate' },
    { value: 'other', label: 'Something else' },
  ],
  maxSeconds: 1800,
  maxPromptChars: 5000,
  maxImportRows: 50000,
  maxImageMb: 20,
};

/** For the client (served by /api/admin/projects/options). */
export const workTypeOptions = () => ({ workTypes: WORK_TYPES, media: MEDIA, collectionLimits: COLLECTION_LIMITS, speech: SPEECH });
