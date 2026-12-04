import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { api } from '../../lib/api.js';
import { diffForHumans, formatDateDFY, money, ucfirst } from '../../lib/user.js';
import { Avatar, Button, Skeleton, StatCard, useToast } from '../../components/ui/index.js';

/**
 * /account/dashboard — 2026 redesign of legacy user/dashboard/index.blade.php (route user.dashboard).
 * Same data as legacy (profile completion, the 4 counters, profile details, the "what to expect" steps),
 * arranged around what to do next: welcome banner + completion ring, the onboarding steps inline
 * (legacy hid them in a modal), KPI cards, recent notifications, a compact profile card with a copyable referral ID.
 */
const STEPS = [
  { title: 'Finish profile', text: 'Finish and submit your profile: a few profile questions about your skills, languages and devices.' },
  { title: 'Complete registration', text: 'Complete your registration: just 2 more questions.' },
  { title: 'Screening', text: 'Wait for screening while GTS Dash processes your data.' },
  { title: 'E-sign documents', text: 'E-sign the Dash consent documents. After that you can apply to longer-term projects with higher pay.' },
];

const RING = 2 * Math.PI * 42; // circumference of the r=42 progress ring

function greeting(tz) {
  let hour = new Date().getHours();
  try {
    hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: tz || undefined }).format(new Date()));
  } catch {
    /* unknown timezone → browser time */
  }
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}
function today(tz) {
  const opts = { weekday: 'long', day: 'numeric', month: 'long' };
  try {
    return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: tz || undefined }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-GB', opts).format(new Date());
  }
}

