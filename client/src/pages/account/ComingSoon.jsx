import { useLocation } from 'react-router-dom';
import PageHeader from '../../components/PageHeader.jsx';
import { Button, EmptyState } from '../../components/ui/index.js';

/** Placeholder for sidebar pages that haven't been ported from the legacy app yet. */
export default function ComingSoon({ title, icon = 'fa-solid fa-person-digging' }) {
  const home = useLocation().pathname.startsWith('/admin') ? '/admin/dashboard' : '/account/dashboard';
  return (
    <>
      <PageHeader title={title} crumbs={[{ label: title }]} />
      <div className="card border-0 ui-reveal">
        <div className="card-body">
          <EmptyState
            icon={icon}
            title={title}
            text="This page hasn’t been migrated from the legacy app yet."
            action={<Button to={home} variant="primary">Back to Dashboard</Button>}
          />
        </div>
      </div>
    </>
  );
}
