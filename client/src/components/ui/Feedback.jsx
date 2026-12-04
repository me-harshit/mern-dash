/** Full-screen loader — legacy #preloader (img/svgs/loader.svg). */
export function PageLoader() {
  return (
    <div className="ui-page-loader" role="status" aria-label="Loading">
      <img src="/img/svgs/loader.svg" alt="" />
    </div>
  );
}

/** Inline spinner (inherits text colour). */
export function Spinner({ className = '' }) {
  return <span className={`ui-spinner ${className}`} role="status" aria-label="Loading" />;
}

/** Shimmering placeholder block. */
export function Skeleton({ width = '100%', height = 14, radius, circle = false, className = '', style }) {
  return (
    <span
      className={`ui-skeleton ${className}`}
      aria-hidden="true"
      style={{
        width: circle ? height : width,
        height,
        borderRadius: circle ? '50%' : radius,
        ...style,
      }}
    />
  );
}

/** Several skeleton lines (last one shorter), e.g. for text/table placeholders. */
export function SkeletonText({ lines = 3, gap = 10, height = 12 }) {
  return (
    <div style={{ display: 'grid', gap }}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} height={height} width={i === lines - 1 ? '60%' : '100%'} />
      ))}
    </div>
  );
}

/**
 * Empty list / no-data state. Use a legacy illustration (`image`, e.g. /img/files/no-notification.png)
 * or a Font Awesome `icon`.
 */
export function EmptyState({ image, icon = 'fa-solid fa-inbox', title, text, action }) {
  return (
    <div className="ui-empty ui-fade">
      {image ? (
        <img src={image} alt="" />
      ) : (
        <div className="ui-empty-icon">
          <i className={icon} />
        </div>
      )}
      {title && <h5>{title}</h5>}
      {text && <p>{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
