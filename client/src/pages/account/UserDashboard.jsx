import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { api } from '../../lib/api.js';
import { formatDateDFY, money, ucfirst } from '../../lib/user.js';
import PageHeader from '../../components/PageHeader.jsx';
import { Avatar, Button, Modal, ProgressBar, Skeleton, StatCard } from '../../components/ui/index.js';

/** Port of legacy resources/views/user/dashboard/index.blade.php (route user.dashboard). */
export default function UserDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [showExpect, setShowExpect] = useState(false);

  useEffect(() => {
    api.get('/account/dashboard').then((r) => setData(r.data)).catch(() => setData({ stats: {}, completionPercentage: 0 }));
  }, []);

  const loading = !data;
  const stats = data?.stats || {};

  // legacy: the profile-completion cards only show once the basic profile (incl. verified phone, unless China) is filled
  const filled = (v) => v !== undefined && v !== null && v !== '';
  const basic = ['phoneNumber', 'language', 'address', 'city', 'postalCode'].every((k) => filled(user[k]));
  const hasAllFieldsFilled =
    user.country === 'China' ? basic : basic && filled(user.phoneNumberVerifiedAt) && filled(user.country);

  const details = [
    ['Full Name', user.name],
    ['Email', user.email],
    ['User Status', ucfirst(user.status)],
    ['User Group', ucfirst(user.group)],
    ['Registered On', formatDateDFY(user.createdAt)],
    ['Last Updated On', formatDateDFY(user.updatedAt)],
    ['Referral ID', user.referralId],
    ['Address', user.address],
    ['Postal Code', user.postalCode],
    ['City', user.city],
    ['Country', user.country],
    ['Phone', user.phoneNumber],
  ];

  return (
    <>
      <PageHeader title="My Dashboard" crumbs={[{ label: 'My Dashboard' }]} />

      {hasAllFieldsFilled && (
        <div className="row topdasbox">
          <div className="col-xl-4 col-lg-4 col-md-12">
            <div className="card ui-reveal ui-hover-lift" style={{ '--i': 0 }}>
              <div className="card-body">
                <h6 className="mb-4" style={{ fontSize: 18, fontWeight: 700 }}>Profile Completion</h6>
                {loading ? (
                  <Skeleton height={15} radius={15} style={{ marginBottom: 16 }} />
                ) : (
                  <ProgressBar value={data.completionPercentage} />
                )}
                <p style={{ fontSize: 18, fontWeight: 700 }}>
                  {loading ? <Skeleton width={120} height={20} /> : `${data.completionPercentage}% Complete`}
                </p>
              </div>
            </div>
          </div>

          <div className="col-xl-4 col-lg-4 col-md-12 ">
            <div className="card ui-reveal ui-hover-lift" style={{ '--i': 1 }}>
              <div className="card-body">
                <h3 className="card-title mb-4 mt-4">Unlock long term Projects</h3>
                <div className="row">
                  <div className="col-md-8">
                    <Button to="/account/complete-profile" icon="fa-solid fa-id-badge fs-11" className="mt-2 mr-1">
                      Continue Profile
                    </Button>
                  </div>
                  <div className="col-md-4 d-md-block my-2 mt-5">
                    <i className="fas fa-arrow-right color-success fs-4 font-weight-bold" />
                    <i className="fas fa-arrow-right color-red fs-4 font-weight-bold" />
                    <i className="fas fa-arrow-right color-light fs-4 font-weight-bold" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="col-xl-4 col-lg-4 col-md-12 ">
            <div className="card ui-reveal ui-hover-lift" style={{ '--i': 2 }}>
              <div className="card-body">
                <p className="card-title mb-4 mt-4">What to expect by completing your profile information?</p>
                <Button className="mb-3" onClick={() => setShowExpect(true)}>
                  What to Expect
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ExpectModal open={showExpect} onClose={() => setShowExpect(false)} />

      <div className="row">
        <div className="col-xl-4 col-lg-4 col-md-12">
          <div className="card dasbox border-0 ui-reveal" id="dashboard-background" style={{ '--i': 3 }}>
            <div className="widget-user-image overflow-hidden ">
              <Avatar user={user} size={120} className="rounded-circle" />
            </div>
            <div className="card-body text-center">
              <div>
                <h4 className="mb-1 mt-1 font-weight-800 fs-16">{user.name}</h4>
                <Button to="/account/dashboard/edit" id="update-profile" icon="fa-solid fa-id-badge fs-11" className="mt-2 mr-1">
                  Update Profile
                </Button>
              </div>
            </div>
          </div>

          <div className="card border-0 ui-reveal" style={{ '--i': 4 }}>
            <div className="card-body pt-0">
              <h4 className="card-title mb-4 mt-4">Personal Details</h4>
              <div className="table-responsive">
                <table className="table mb-0">
                  <tbody>
                    {details.map(([label, value], i) => (
                      <tr key={label}>
                        <td className={`py-2 px-0${i === 0 ? ' border-top-0' : ''}`}>
                          <span className="font-weight-semibold w-50">{label} </span>
                        </td>
                        <td className={`py-2 px-0${i === 0 ? ' border-top-0' : ''}`}>
                          {value || <span className="text-muted">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div className="col-xl-8 col-lg-8 col-md-12">
          <div className="row">
            <StatCard index={3} icon="fa-solid fas fa-tasks" pink loading={loading} value={stats.ongoingProjects} title="On going Project" />
            <StatCard
              index={4}
              icon="fa-solid fas fa-users"
              to="/account/referral/invite"
              loading={loading}
              value={stats.referrals}
              title="Number of Referral"
            />
            <StatCard
              index={5}
              icon="fa-solid fa-chart-line"
              to="/account/referral"
              loading={loading}
              value={stats.earningThisMonth}
              format={(n) => money(n, data?.currency)}
              title={<>Earning <small>(Current Month)</small></>}
            />
            <StatCard
              index={6}
              icon="fa-solid fa-hourglass-clock"
              pink
              loading={loading}
              value={stats.tasksCompletedThisMonth}
              title={<>Total Task Completed <small>(Current Month)</small></>}
            />
          </div>
        </div>
      </div>
    </>
  );
}

const STEPS = [
  { icon: 'fas fa-user ', pink: true, title: 'Finish & Submit Profile', text: 'A Few Profile Questions' },
  { icon: 'fas fa-check-circle ', title: 'Complete Registration', text: 'Just 2 more questions.' },
  { icon: 'fas fa-clock ', pink: true, title: 'Wait for Screening', text: 'GTS Dash data is processing' },
  { icon: 'fas fa-file-signature ', title: 'E-sign Docs', text: 'Dash Consent Docs' },
];

function ExpectModal({ open, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title="Unlock Long-term Project Process" size="xl">
      <p className=" mb-4 mt-4">
        By finishing the process below, you will be able to apply to longer term projects with higher pay that fit your
        qualification and experience
      </p>
      <div className="row">
        {STEPS.map((s, i) => (
          <div className="col-md-3" key={s.title}>
            <div className="borderbox ui-reveal" style={{ '--i': i }}>
              <div className={`icons${s.pink ? ' pinkbg' : ''}`}>
                <i className={s.icon} />
              </div>
              <h4 className="text-center mt-3">{s.title}</h4>
              <p className="text-center">{s.text}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="text-center mt-2">
        <Link to="/account/complete-profile" className="btn btn-primary" onClick={onClose}>
          Start now
        </Link>
      </div>
    </Modal>
  );
}
