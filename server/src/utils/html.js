import sanitizeHtml from 'sanitize-html';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/**
 * Undo PHP htmlspecialchars() on legacy-stored text ("wasn&#039;t" → "wasn't"). Safe on plain text that
 * contains no entities; React escapes the result again when rendering.
 */
export function plainText(value) {
  if (value == null) return '';
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const SAFE_HTML = {
  allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'span', 'u', 's', 'font'],
  allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt', 'width', 'height'], '*': ['style', 'class'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  transformTags: { a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }) },
};

/** Admin-written HTML (legacy printed it raw with {!! !!}) → safe HTML for dangerouslySetInnerHTML. */
export const safeHtml = (value) => (value ? sanitizeHtml(String(value), SAFE_HTML) : '');
