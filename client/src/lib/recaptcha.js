// Google reCAPTCHA v3 (legacy register page). Loaded only when the server enables it.
let loading = null;

function load(siteKey) {
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
      s.onload = () => window.grecaptcha.ready(resolve);
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  return loading;
}

export async function getRecaptchaToken(siteKey, action) {
  await load(siteKey);
  return window.grecaptcha.execute(siteKey, { action });
}
