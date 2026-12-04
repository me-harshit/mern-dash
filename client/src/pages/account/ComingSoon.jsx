import PageHeader from '../../components/PageHeader.jsx';
import { Button, EmptyState } from '../../components/ui/index.js';

/** Placeholder for sidebar pages that haven't been ported from the legacy app yet. */
export default function ComingSoon({ title, icon = 'fa-solid fa-person-digging' }) {
  return (
    <>
      <PageHeader title={title} crumbs={[{ label: title }]} />
      <div className="card border-0 ui-reveal">
        <div className="card-body">
          <EmptyState
            icon={icon}
            title={title}
            text="This page hasn’t been migrated from the legacy app yet."
            action={<Button to="/account/dashboard" variant="primary">Back to Dashboard</Button>}
          />
        </div>
      </div>
    </>
  );
}
