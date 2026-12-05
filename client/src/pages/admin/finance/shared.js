/** Money as legacy shows it ("$" + 2 decimals). */
export const usd = (n, currency) => `${currency?.symbol || '$'}${(Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const PAYOUT_LABELS = { processing: 'Processing', completed: 'Completed', declined: 'Declined', cancelled: 'Cancelled' };
export const GATEWAY_LABELS = { Payoneer: 'Payoneer', PayPal: 'PayPal', BankTransfer: 'Bank Transfer' };
export const FINANCE_CRUMB = { label: 'Finance' };
