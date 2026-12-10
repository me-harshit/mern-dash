import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, EmptyState, SkeletonText, apiErrorMessages } from '../../../components/ui/index.js';
import { categoryIcon } from './projectUtils.js';

/** Loads a project by its legacy numeric id (old URLs, sidebar "My Projects"). */
function useLegacyProject(id) {
  const [state, setState] = useState({ key: null, data: null, error: null });
  useEffect(() => {
    let alive = true;
    api
      .get(`/account/projects/legacy/${encodeURIComponent(id)}`)
      .then((r) => alive && setState({ key: id, data: r.data, error: null }))
      .catch((err) => alive && setState({ key: id, data: null, error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [id]);
  return { loading: state.key !== id, ...state };
}

function Shell({ title, children }) {
  return (
    <>
      <PageHeader title={title} icon="fa-regular fa-folder-open" crumbs={[{ label: 'Projects', to: '/account/projects' }, { label: title }]} />
      <div className="card border-0">
        <div className="card-body">{children}</div>
      </div>
    </>
  );
}

/**
 * /account/project-applied/:id — legacy "Apply" link (numeric id, applied without showing the terms).
 * Sends the user to the project page, where applying always goes through the terms when there are any.
 */
export function ProjectApplied() {
  const { id } = useParams();
  const { loading, data, error } = useLegacyProject(id);
  if (data) return <Navigate to={`/account/project-details/${data.project.uniqueId}`} replace state={{ apply: true }} />;
  return <Shell title="Project">{loading ? <SkeletonText lines={4} /> : <EmptyState title="Project not found" text={error} />}</Shell>;
}

/**
 * /account/assign-project/:id — legacy assignProjects(): the work area of an approved project. Legacy sent
 * each project type to its own module (folders, recordings, annotation, …); those are being ported as one
 * generic project work area. Until then this page confirms access and links back.
 */
export function ProjectWorkspace() {
  const { id } = useParams();
  const { loading, data, error } = useLegacyProject(id);
  const p = data?.project;
  // modules already ported open their own work area (generic routes keyed by work type, plan "Dash project routes")
  if (p && data.permitted && ['collection', 'read-aloud'].includes(p.workType)) return <Navigate to={`/account/work/${p.workType}/${p.uniqueId}`} replace />;
  return (
    <Shell title={p?.name || 'My Projects'}>
      {loading && <SkeletonText lines={4} />}
      {!loading && error && <EmptyState title="Project not found" text={error} />}
      {!loading && p && !data.permitted && (
        <EmptyState
          icon="fa-regular fa-lock"
          title="You don't have access to this project yet"
          text="Apply to the project and wait for approval. You can follow your application on its steps page."
          action={
            <Button size="sm" to={`/account/project-details/${p.uniqueId}`}>
              View the project
            </Button>
          }
        />
      )}
      {!loading && p && data.permitted && (
        <EmptyState
          icon={categoryIcon(p.category)}
          title={`${p.typeLabel} work area`}
          text="You're approved for this project. The task workspace is being moved to the new Dash and will open here soon."
          action={
            <Button size="sm" variant="cancel" to="/account/projects?tab=mine" icon="fa-solid fa-arrow-left">
              My projects
            </Button>
          }
        />
      )}
    </Shell>
  );
}
