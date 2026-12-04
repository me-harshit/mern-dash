// legacy CheckReferral middleware: any URL with ?ref=CODE stores the code in a "forever" cookie,
// and registration links the new account to that referrer. Kept in localStorage here.
const KEY = 'dash_referral';

export function captureReferral(search = window.location.search) {
  const ref = new URLSearchParams(search).get('ref');
  if (ref) localStorage.setItem(KEY, ref.trim());
}

export function getReferralCode() {
  return localStorage.getItem(KEY) || '';
}
