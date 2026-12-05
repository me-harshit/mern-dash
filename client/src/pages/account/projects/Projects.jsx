import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, EmptyState, SkeletonText, StatusPill, apiErrorMessages } from '../../../components/ui/index.js';
import { ProjectCard, ProjectGrid } from './common.jsx';
import { categoryIcon } from './projectUtils.js';

/**
 * /account/projects — port of legacy user/project/index.blade.php: three tabs.
 *   Live Projects   → project categories with the number of projects you can still apply to
 *   My Applications → applications waiting for review (legacy: status "pending")
 *   My Projects     → projects you've been approved for (legacy users.project_permission)
 * The active tab is kept in ?tab= so it survives reloads and can be linked to.
 */
const TABS = [
  ['live', 'Live Projects', 'categories'],
  ['applications', 'My Applications', 'applications'],
  ['mine', 'My Projects', 'myProjects'],
];

export default function Projects() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'live';
  const [state, setState] = useState({ data: null, error: null });

  useEffect(() => {
    let alive = true;
    api
      .get('/account/projects')
      .then((r) => alive && setState({ data: r.data, error: null }))
      .catch((err) => alive && setState({ data: null, error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, []);

  const { data, error } = state;
  const loading = !data && !error;
  const liveTotal = data?.categories.reduce((n, c) => n + c.count, 0) || 0;
  const countOf = (key) => (key === 'categories' ? liveTotal : data?.[key]?.length || 0);

  return (
    <>
      <PageHeader title="All Projects" icon="fa-regular fa-layer-group" crumbs={[{ label: 'Projects' }]} />

      <div className="card border-0">
        <div className="card-body">
          <ul className="nav nav-tabs" role="tablist">
            {TABS.map(([key, label, field]) => (
              <li className="nav-item" key={key}>
                <a
                  className={`nav-link${tab === key ? ' active' : ''}`}
                  href={`?tab=${key}`}
                  role="tab"
                  aria-selected={tab === key}
                  onClick={(e) => {
                    e.preventDefault();
                    setParams(key === 'live' ? {} : { tab: key }, { replace: true });
                  }}
                >
                  {label}
                  {!loading && countOf(field) > 0 ? <span className="dm-tab-count">{countOf(field)}</span> : null}
                </a>
              </li>
            ))}
          </ul>

          <div className="tab-content ui-fade mt-4" key={tab}>
            {loading && <SkeletonText lines={6} />}
            {error && <EmptyState title="Could not load projects" text={error} />}

            {data && tab === 'live' && (
              <>
                <p className="dm-muted mb-4">Pick a category to see the projects open to you.</p>
                <div className="dm-cat-grid">
                  {data.categories.map((c, i) => (
                    <Link key={c.value} to={`/account/${c.value}/projects`} className={`dm-cat-card dm-rise${c.count ? '' : ' dm-empty-cat'}`} style={{ '--i': i }}>
                      <span className="dm-cat-icon" aria-hidden="true">
                        <i className={categoryIcon(c.value)} />
                      </span>
                      <span className="dm-cat-body">
                        <strong>{c.name}</strong>
                        <span>{c.description}</span>
                      </span>
                      <span className="dm-cat-count">
                        {c.count} {c.count === 1 ? 'project' : 'projects'}
                        <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                      </span>
                    </Link>
                  ))}
                </div>
              </>
            )}

            {data && tab === 'applications' &&
              (data.applications.length ? (
                <ProjectGrid>
                  {data.applications.map((p, i) => (
                    <ProjectCard
                      key={p.uniqueId}
                      project={p}
                      index={i}
                      status={<StatusPill tone="amber" dot>Pending</StatusPill>}
                      actions={
                        <>
                          <Button variant="cancel" size="sm" to={`/account/project-details/${p.uniqueId}`}>
                            Details
                          </Button>
                          <Button size="sm" to={`/account/application-steps/${p.uniqueId}`} icon="fa-solid fa-list-check">
                            Continue
                          </Button>
                        </>
                      }
                    />
                  ))}
                </ProjectGrid>
              ) : (
                <EmptyState
                  icon="fa-regular fa-file-signature"
                  title="No applications waiting"
                  text="Projects you apply to show up here until they're approved."
                  action={
                    <Button size="sm" onClick={() => setParams({}, { replace: true })}>
                      Browse live projects
                    </Button>
                  }
                />
              ))}

            {data && tab === 'mine' &&
              (data.myProjects.length ? (
                <ProjectGrid>
                  {data.myProjects.map((p, i) => (
                    <ProjectCard
                      key={p.uniqueId || p.id}
                      project={p}
                      index={i}
                      status={<StatusPill tone="green" dot>Approved</StatusPill>}
                      actions={
                        <Button size="sm" to={`/account/assign-project/${p.id}`} icon="fa-solid fa-play">
                          Start
                        </Button>
                      }
                    />
                  ))}
                </ProjectGrid>
              ) : (
                <EmptyState icon="fa-regular fa-folder-open" title="No projects yet" text="Once an application is approved, the project appears here and you can start working." />
              ))}
          </div>
        </div>
      </div>
    </>
  );
}
