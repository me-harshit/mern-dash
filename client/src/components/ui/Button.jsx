import { Link } from 'react-router-dom';
import { Spinner } from './Feedback.jsx';

/**
 * Legacy Bootstrap button (`btn btn-<variant>`) with a loading state.
 * Renders a router <Link> when `to` is given.
 *   <Button loading={saving} type="submit">Update</Button>
 *   <Button variant="cancel" to="/account/dashboard">Return</Button>
 */
export default function Button({
  variant = 'primary',
  size,
  loading = false,
  loadingText,
  icon,
  to,
  className = '',
  children,
  disabled,
  type = 'button',
  ...rest
}) {
  const cls = ['btn', variant && `btn-${variant}`, size && `btn-${size}`, loading && 'ui-btn-loading', className]
    .filter(Boolean)
    .join(' ');
  const content = (
    <>
      {loading ? <Spinner /> : icon ? <i className={`${icon} mr-1`} /> : null}
      {loading && loadingText ? loadingText : children}
    </>
  );

  if (to) {
    return (
      <Link to={to} className={cls} {...rest}>
        {content}
      </Link>
    );
  }
  return (
    <button type={type} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {content}
    </button>
  );
}
