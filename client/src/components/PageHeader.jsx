import { Link } from 'react-router-dom';

/**
 * Legacy page header: title + breadcrumb "User › …".
 * crumbs: [{ label, to? }] — the last one is the current page.
 */
export default function PageHeader({ title, crumbs = [] }) {
  return (
    <div className="page-header mt-5-7">
      <div className="page-leftheader">
        <h4 className="page-title mb-0">{title}</h4>
        <ol className="breadcrumb mb-2">
          <li className="breadcrumb-item">
            <Link to="/account/dashboard">
              <i className="fa-solid fa-chart-tree-map mr-2 fs-12" />
              User
            </Link>
          </li>
          {crumbs.map((c, i) => (
            <li
              key={c.label}
              className={`breadcrumb-item${i === crumbs.length - 1 && crumbs.length > 1 ? ' active' : ''}`}
              aria-current="page"
            >
              {c.to ? <Link to={c.to}> {c.label}</Link> : <a href="#" onClick={(e) => e.preventDefault()}> {c.label}</a>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
