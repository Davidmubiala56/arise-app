// Public Cloudflare Turnstile site key. Keep the secret key in Supabase only.
const ARISE_TURNSTILE_SITE_KEY = '0x4AAAAAAG7pTfSKk7NVCZG4';
let ariseCaptchaToken = '', ariseCaptchaWidget = null, ariseCaptchaMode = '', ariseCaptchaLoading = false;

function prepareAuthCaptcha(mode) {
  if (!ARISE_TURNSTILE_SITE_KEY) return;
  ariseCaptchaToken = '';
  const box = document.getElementById('authCaptcha');
  const status = document.getElementById('authCaptchaStatus');
  const buttons = {signup:'signupBtn',login:'loginBtn','reset-request':'sendResetBtn'};
  const target = document.getElementById(buttons[mode]);
  ariseCaptchaMode = target ? mode : '';
  if (ariseCaptchaWidget !== null && window.turnstile) {
    window.turnstile.remove(ariseCaptchaWidget);
    ariseCaptchaWidget = null;
  }
  box.classList.toggle('hidden', !target);
  if (!target) return;
  target.parentNode.insertBefore(box, target);
  status.textContent = 'Loading verification…';
  if (window.turnstile) { renderAuthCaptcha(); return; }
  if (ariseCaptchaLoading) return;
  ariseCaptchaLoading = true;
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onload = () => { ariseCaptchaLoading = false; renderAuthCaptcha(); };
  script.onerror = () => { ariseCaptchaLoading = false; status.textContent = 'Verification could not load. Refresh the page to try again.'; };
  document.head.appendChild(script);
}

function renderAuthCaptcha() {
  if (!ariseCaptchaMode || !window.turnstile || ariseCaptchaWidget !== null) return;
  const status = document.getElementById('authCaptchaStatus');
  ariseCaptchaWidget = window.turnstile.render('#authCaptchaWidget', {
    sitekey: ARISE_TURNSTILE_SITE_KEY,
    callback: token => { ariseCaptchaToken = token; status.textContent = ''; },
    'expired-callback': () => { ariseCaptchaToken = ''; status.textContent = 'Verification expired. Please try again.'; },
    'error-callback': () => { ariseCaptchaToken = ''; status.textContent = 'Verification failed. Please try again.'; }
  });
}

function authCaptchaReady() { return !ARISE_TURNSTILE_SITE_KEY || !!ariseCaptchaToken; }
function authCaptchaOptions() { return ARISE_TURNSTILE_SITE_KEY ? {captchaToken:ariseCaptchaToken} : {}; }
function resetAuthCaptcha() {
  ariseCaptchaToken = '';
  if (ariseCaptchaWidget !== null && window.turnstile) window.turnstile.reset(ariseCaptchaWidget);
}

prepareAuthCaptcha('signup');
