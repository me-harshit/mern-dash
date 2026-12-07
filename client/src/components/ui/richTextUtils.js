/** Helpers for the kit RichTextEditor (kept apart so RichText.jsx only exports components). */

/** Video hosts the server keeps (server utils/html.js PROJECT_HTML.allowedIframeHostnames). */
export const VIDEO_HOSTS = ['gts.ai', 'www.gts.ai', 'dash.gts.ai', 'drive.google.com', 'www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com', 'www.loom.com'];

/** What must survive the visual editor: the text and the counts of media, tables, links, list items, headings. */
export function htmlSignature(html) {
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
  const n = (sel) => doc.querySelectorAll(sel).length;
  return [doc.body.textContent.replace(/\s+/g, ' ').trim(), n('img'), n('iframe'), n('table'), n('a[href]'), n('li'), n('h1,h2,h3,h4,h5,h6')].join('|');
}
export const isEmptyHtml = (html) => !html || htmlSignature(html) === '|0|0|0|0|0|0';

/** youtube / vimeo / drive / loom page links → their embeddable player URL (null when the host isn't allowed). */
export function embedUrl(raw) {
  let u;
  try {
    u = new URL(String(raw).trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  if (/(^|\.)youtube\.com$/.test(u.hostname) && u.searchParams.get('v')) return `https://www.youtube.com/embed/${u.searchParams.get('v')}`;
  if (u.hostname === 'youtu.be') return `https://www.youtube.com/embed${u.pathname}`;
  if (u.hostname === 'vimeo.com' && /^\/\d+/.test(u.pathname)) return `https://player.vimeo.com/video${u.pathname}`;
  if (u.hostname === 'drive.google.com') return u.href.replace(/\/(view|edit)(\?.*)?$/, '/preview');
  if (u.hostname === 'www.loom.com') return u.href.replace('/share/', '/embed/');
  return VIDEO_HOSTS.includes(u.hostname) ? u.href : null;
}
