import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PageHeader from '../../../components/PageHeader.jsx';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import {
  Button,
  Card,
  CopyInput,
  DataTable,
  Input,
  SkeletonText,
  apiErrorMessages,
  formatDateTime,
  useServerTable,
  useToast,
} from '../../../components/ui/index.js';
import { ICON, money } from './shared.jsx';

/** /account/referral — port of legacy user/referrals/index.blade.php (Accounts Statement + Affiliate Program). */
const fetchStatement = (params) => api.get('/account/referral/statement', { params }).then((r) => r.data);

const SHARE = [
  ['facebook', 'fa-brands fa-facebook-f', 'Share in Facebook', (u) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}&t=Registration%20Link`],
  ['linkedin', 'fa-brands fa-linkedin', 'Share in Linkedin', (u) => `https://www.linkedin.com/shareArticle?mini=true&url=${encodeURIComponent(u)}&title=Registration%20Link`],
  ['reddit', 'fa-brands fa-reddit', 'Share in Reddit', (u) => `https://www.reddit.com/submit?url=${encodeURIComponent(u)}`],
  ['twitter', 'fa-brands fa-twitter', 'Share in Twitter', (u) => `https://twitter.com/share?url=${encodeURIComponent(u)}&text=Registration%20Link`],
];
const popup = (e) => {
  e.preventDefault();
  window.open(e.currentTarget.href, '', 'noopener,menubar=no,toolbar=no,resizable=yes,scrollbars=yes,height=300,width=600');
};

