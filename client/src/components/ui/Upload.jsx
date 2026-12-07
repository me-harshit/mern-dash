import { useId, useRef, useState } from 'react';

/**
 * Drag-and-drop file picker (replaces legacy Dropzone.js). Click, keyboard (Enter / Space) or drop.
 *   <UploadDropzone accept="image/*,.heic" multiple onFiles={(files) => …} title="Drop photos here" hint="JPG, PNG or HEIC · up to 20 MB each" />
 * It only picks files; uploading (queue, progress) is up to the page.
 */
export function UploadDropzone({ accept, multiple = true, disabled = false, onFiles, title = 'Drop files here', hint, icon = 'fa-regular fa-cloud-arrow-up' }) {
  const input = useRef(null);
  const uid = useId();
  const [over, setOver] = useState(false);

  const pick = (list) => {
    const files = Array.from(list || []);
    if (files.length && !disabled) onFiles(multiple ? files : files.slice(0, 1));
  };

  return (
    <div
      className={`ui-dropzone${over ? ' is-over' : ''}${disabled ? ' is-disabled' : ''}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      aria-describedby={hint ? `${uid}-hint` : undefined}
      onClick={() => !disabled && input.current?.click()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          input.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        pick(e.dataTransfer.files);
      }}
    >
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = '';
        }}
      />
      <span className="ui-dropzone-icon" aria-hidden="true">
        <i className={icon} />
      </span>
      <strong className="ui-dropzone-title">{title}</strong>
      <span className="ui-dropzone-sub">
        or <u>browse your device</u>
      </span>
      {hint && (
        <small id={`${uid}-hint`} className="ui-dropzone-hint">
          {hint}
        </small>
      )}
    </div>
  );
}
