import { useState } from 'react';
import { MEDIA_ICON } from './collectionUtils.js';

/** Thumbnail of an uploaded file (image, first frame of a video, or an icon) — worker and review pages. */
export default function FileThumb({ file }) {
  const [broken, setBroken] = useState(false);
  if (broken || !file.src || file.media === 'document' || file.media === 'audio') {
    return (
      <span className="dm-file-icon">
        <i className={`fa-regular ${MEDIA_ICON[file.media] || 'fa-file'}`} aria-hidden="true" />
        {broken ? <small>File no longer available</small> : file.media === 'image' && <small>No preview</small>}
      </span>
    );
  }
  if (file.media === 'video') {
    return (
      <>
        <video src={`${file.src}#t=0.5`} preload="metadata" muted playsInline onError={() => setBroken(true)} />
        <span className="dm-file-play" aria-hidden="true">
          <i className="fa-solid fa-play" />
        </span>
      </>
    );
  }
  return <img src={file.src} alt="" loading="lazy" onError={() => setBroken(true)} />;
}
