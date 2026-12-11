import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { Card, EmptyState, Skeleton, StatusPill } from '../../../components/ui/index.js';
import { AREAS, projectUrl } from './reviewUtils.js';
import { SPEECH_AREAS, speechReviewUrl } from '../speech/speechReviewUtils.js';

/**
 * /quality-assurance/collection — the QC user's review queue: projects with folders an admin assigned to them, most work
 * first (legacy QC dashboard → coco-folders / coco-users). Speech projects list the participants an admin or a QC team gave them.
 */
export default function QcHome() {
  const [projects, setProjects] = useState(null);
  const [speech, setSpeech] = useState(null);
  useEffect(() => {
    api.get('/qc/collection').then((r) => setProjects(r.data.projects));
    api.get('/qc/speech').then(
      (r) => setSpeech(r.data.projects),
      () => setSpeech([])
    );
  }, []);
  const toReview = (projects || []).reduce((n, p) => n + p.review, 0);
  const toListen = (speech || []).reduce((n, p) => n + p.review, 0);
  const loading = !projects || !speech;

  return (
    <>
      <PageHeader title="Review queue" icon="fa-regular fa-list-check" crumbs={[{ label: 'Review queue' }]} />
      {loading ? (
        <Skeleton height={200} />
      ) : !projects.length && !speech.length ? (
        <Card>
          <EmptyState icon="fa-regular fa-inbox" title="Nothing assigned to you yet" text="When an admin assigns folders to you, they show up here." />
        </Card>
      ) : (
        <>
          <p className="dm-muted fs-13 mt-n2 mb-3">
            {toReview || toListen
              ? [toReview && `${toReview} file${toReview === 1 ? '' : 's'}`, toListen && `${toListen} recording${toListen === 1 ? '' : 's'}`].filter(Boolean).join(' and ') + ' waiting for your review.'
              : 'You’re all caught up.'}
          </p>
          <div className="dm-folder-grid">
            {projects.map((p) => (
              <Link key={p.id} to={projectUrl(AREAS.qc, p.uniqueId)} className="dm-folder-card dm-qc-card">
                <span className="dm-folder-card-top">
                  <span className="dm-tile">
                    <i className="fa-regular fa-folder-magnifying-glass" aria-hidden="true" />
                  </span>
                  {p.review > 0 ? <StatusPill tone="amber">{p.review} to review</StatusPill> : <StatusPill tone="green">Done</StatusPill>}
                </span>
                <strong>{p.name}</strong>
                <span className="dm-muted fs-13">{p.typeLabel}</span>
                <span className="dm-muted fs-13">
                  {p.folders} folder{p.folders === 1 ? '' : 's'} · {p.foldersToReview} with files to review · {p.complete} complete
                </span>
              </Link>
            ))}
            {speech.map((p) => (
              <Link key={p.id} to={speechReviewUrl(SPEECH_AREAS.qc, p.uniqueId)} className="dm-folder-card dm-qc-card">
                <span className="dm-folder-card-top">
                  <span className="dm-tile">
                    <i className="fa-regular fa-waveform-lines" aria-hidden="true" />
                  </span>
                  {p.review > 0 ? <StatusPill tone="amber">{p.review} to review</StatusPill> : <StatusPill tone="green">Done</StatusPill>}
                </span>
                <strong>{p.name}</strong>
                <span className="dm-muted fs-13">{p.typeLabel}</span>
                <span className="dm-muted fs-13">
                  {p.participants} participant{p.participants === 1 ? '' : 's'} · {p.accepted} accepted · {p.rejected} rejected
                </span>
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  );
}
