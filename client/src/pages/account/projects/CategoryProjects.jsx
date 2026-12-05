import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, EmptyState, SkeletonText, apiErrorMessages } from '../../../components/ui/index.js';
import { ProjectCard, ProjectGrid } from './common.jsx';
import { categoryIcon } from './projectUtils.js';

/**
 * /account/:category/projects — port of legacy user/project/projects.blade.php:
 * live projects of one category that you haven't applied to yet (Details / Apply).
 */
export default function CategoryProjects() {
  const { category } = useParams();
  const [state, setState] = useState({ key: null, data: null, error: null });

  useEffect(() => {
    let alive = true;
    api
      .get(`/account/projects/category/${encodeURIComponent(category)}`)
      .then((r) => alive && setState({ key: category, data: r.data, error: null }))
      .catch((err) => alive && setState({ key: category, data: null, error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [category]);

  const loading = state.key !== category;
  const { data, error } = state;
  const name = data?.category.name || 'Category';

  return (
    <>
      <PageHeader
        title={loading ? 'Projects' : name}
        icon={categoryIcon(data?.category.value)}
        crumbs={[{ label: 'Projects', to: '/account/projects' }, { label: name }]}
        actions={
          <Button variant="cancel" to="/account/projects" icon="fa-solid fa-arrow-left">
            All categories
          </Button>
        }
      />

      {loading && (
        <div className="card border-0">
          <div className="card-body">
            <SkeletonText lines={6} />
          </div>
        </div>
      )}
      {!loading && error && (
        <div className="card border-0">
          <div className="card-body">
            <EmptyState title="Could not load projects" text={error} />
          </div>
        </div>
      )}
      {!loading && data && (
        <>
          {data.category.description && <p className="dm-muted mb-4">{data.category.description}</p>}
          {data.projects.length ? (
            <ProjectGrid>
              {data.projects.map((p, i) => (
                <ProjectCard
                  key={p.uniqueId}
                  project={p}
                  index={i}
                  actions={
                    <>
                      <Button variant="cancel" size="sm" to={`/account/project-details/${p.uniqueId}`}>
                        Details
                      </Button>
                      <Button size="sm" to={`/account/project-details/${p.uniqueId}`} state={{ apply: true }} icon="fa-solid fa-arrow-right">
                        Apply
                      </Button>
                    </>
                  }
                />
              ))}
            </ProjectGrid>
          ) : (
            <div className="card border-0">
              <div className="card-body">
                <EmptyState
                  icon={categoryIcon(data.category.value)}
                  title="No open projects here right now"
                  text="New projects are added regularly. Check the other categories or come back soon."
                  action={
                    <Button size="sm" to="/account/projects">
                      Browse categories
                    </Button>
                  }
                />
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
