import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Button, EmptyState, Modal, SkeletonText, StatusPill, apiErrorMessages } from '../../../components/ui/index.js';

/**
 * /account/evaluation-assessment and /account/certification-assessment — port of legacy
 * user/evaluation/index.blade.php and user/certification/index.blade.php (same page, different assessment type):
 * Available / Pending / Failed / Completed tabs.
 */
const TABS = [
  ['available', 'Available'],
  ['pending', 'Pending'],
  ['failed', 'Failed'],
  ['passed', 'Completed'],
];
const BADGE = {
  pending: ['amber', 'In Progress', 'Admin will approve your assessment soon'],
  failed: ['red', 'Failed'],
  passed: ['green', 'Passed'],
};
const textOf = (html) => {
  const div = document.createElement('div');
  div.innerHTML = (html || '').replace(/<br\s*\/?>/gi, ' ');
  return div.textContent || '';
};
const clip = (s, n = 100) => (s.length > n ? `${s.slice(0, n)}...` : s);

export default function Assessments({ type = 'test' }) {
  const certification = type === 'certification';
  const title = certification ? 'Certifications' : 'Assessments';
  const navigate = useNavigate();
  const [data, setData] = useState({ type: null, value: null, error: null });
  const [tab, setTab] = useState('available');
  const [starting, setStarting] = useState(null);

  useEffect(() => {
    let alive = true;
    api
      .get('/account/evaluation', { params: { type } })
      .then((r) => alive && setData({ type, value: r.data, error: null }))
      .catch((err) => alive && setData({ type, value: null, error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [type]);

  const loading = data.type !== type;
  const list = data.value?.[tab] || [];
  const testUrl = (a) => `/account/evaluation-assessment-test/${encodeURIComponent(a.randomId)}`;

  return (
    <>
      <PageHeader title={title} icon={certification ? 'fa-solid fa-award' : 'fa fa-clipboard'} crumbs={[{ label: 'Evaluation' }, { label: title }]} />

      <div className="card border-0">
        <div className="card-body">
          <ul className="nav nav-tabs" role="tablist">
            {TABS.map(([key, label]) => (
              <li className="nav-item" key={key}>
                <a
                  className={`nav-link${tab === key ? ' active' : ''}`}
                  href={`#${key}`}
                  role="tab"
                  aria-selected={tab === key}
                  onClick={(e) => {
                    e.preventDefault();
                    setTab(key);
                  }}
                >
                  {label}
                  {!loading && data.value?.[key]?.length ? <span className="dm-tab-count">{data.value[key].length}</span> : null}
                </a>
              </li>
            ))}
          </ul>

          <div className="tab-content ui-fade" key={`${type}-${tab}`}>
            {loading && (
              <div className="mt-6">
                <SkeletonText lines={5} />
              </div>
            )}
            {!loading && data.error && <EmptyState title="Could not load assessments" text={data.error} />}
            {!loading && !data.error && !list.length && (
              <div className="mt-6">
                <EmptyState title="No Assessment Found" text={tab === 'available' ? `There are no ${title.toLowerCase()} available for you right now.` : ''} />
              </div>
            )}

            {!loading && tab === 'available' && list.length > 0 && (
              <div className="dm-assess-grid">
                {list.map((a, i) => (
                  <article className="dm-assess dm-rise" style={{ '--i': i }} key={a.id}>
                    <div className="dm-assess-top">
                      <span className={`dm-tile${type === 'certification' ? ' dm-tone-pink' : ''}`}>
                        <i className={type === 'certification' ? 'fa-solid fa-award' : 'fa-solid fa-clipboard-list-check'} />
                      </span>
                      {a.inProgress && <StatusPill value="in progress" dot>In progress</StatusPill>}
                    </div>
                    <h3 className="dm-assess-title">{a.name}</h3>
                    <div className="dm-assess-text ui-admin-html" dangerouslySetInnerHTML={{ __html: a.generalInformation }} />
                    <div className="dm-assess-meta">
                      <span>
                        <i className="fa-regular fa-clock" /> {a.duration} minutes
                      </span>
                      <span>
                        <i className="fa-solid fa-rotate" /> {a.attempts} attempt{a.attempts === 1 ? '' : 's'} left
                      </span>
                    </div>
                    <div className="dm-assess-foot">
                      {a.inProgress ? (
                        <Button onClick={() => navigate(testUrl(a))} icon="fa-solid fa-play">
                          Continue
                        </Button>
                      ) : (
                        <Button onClick={() => setStarting(a)} disabled={a.attempts <= 0} icon="fa-solid fa-play">
                          Start
                        </Button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}

            {!loading && tab !== 'available' && list.length > 0 && (
              <div className="dm-assess-grid">
                {list.map((a, i) => {
                  const [tone, label, tip] = BADGE[tab];
                  return (
                    <article className="dm-assess dm-rise" style={{ '--i': i }} key={a.resultId}>
                      <div className="dm-assess-top">
                        <span className={`dm-tile dm-tone-${tone}`}>
                          <i className={tab === 'passed' ? 'fa-solid fa-trophy' : tab === 'failed' ? 'fa-solid fa-circle-xmark' : 'fa-solid fa-hourglass-half'} />
                        </span>
                        <span title={tip}>
                          <StatusPill tone={tone} dot>
                            {label}
                          </StatusPill>
                        </span>
                      </div>
                      <h3 className="dm-assess-title">{a.name}</h3>
                      <p className="dm-assess-text">{clip(textOf(a.generalInformation))}</p>
                      {tip && <p className="dm-assess-tip">{tip}</p>}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <Modal
        open={Boolean(starting)}
        onClose={() => setStarting(null)}
        title={starting?.name}
        size="xl"
        footer={
          <>
            <Button variant="cancel" onClick={() => setStarting(null)}>
              Cancel
            </Button>
            <Button onClick={() => navigate(testUrl(starting))} icon="fa-solid fa-play">
              Start
            </Button>
          </>
        }
      >
        {starting && (
          <>
            <div className="ui-admin-html" dangerouslySetInnerHTML={{ __html: starting.description || starting.generalInformation }} />
            <div className="alert alert-light border mt-4 mb-0 fs-13">
              <i className="fa-regular fa-clock mr-1" />
              You will have <strong>{starting.duration} minutes</strong>. The timer starts when you press Start and keeps running if you leave
              the page. This uses one of your <strong>{starting.attempts}</strong> remaining attempts.
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
