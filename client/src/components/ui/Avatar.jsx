import { useState } from 'react';
import { initials, photoPath } from './utils.js';

/**
 * User avatar: profile photo, or coloured initials when there is no photo / it fails to load.
 * `className` lets it reuse legacy sizing classes (e.g. "avatar avatar-md", "rounded-circle").
 */
export default function Avatar({ user, size = 40, className = '', style }) {
  const src = photoPath(user);
  const [failedSrc, setFailedSrc] = useState(null);
  const showImg = src && failedSrc !== src;

  return (
    <span
      className={`ui-avatar ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(11, size * 0.36), ...style }}
      title={user?.name}
    >
      {showImg ? <img src={src} alt={user?.name || ''} onError={() => setFailedSrc(src)} /> : initials(user?.name)}
    </span>
  );
}
