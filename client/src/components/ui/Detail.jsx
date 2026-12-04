import { toneOf } from './utils.js';
import Button from './Button.jsx';
import { SkeletonText } from './Feedback.jsx';

/** Coloured pill for a status-like value. `tone` overrides the automatic one. */
export function StatusPill({ value, tone, children, dot = false }) {
  if (value == null && !children) return null;
  const t = tone || toneOf(value);
  return (
    <span className={`dm-pill${t === 'blue' ? '' : ` dm-tone-${t}`}${dot ? ' dm-pill-dot' : ''}`}>{children ?? value}</span>
  );
}

/**
 * Read-only record page (ticket, notification, payout …): header with eyebrow + id + title + status,
 * a grid of meta fields, then text sections, then a back button and actions.
 *   <DetailView eyebrow="Support request" id={t.ticketId} title={t.subject} status={<StatusPill value={t.status} />}
 *     fields={[{ icon: 'fa-solid fa-tag', label: 'Category', value: t.category }]}
 *     sections={[{ label: 'Message', body: t.message, pre: true }]}
 *     back={{ to: '/account/support', label: 'Back to support requests' }} />
 * `loading` shows a skeleton; `error` (a node, usually an EmptyState) replaces the body.
 */
export function DetailView({ eyebrow, id, title, status, fields = [], sections = [], back, actions, loading, error, children }) {
  return (
    <div className="dm-detail">
      <div className="card dm-detail-card">
        {loading ? (
          <div className="dm-detail-pad">
            <SkeletonText lines={7} />
          </div>
        ) : error ? (
          <div className="dm-detail-pad">{error}</div>
        ) : (
          <div className="ui-fade">
            <header className="dm-detail-head">
              <div className="dm-detail-headtext">
                {(eyebrow || id) && (
                  <div className="dm-detail-eyebrow">
                    {eyebrow}
                    {id && <span className="dm-detail-id">#{id}</span>}
                  </div>
                )}
                {title && <h2 className="dm-detail-title">{title}</h2>}
              </div>
              {status && <div className="dm-detail-status">{status}</div>}
            </header>

            {fields.length > 0 && (
              <dl className="dm-detail-meta">
                {fields.map((f, i) => (
                  <div className="dm-meta dm-rise" style={{ '--i': i }} key={f.label}>
                    {f.icon && (
                      <span className="dm-meta-icon" aria-hidden="true">
                        <i className={f.icon} />
                      </span>
                    )}
                    <div>
                      <dt>{f.label}</dt>
                      <dd>{f.value === '' || f.value == null ? <span className="dm-muted">—</span> : f.value}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            )}

            {sections
              .filter((s) => s && !s.hidden)
              .map((s) => (
                <section className={`dm-detail-section${s.tone ? ` dm-section-${s.tone}` : ''}`} key={s.label}>
                  <h3>
                    {s.icon && <i className={`${s.icon} mr-2`} aria-hidden="true" />}
                    {s.label}
                    {s.meta && <span className="dm-detail-section-meta">{s.meta}</span>}
                  </h3>
                  <div className={`dm-detail-body${s.pre ? ' ui-pre-line' : ''}`}>{s.body}</div>
                </section>
              ))}

            {children}
          </div>
        )}

        {(back || actions) && (
          <footer className="dm-detail-foot">
            {back && (
              <Button variant="cancel" to={back.to} icon="fa-solid fa-arrow-left">
                {back.label || 'Back'}
              </Button>
            )}
            {actions && <div className="dm-detail-actions">{actions}</div>}
          </footer>
        )}
      </div>
    </div>
  );
}