export default function UserDashboard() {
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [recent, setRecent] = useState(null);
  const [step, setStep] = useState(0);
  const [ring, setRing] = useState(0); // animated value; starts at 0 so the ring fills on load

  useEffect(() => {
    api.get('/account/dashboard').then((r) => setData(r.data)).catch(() => setData({ stats: {}, completionPercentage: 0 }));
    api
      .get('/account/notifications', { params: { perPage: 25, sort: 'createdAt', dir: 'desc' } })
      .then((r) => setRecent((r.data.rows || []).slice(0, 5)))
      .catch(() => setRecent([]));
  }, []);

  const loading = !data;
  const stats = data?.stats || {};
  const pct = Math.round(Math.max(0, Math.min(100, Number(data?.completionPercentage) || 0)));
  useEffect(() => {
    const id = requestAnimationFrame(() => setRing(pct));
    return () => cancelAnimationFrame(id);
  }, [pct]);

  // legacy: the profile-completion part only shows once the basic profile (incl. verified phone, unless China) is filled
  const filled = (v) => v !== undefined && v !== null && v !== '';
  const basic = ['phoneNumber', 'language', 'address', 'city', 'postalCode'].every((k) => filled(user[k]));
  const hasAllFieldsFilled = user.country === 'China' ? basic : basic && filled(user.phoneNumberVerifiedAt) && filled(user.country);
  const profileDone = hasAllFieldsFilled && pct >= 100;

  const copyReferral = async () => {
    try {
      await navigator.clipboard.writeText(user.referralId);
      toast.success('Referral ID copied');
    } catch {
      toast.error('Could not copy. Select the ID and copy it manually.');
    }
  };

  const firstName = (user.name || '').split(' ')[0];
  const location = [user.city, user.country].filter(Boolean).join(', ');

  return (
    <>
      {/* welcome banner */}
      <section className="dm-hero dm-rise">
        <div className="dm-hero-body">
          <div className="dm-hero-date">{today(user.timezone)}</div>
          <h1>
            {greeting(user.timezone)}, {firstName}
          </h1>
          {!hasAllFieldsFilled ? (
            <p>Complete your basic profile details to get started with projects on GTS Dash.</p>
          ) : profileDone ? (
            <p>Your profile is complete. Browse open projects and keep an eye on your assessments.</p>
          ) : (
            <p>
              Your profile is {loading ? '…' : `${pct}%`} complete. Finish it to unlock long-term projects with higher pay that fit your
              qualification and experience.
            </p>
          )}
          <div className="dm-hero-actions">
            {!hasAllFieldsFilled ? (
              <Button variant="light" to="/account/dashboard/edit" icon="fa-solid fa-id-badge">
                Complete profile
              </Button>
            ) : profileDone ? (
              <Button variant="light" to="/account/projects" icon="fa-solid fa-boxes-packing">
                Browse projects
              </Button>
            ) : (
              <>
                <Button variant="light" to="/account/complete-profile" icon="fa-solid fa-id-badge">
                  Continue profile
                </Button>
                <Button variant="ghost" onClick={() => document.getElementById('dm-steps')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
                  What to expect
                </Button>
              </>
            )}
          </div>
        </div>
        {hasAllFieldsFilled && (
          <div className="dm-ring">
            <svg width="100%" height="100%" viewBox="0 0 100 100" role="img" aria-label={`Profile ${pct}% complete`}>
              <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="9" />
              <circle
                cx="50"
                cy="50"
                r="42"
                fill="none"
                stroke="#fff"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={RING}
                strokeDashoffset={RING * (1 - ring / 100)}
                transform="rotate(-90 50 50)"
              />
            </svg>
            <div className="dm-ring-label">
              <div>
                <strong>{loading ? '…' : `${pct}%`}</strong>
                <span>profile</span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* onboarding steps (legacy "What to Expect" modal) */}
      {hasAllFieldsFilled && !profileDone && (
        <section className="card dm-rise" id="dm-steps" style={{ '--i': 1 }}>
          <div className="card-body">
            <div className="d-flex justify-content-between align-items-baseline flex-wrap" style={{ gap: 8 }}>
              <h2 className="card-title">Path to long-term projects</h2>
              <span style={{ fontSize: 12, color: 'var(--dm-muted)' }}>Step 1 of 4</span>
            </div>
            <div className="dm-steps-track" aria-hidden="true">
              <div style={{ width: `${(ring / 100) * 25}%` }} />
            </div>
            <div className="dm-steps">
              {STEPS.map((s, i) => (
                <button
                  key={s.title}
                  type="button"
                  className={`dm-step${i === 0 ? ' dm-current' : ''}`}
                  aria-pressed={step === i}
                  onClick={() => setStep(i)}
                >
                  <span className="dm-step-num">{i + 1}</span>
                  <span>
                    <span className="dm-step-title">{s.title}</span>
                    <span className="dm-step-state">{i === 0 ? `In progress · ${pct}%` : 'Up next'}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="dm-step-detail" key={step}>
              {STEPS[step].text}
            </div>
          </div>
        </section>
      )}

      {/* KPIs */}
      <div className="row">
        <StatCard col="col-xl-3 col-md-6" index={2} icon="fa-solid fa-boxes-packing" pink loading={loading} value={stats.ongoingProjects} title="Ongoing projects" />
        <StatCard col="col-xl-3 col-md-6" index={3} icon="fa-solid fa-users" to="/account/referral/invite" loading={loading} value={stats.referrals} title="Referrals" />
        <StatCard
          col="col-xl-3 col-md-6"
          index={4}
          icon="fa-solid fa-wallet"
          tone="green"
          to="/account/referral"
          loading={loading}
          value={stats.earningThisMonth}
          format={(n) => money(n, data?.currency)}
          title="Earnings this month"
        />
        <StatCard col="col-xl-3 col-md-6" index={5} icon="fa-solid fa-list-check" loading={loading} value={stats.tasksCompletedThisMonth} title="Tasks completed this month" />
      </div>

      <div className="row">
        {/* recent activity */}
        <div className="col-xl-7 col-lg-7">
          <section className="card dm-rise" style={{ '--i': 6 }}>
            <div className="card-header">
              <h2 className="card-title" style={{ flex: 1 }}>
                Recent activity
              </h2>
              <Link to="/account/notification" style={{ fontSize: 13, fontWeight: 600 }}>
                View all
              </Link>
            </div>
            <div className="card-body pt-0 pb-2">
              <ul className="dm-activity">
                {recent === null &&
                  [0, 1, 2, 3].map((i) => (
                    <li key={i} className="d-flex align-items-center" style={{ gap: 14, padding: '12px 22px' }}>
                      <Skeleton width={36} height={36} radius={10} />
                      <div style={{ flex: 1 }}>
                        <Skeleton height={11} width="45%" />
                        <Skeleton height={9} width="70%" style={{ marginTop: 6 }} />
                      </div>
                    </li>
                  ))}
                {recent?.map((n) => (
                  <li key={n.id}>
                    <Link to={`/account/notification/${n.id}`}>
                      <span className={`dm-tile${n.readAt ? '' : ' dm-tone-pink'}`} style={{ width: 36, height: 36, fontSize: 15 }}>
                        <i className="fa-regular fa-bell" aria-hidden="true" />
                      </span>
                      <span style={{ minWidth: 0, flex: 1 }}>
                        <span className={`dm-activity-title${n.readAt ? '' : ' unread'}`}>
                          {n.subject || `New ${n.type} notification`}
                          {!n.readAt && <span className="dm-dot" aria-label="Unread" />}
                        </span>
                        <span className="dm-activity-sub d-block">
                          {n.type} notification{n.sender ? ` from ${ucfirst(n.sender)}` : ''}
                        </span>
                      </span>
                      <span className="dm-activity-time">{diffForHumans(n.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {recent?.length === 0 && (
                <div className="dm-empty" style={{ padding: '28px 16px' }}>
                  <span className="dm-empty-icon">
                    <i className="fa-regular fa-bell" aria-hidden="true" />
                  </span>
                  <strong>No activity yet</strong>
                  Notifications about your assessments, projects and payouts will show here.
                </div>
              )}
            </div>
          </section>
        </div>

        {/* profile */}
        <div className="col-xl-5 col-lg-5">
          <section className="card dm-rise" style={{ '--i': 7 }}>
            <div className="card-body">
              <div className="d-flex align-items-center" style={{ gap: 14 }}>
                <Avatar user={user} size={56} style={{ boxShadow: '0 0 0 3px #fff, 0 0 0 5px var(--dm-pink)' }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{user.name}</div>
                  <div className="d-flex flex-wrap" style={{ gap: 6, marginTop: 4 }}>
                    {user.status && <span className={`dm-pill${user.status === 'active' ? ' dm-tone-green' : ' dm-tone-amber'}`}>{ucfirst(user.status)}</span>}
                    {user.group && <span className="dm-pill">{ucfirst(user.group)}</span>}
                  </div>
                </div>
                <Link to="/account/dashboard/edit" id="update-profile" style={{ fontSize: 13, fontWeight: 600 }}>
                  Edit
                </Link>
              </div>

              <dl className="dm-facts">
                <dt>Email</dt>
                <dd>{user.email}</dd>
                <dt>Phone</dt>
                <dd>{user.phoneNumber || '—'}</dd>
                <dt>Location</dt>
                <dd>{location || '—'}</dd>
                <dt>Member since</dt>
                <dd>{formatDateDFY(user.createdAt) || '—'}</dd>
              </dl>

              {user.referralId && (
                <div className="dm-refbox">
                  <span className="dm-refbox-label">Your referral ID</span>
                  <div className="d-flex align-items-center" style={{ gap: 8 }}>
                    <code>{user.referralId}</code>
                    <Button className="pinkbtn" size="sm" icon="fa-regular fa-copy" onClick={copyReferral}>
                      Copy
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