export default function ReferralAccount() {
  const { user } = useAuth();
  const toast = useToast();
  const table = useServerTable(fetchStatement, { sort: 'createdAt', dir: 'desc' });
  const [info, setInfo] = useState(null);
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    api.get('/account/referral').then((r) => setInfo(r.data), () => setInfo({ failed: true }));
  }, []);

  const invite = async (e) => {
    e.preventDefault();
    if (!email.trim()) return setEmailError('The email field is required.');
    setSending(true);
    try {
      const r = await api.post('/account/referral/invites', { email });
      toast.success(r.data.message);
      setEmail('');
    } catch (err) {
      const fe = err.response?.data?.errors?.email?.[0];
      if (fe) setEmailError(fe);
      else toast.error(apiErrorMessages(err)[0]);
    } finally {
      setSending(false);
    }
  };

  const columns = [
    { key: 'createdAt', label: 'Created On', width: '7%', sortable: true, render: (r) => <span>{formatDateTime(r.createdAt, user?.timezone).slice(0, 11)}</span> },
    { key: 'projectName', label: 'Project Name', width: '5%', sortable: true },
    { key: 'userName', label: 'User', width: '7%' },
    { key: 'acceptedData', label: 'Accepted Data', width: '7%', sortable: true },
    { key: 'rejectedData', label: 'Rejected Data', width: '7%', sortable: true },
    { key: 'earning', label: 'Earning', width: '8%', sortable: true, render: (r) => <span>{r.earning} $</span> },
  ];

  const url = info?.referralUrl || '';
  const app = info?.appName || 'Dash';

  return (
    <>
      <PageHeader title="Account" icon={ICON} crumbs={[{ label: 'Account' }]} />

      <div className="row">
        <div className="col-lg-12 col-md-12 col-xm-12">
          <Card title="Accounts Statement" bodyClassName="pt-2">
            <div className="box-content">
              <DataTable {...table.tableProps} columns={columns} empty={{ text: 'No earnings yet' }} />
            </div>
          </Card>
        </div>
      </div>

      <div className="row">
        <div className="col-lg-6 col-md-12 col-xm-12">
          <Card className="overflow-hidden" bodyClassName="pt-7 pb-6">
            <h3 className="card-title fs-20 text-center">Affiliate Program</h3>
            {!info ? (
              <SkeletonText lines={6} />
            ) : (
              <div className="ui-fade">
                <p className="fs-12 text-center pl-6 pr-6 mb-6">{info.headline}</p>
                <div className="row text-center justify-content-md-center">
                  <div className="col-md-4 col-sm-12 referral-box special-shadow">
                    <div className="fs-12 font-weight-bold">
                      <span className="fa fa-money-bill-alt fs-40" />
                      <br />
                      <span>{money(info.balance)}</span>
                      <div>Total Income</div>
                    </div>
                  </div>
                </div>
                <div className="row text-center justify-content-md-center">
                  {[
                    ['/account/referral/all', 'fa-solid fa-user-group', 'My Referrals'],
                    ['/account/referral/payouts', 'fa-solid fa-money-check-dollar-pen', 'My Payouts'],
                    ['/account/referral/gateway', 'fa-solid fa-wallet', 'My Payment Details'],
                  ].map(([to, icon, label]) => (
                    <div className="col-md-4 col-sm-12 referral-box special-shadow" key={to}>
                      <Link className="fs-12 font-weight-bold" to={to}>
                        <div>
                          <i className={`${icon} fs-25`} />
                        </div>
                        {label}
                      </Link>
                    </div>
                  ))}
                </div>
                <div className="row mt-7">
                  <div className="col-md-12 col-sm-12">
                    <div className="input-box">
                      <h6 className="fs-12 font-weight-bold poppins">My Referral URL</h6>
                      <CopyInput value={url} label="Copy Referral Link" onCopied={() => toast.success('Referral link copied')} />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Card>
        </div>

        <div className="col-lg-6 col-md-12 col-xm-12">
          <Card className="overflow-hidden" bodyClassName="pt-7 pb-6">
            <h3 className="card-title fs-20 text-center">How it Works</h3>
            <div className="row text-center justify-content-md-center mt-7">
              {[
                ['fa-solid fa-message-check', 'Send Invitation', `Send your referral link to your friends and tell them how cool is ${app}!`],
                ['fa-solid fa-user-check', 'Crowd Services', 'Let them register to our Dash Platform.'],
                ['fa-solid fa-badge-percent', 'Get Commissions', `Earn commission ${info?.commission ?? 20}% for their task completion!`],
              ].map(([icon, title, text]) => (
                <div className="col-lg-4 col-md-4 col-sm-4" key={title}>
                  <div className="referral-icon-user">
                    <i className={icon} />
                    <h6 className="mt-3 fs-12 font-weight-bold">{title}</h6>
                    <p className="fs-12">{text}</p>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={invite} noValidate>
              <div className="row mt-6">
                <div className="col-md-12">
                  <h6 className="fs-12 font-weight-bold">Invite your friends</h6>
                  <div className="input-box">
                    <h6>Insert your friends email address and send him an invitations to join {app}!</h6>
                    <div className="input-group file-browser">
                      <Input
                        type="email"
                        className="border-right-0 browse-file"
                        style={{ marginRight: 80 }}
                        invalid={Boolean(emailError)}
                        placeholder="Email address"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setEmailError('');
                        }}
                      />
                      <label className="input-group-btn">
                        <Button type="submit" className="special-btn" loading={sending} loadingText="Sending…">
                          Send
                        </Button>
                      </label>
                    </div>
                    {emailError && <p className="text-danger">{emailError}</p>}
                  </div>
                </div>
              </div>
            </form>

            <div className="row mt-6">
              <h6 className="fs-12 font-weight-bold">Share the referral link</h6>
              <h6 className="fs-12">You can also share your referral link by copying and sending it or sharing it on your social media profiles.</h6>
              <div className="col-md-7 col-sm-12">
                <div className="input-box">
                  <div className="form-group">
                    <input type="text" className="form-control" readOnly value={url} aria-label="Referral link" />
                  </div>
                </div>
              </div>
              <div className="col-md-5 col-sm-12 referral-social-icons text-right">
                <div className="actions-total">
                  {SHARE.map(([id, icon, label, href]) => (
                    <a key={id} href={url ? href(url) : '#'} onClick={popup} target="_blank" rel="noreferrer" className="btn actions-total-buttons" id={`actions-${id}`} title={label} aria-label={label}>
                      <i className={icon} />
                    </a>
                  ))}
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
