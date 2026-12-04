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

  const share = (
    <div className="dm-share" aria-label="Share on social media">
      {SHARE.map(([id, icon, label, href]) => (
        <a key={id} href={url ? href(url) : '#'} onClick={popup} target="_blank" rel="noreferrer" className="dm-share-btn" title={label} aria-label={label}>
          <i className={icon} />
        </a>
      ))}
    </div>
  );

  return (
    <>
      <PageHeader title="Account" icon={ICON} crumbs={[{ label: 'Account' }]} />

      {/* affiliate program hero: balance + referral link */}
      <section className="dm-hero dm-hero-ref dm-rise">
        <div className="dm-hero-body">
          <span className="dm-hero-date">Affiliate Program</span>
          <h1>Earn {info?.commission ?? 20}% on every task your friends complete</h1>
          {info ? <p>{info.headline}</p> : <SkeletonText lines={1} />}
          <div className="dm-ref-link">
            <label htmlFor="ref-url">My Referral URL</label>
            <div className="dm-ref-row">
              <CopyInput id="ref-url" value={url} label="Copy Referral Link" onCopied={() => toast.success('Referral link copied')} />
              {share}
            </div>
          </div>
        </div>
        <div className="dm-balance">
          <span className="dm-balance-label">Total Income</span>
          <strong className="dm-balance-value">{info ? `$${money(info.balance)}` : '—'}</strong>
          <Link to="/account/referral/payouts/create" className="btn btn-light btn-sm">
            <i className="fa-solid fa-money-bill-transfer mr-1" /> Request payout
          </Link>
        </div>
      </section>

      <div className="row">
        {[
          ['/account/referral/all', 'fa-solid fa-user-group', 'My Referrals', 'People who joined with your link', 'blue'],
          ['/account/referral/payouts', 'fa-solid fa-money-check-dollar-pen', 'My Payouts', 'Requests and their status', 'pink'],
          ['/account/referral/gateway', 'fa-solid fa-wallet', 'My Payment Details', 'Where we send your money', 'green'],
        ].map(([to, icon, label, text, tone], i) => (
          <div className="col-lg-4 col-md-4" key={to}>
            <Link to={to} className="dm-linkcard dm-rise" style={{ '--i': i + 1 }}>
              <span className={`dm-tile${tone === 'blue' ? '' : ` dm-tone-${tone}`}`}>
                <i className={icon} />
              </span>
              <span className="dm-linkcard-text">
                <strong>{label}</strong>
                <small>{text}</small>
              </span>
              <i className="fa-solid fa-arrow-right dm-linkcard-arrow" aria-hidden="true" />
            </Link>
          </div>
        ))}
      </div>

      <div className="row">
        <div className="col-xl-7 col-lg-12">
          <Card title="How it works">
            <ol className="dm-howto">
              {[
                ['fa-solid fa-message-check', 'Send Invitation', `Send your referral link to your friends and tell them how cool is ${app}!`],
                ['fa-solid fa-user-check', 'Crowd Services', 'Let them register to our Dash Platform.'],
                ['fa-solid fa-badge-percent', 'Get Commissions', `Earn commission ${info?.commission ?? 20}% for their task completion!`],
              ].map(([icon, title, text], i) => (
                <li key={title} className="dm-rise" style={{ '--i': i }}>
                  <span className={`dm-tile${i === 2 ? ' dm-tone-pink' : ''}`}>
                    <i className={icon} />
                  </span>
                  <strong>{title}</strong>
                  <p>{text}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="col-xl-5 col-lg-12">
          <Card title="Invite your friends">
            <form onSubmit={invite} noValidate>
              <p className="dm-card-intro">Insert your friends email address and send him an invitations to join {app}!</p>
              <div className="dm-inline-form">
                <Input
                  type="email"
                  aria-label="Friend's email address"
                  invalid={Boolean(emailError)}
                  placeholder="friend@example.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setEmailError('');
                  }}
                />
                <Button type="submit" className="pinkbtn" icon="fa-solid fa-paper-plane" loading={sending} loadingText="Sending…">
                  Send
                </Button>
              </div>
              {emailError && <p className="text-danger fs-12 mt-1 mb-0">{emailError}</p>}
              <Link to="/account/referral/invite" className="dm-textlink mt-3 d-inline-block">
                See invites you&apos;ve sent <i className="fa-solid fa-arrow-right ml-1" />
              </Link>
            </form>
          </Card>
        </div>
      </div>

      <Card title="Accounts Statement" bodyClassName="pt-2">
        <DataTable {...table.tableProps} columns={columns} empty={{ icon: 'fa-solid fa-sack-dollar', text: 'No earnings yet' }} />
      </Card>
    </>
  );
}
