import { Link, useLocation } from 'react-router-dom';

/**
 * Page header: breadcrumb above the title, actions on the right (2026 redesign of the legacy page-header).
 * crumbs: [{ label, to? }] — the last one is the current page. actions: right-side buttons.
 * `icon` is kept for API compatibility with the legacy header (no longer shown).
 */
// eslint-disable-next-line no-unused-vars
export default function PageHeader({ title, crumbs = [], icon, actions }) {
  const admin = useLocation().pathname.startsWith('/admin');
  return (
    <div className="dm-page-head">
      <div>
        <ol className="dm-crumbs" aria-label="Breadcrumb">
          <li>
            <Link to={admin ? '/admin/dashboard' : '/account/dashboard'}>{admin ? 'Admin' : 'Account'}</Link>
          </li>
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <li key={c.label} aria-current={last ? 'page' : undefined}>
                {c.to && !last ? <Link to={c.to}>{c.label}</Link> : c.label}
              </li>
            );
          })}
        </ol>
        <h1 className="dm-page-title">{title}</h1>
      </div>
      {actions && <div className="dm-page-actions">{actions}</div>}
    </div>
  );
}
