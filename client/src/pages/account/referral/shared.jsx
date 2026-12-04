import { Link } from 'react-router-dom';
import { formatDateTime } from '../../../components/ui/index.js';

/** Referral pages share these (legacy number_format(x, 2) + "$" display). */
export const money = (n) => (Number(n) || 0).toFixed(2);
export const usd = (n, symbol = '$') => `${symbol} ${money(n)}`;
export const CRUMB = { label: 'Affiliate Program', to: '/account/referral' };
export const ICON = 'fa-solid fa-badge-dollar';

/** Team / detail commission table columns (legacy "Earned Commissions"). */
export const detailUrl = (r) => `/account/referral/invoices/${encodeURIComponent(r.project)}/${encodeURIComponent(r.referredEmail)}`;

export function commissionColumns(tz, { currency = true, link = true } = {}) {
  return [
    { key: 'name', label: 'Name', width: '10%' },
    {
      key: 'referredEmail',
      label: 'Email',
      width: '12%',
      sortable: link,
      render: (r) => (link ? <Link to={detailUrl(r)}>{r.referredEmail}</Link> : <span>{r.referredEmail}</span>),
    },
    { key: 'phoneNumber', label: 'Mobile Number', width: '10%' },
    { key: 'project', label: 'Project', width: '10%', sortable: link },
    { key: 'createdAt', label: 'Date', width: '10%', sortable: true, render: (r) => <span>{formatDateTime(r.createdAt, tz)}</span> },
    { key: 'commission', label: 'Amount', width: '7%', sortable: true },
    ...(currency ? [{ key: 'currency', label: 'Currency', width: '7%' }] : []),
  ];
}
