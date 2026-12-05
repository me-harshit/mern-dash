import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  SegmentedControl,
  SkeletonText,
  StatusPill,
  apiErrorMessages,
  formatDateTime,
  useToast,
} from '../../../components/ui/index.js';
import { STATUS_LABELS, groupLabel } from './shared.js';
import DocumentModal, { DocButtons } from './DocumentModal.jsx';

/**
 * /admin/accounts/:id/show — legacy admin/users/show.blade.php: profile card, profile questionnaire answers,
 * project applications (with signed contract / consent form), referrals, invoices, assigned assessments,
 * recent logins and (recruiters) assigned projects. Legacy TTS usage / subscription cards are dropped.
 */
export default function UserShow() {
  const { id } = useParams();
  const { user: me, impersonate } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [res, setRes] = useState({ id: null, data: null, error: null }); // id = the user it was loaded for
  const data = res.id === id ? res.data : null;
  const error = res.id === id ? res.error : null;
  const setData = (fn) => setRes((s) => ({ ...s, data: fn(s.data) }));
  const [tab, setTab] = useState('profile');
  const [doc, setDoc] = useState(null); // { id, kind }
  const [confirm, setConfirm] = useState(null); // 'impersonate' | 'status'
  const [busy, setBusy] = useState(false);
  const tz = me?.timezone;

  useEffect(() => {
    let alive = true;
    api
      .get(`/admin/users/${id}`)
      .then((r) => alive && setRes({ id, data: r.data, error: null }))
      .catch((err) => alive && setRes({ id, data: null, error: apiErrorMessages(err)[0] }));
    return () => {
      alive = false;
    };
  }, [id]);

  const crumbs = [{ label: 'User Management' }, { label: 'User List', to: '/admin/accounts/list' }, { label: data?.user.name || 'User' }];

  if (error) {
    return (
      <>
        <PageHeader title="User Profile" crumbs={crumbs} />
        <Card>
          <EmptyState icon="fa-regular fa-user" text={error} />
        </Card>
      </>
    );
  }

  if (!data) {
    return (
      <>
        <PageHeader title="User Profile" crumbs={crumbs} />
        <div className="row">
          <div className="col-lg-4">
            <Card>
              <SkeletonText lines={8} />
            </Card>
          </div>
          <div className="col-lg-8">
            <Card>
              <SkeletonText lines={10} />
            </Card>
          </div>
        </div>
      </>
    );
  }

  const u = data.user;
  const isAdmin = u.roles?.includes('admin');
  const blocked = u.status === 'suspended' || u.status === 'deactivated';

  const onConfirm = async () => {
    setBusy(true);
    try {
      if (confirm === 'impersonate') {
        await impersonate(u.id, `/admin/accounts/${u.id}/show`);
        navigate('/account/dashboard', { replace: true });
        return;
      }
      const res = await api.post(`/admin/users/${u.id}/status`, { status: u.status === 'active' ? 'deactivated' : 'active' });
      setData((d) => ({ ...d, user: { ...d.user, status: res.data.status } }));
      toast.success(res.data.message);
      setConfirm(null);
    } catch (err) {
      toast.error(apiErrorMessages(err)[0]);
    } finally {
      setBusy(false);
    }
  };

  const tabs = [
    { value: 'profile', label: 'Profile' },
    { value: 'projects', label: `Projects (${data.applications.length})` },
    { value: 'referrals', label: `Referrals (${data.referrals.length})` },
    { value: 'invoices', label: `Invoices (${data.invoices.length})` },
    { value: 'activity', label: 'Activity' },
    ...(data.recruiterProjects.length ? [{ value: 'recruiter', label: `Assigned (${data.recruiterProjects.length})` }] : []),
  ];

  const info = [
    ['Group', groupLabel(u.group)],
    ['Country', u.country],
    ['Phone', u.phoneNumber ? `${u.phoneNumber}${u.phoneNumberVerifiedAt ? ' ✓' : ''}` : null],
    ['Email verified', u.emailVerifiedAt ? formatDateTime(u.emailVerifiedAt, tz) : 'No'],
    ['Registered', formatDateTime(u.createdAt, tz)],
    ['Last seen', u.lastSeen ? formatDateTime(u.lastSeen, tz) : 'Never'],
    ['Company', u.company],
    ['Website', u.website],
    ['Address', [u.address, u.city, u.postalCode].filter(Boolean).join(', ')],
    ['Timezone', u.timezone],
    ['Referral ID', u.referralId],
    ['Balance', `$${Number(u.balance || 0).toFixed(2)}`],
    ['Legacy ID', u.legacyId],
  ];

  return (
    <>
      <PageHeader
        title="User Profile"
        icon="fa-solid fa-user"
        crumbs={crumbs}
        actions={
          <>
            {!isAdmin && !blocked && (
              <Button variant="light" icon="fa-solid fa-user-secret" onClick={() => setConfirm('impersonate')}>
                Login as user
              </Button>
            )}{' '}
            <Button to={`/admin/accounts/${u.id}/edit`} icon="fa-solid fa-pen">
              Edit user
            </Button>
          </>
        }
      />

      <div className="row">
        <div className="col-xl-4 col-lg-5">
          <Card className="dm-person">
            <div className="dm-person-head">
              <Avatar user={u} size={76} />
              <h2 className="dm-person-name">{u.name || '—'}</h2>
              <span className="dm-person-email">{u.email}</span>
              <div className="dm-person-pills">
                <StatusPill value={u.status}>{STATUS_LABELS[u.status] || u.status || '—'}</StatusPill>
                <StatusPill tone="blue">{groupLabel(u.group)}</StatusPill>
              </div>
            </div>
            <dl className="dm-person-info">
              {info
                .filter(([, v]) => v !== null && v !== undefined && v !== '')
                .map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
            </dl>
            {u.knownLanguages.length > 0 && (
              <div className="dm-person-langs">
                <span className="dm-person-label">Known languages</span>
                <div>
                  {u.knownLanguages.map((l) => (
                    <span className="dm-chip" key={l.id}>
                      {l.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {data.assessments.length > 0 && (
              <div className="dm-person-langs">
                <span className="dm-person-label">Assigned assessments</span>
                <div>
                  {data.assessments.map((a) => (
                    <span className="dm-chip" key={a.id}>
                      {a.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {!isAdmin && !u.isSelf && (
              <button type="button" className={`dm-person-toggle${u.status === 'active' ? ' danger' : ''}`} onClick={() => setConfirm('status')}>
                <i className={`fa-solid ${u.status === 'active' ? 'fa-user-slash' : 'fa-user-check'}`} aria-hidden="true" />
                {u.status === 'active' ? 'Disable this user' : 'Enable this user'}
              </button>
            )}
          </Card>
        </div>

        <div className="col-xl-8 col-lg-7">
          <div className="mb-3 dm-tabs-scroll">
            <SegmentedControl value={tab} onChange={setTab} options={tabs} label="User details" />
          </div>
          {tab === 'profile' && <ProfileAnswers groups={data.profile} complete={u.profileComplete} />}
          {tab === 'projects' && <Applications rows={data.applications} tz={tz} onOpen={setDoc} />}
          {tab === 'referrals' && (
            <SimpleTable
              empty="No referrals yet"
              icon="fa-regular fa-handshake"
              head={['Referred user', 'Project', 'Commission', 'Date']}
              rows={data.referrals.map((r) => [
                <span key="n">
                  <strong className="d-block">{r.name}</strong>
                  <small className="text-muted">{r.email}</small>
                </span>,
                r.project || '—',
                `$${Number(r.commission || 0).toFixed(2)}`,
                formatDateTime(r.createdAt, tz),
              ])}
            />
          )}
          {tab === 'invoices' && (
            <SimpleTable
              empty="No invoices yet"
              icon="fa-regular fa-file-invoice"
              head={['Project', 'Accepted', 'Rejected', 'Earning', 'Date']}
              rows={data.invoices.map((i) => [i.projectName || '—', i.acceptedData ?? '—', i.rejectedData ?? '—', `$${Number(i.earning || 0).toFixed(2)}`, formatDateTime(i.createdAt, tz)])}
            />
          )}
          {tab === 'activity' && (
            <Card
              title={`Recent activity (${data.activity.total} total)`}
              actions={
                <Link to={`/admin/accounts/activity/${encodeURIComponent(u.email)}`} className="fs-13">
                  Full history <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                </Link>
              }
            >
              <SimpleTable
                bare
                empty="No activity recorded"
                icon="fa-regular fa-clock"
                head={['When', 'Action', 'IP address', 'Device']}
                rows={data.activity.latest.map((a) => [formatDateTime(a.createdAt, tz), a.action === 'impersonate' ? 'Login as user' : 'Login', a.ipAddress || '—', <small key="ua" className="dm-ua">{a.userAgent || '—'}</small>])}
              />
            </Card>
          )}
          {tab === 'recruiter' && (
            <SimpleTable
              empty="No projects assigned"
              icon="fa-regular fa-briefcase"
              head={['Project', 'Applicants', 'Created']}
              rows={data.recruiterProjects.map((p) => [p.name, p.applicants, formatDateTime(p.createdAt, tz)])}
            />
          )}
        </div>
      </div>

      <DocumentModal doc={doc} onClose={() => setDoc(null)} />

      <ConfirmDialog
        open={Boolean(confirm)}
        {...(confirm === 'impersonate'
          ? {
              title: 'Login as user',
              message: `You’ll see Dash as ${u.name || u.email}. Anything you change is saved to their account. Use “Return to admin” in the banner to come back.`,
              confirmText: 'Continue',
            }
          : u.status === 'active'
            ? { title: 'Disable user', message: `${u.name || u.email} will be signed out and can’t log in until enabled again.`, confirmText: 'Disable', danger: true }
            : { title: 'Enable user', message: `${u.name || u.email} will be able to log in again.`, confirmText: 'Enable' })}
        loading={busy}
        onConfirm={onConfirm}
        onCancel={() => !busy && setConfirm(null)}
      />
    </>
  );
}

function ProfileAnswers({ groups, complete }) {
  if (!groups.length) {
    return (
      <Card>
        <EmptyState icon="fa-regular fa-clipboard" text="The user hasn’t filled in the profile questionnaire yet" />
      </Card>
    );
  }
  return groups.map((g) => (
    <Card key={g.key} title={g.title} actions={complete === false ? <StatusPill tone="amber">Incomplete</StatusPill> : null}>
      <dl className="dm-answers">
        {g.rows.map((r) => (
          <div key={r.name}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  ));
}

function Applications({ rows, tz, onOpen }) {
  return (
    <SimpleTable
      empty="No project applications"
      icon="fa-regular fa-folder-open"
      head={['Project', 'Status', 'Applied', 'Responded', 'Documents']}
      rows={rows.map((a) => [
        a.project ? (
          <span key="p">
            <strong className="d-block">{a.project.name}</strong>
            <small className="text-muted">{a.project.type}</small>
          </span>
        ) : (
          <span key="p" className="text-muted">
            Deleted project
          </span>
        ),
        <StatusPill key="s" value={a.status} />,
        formatDateTime(a.createdAt, tz),
        a.respondedAt ? formatDateTime(a.respondedAt, tz) : '—',
        <DocButtons key="d" row={a} onOpen={onOpen} />,
      ])}
    />
  );
}

/** Small client-side table for the profile tabs (≤ 200 rows each); turns into cards on phones like DataTable. */
function SimpleTable({ head, rows, empty, icon, bare }) {
  const body = rows.length ? (
    <div className="dm-table-scroll">
      <table className="dm-table dm-table-cards">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} data-label={head[j]}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <EmptyState icon={icon} text={empty} />
  );
  return bare ? body : <Card>{body}</Card>;
}
