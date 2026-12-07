/** Helpers shared by the project pages. */

// icon per project category (server: models/Project.js PROJECT_CATEGORIES)
const CATEGORY_ICONS = {
  text_to_speech: 'fa-waveform-lines',
  text_to_text: 'fa-text',
  image: 'fa-image',
  image_to_speech: 'fa-image-polaroid',
  annotation: 'fa-draw-square',
  video: 'fa-video',
  audio_to_text: 'fa-microphone-lines',
  podcast: 'fa-podcast',
  video_image: 'fa-photo-film',
  document: 'fa-file-lines',
  collection: 'fa-folder-arrow-up',
};
export const categoryIcon = (category) => `fa-regular ${CATEGORY_ICONS[category] || 'fa-folder-open'}`;

export const price = (n) => `$${(Number(n) || 0).toFixed(2)}`;
