// Login: nome utente e password li controlla Firebase Authentication.
import { restoreSession, startSession, pageAfterLogin } from './session.js';
import { t, getLang } from './i18n.js';
import { login } from './cloud.js';
import { brandMark, busy, ready } from './ui.js';
import './remote.js';
import './keyboard.js';

if (restoreSession()) location.replace(pageAfterLogin());

const el = id => document.getElementById(id);
const user = el('user'), password = el('password'), error = el('error'), enter = el('enter'), reveal = el('reveal');

const texts = {
  title: 'login_title', intro: 'login_intro', 'user-label': 'username', 'password-label': 'password',
  'remember-label': 'remember', enter: 'enter', 'user-help': 'username_help', private: 'private_site', reveal: 'show_password',
};
for (const [id, name] of Object.entries(texts)) el(id).textContent = t(name);
document.documentElement.lang = getLang().slice(0, 2);
document.title = `${t('login_title')} – Kitteviv`;
el('sign').append(brandMark());

reveal.addEventListener('click', () => {
  const hidden = password.type === 'password';
  password.type = hidden ? 'text' : 'password';
  reveal.textContent = t(hidden ? 'hide_password' : 'show_password');
});

el('login').addEventListener('submit', async e => {
  e.preventDefault();
  const name = user.value.trim().toLowerCase();
  error.textContent = '';
  user.removeAttribute('aria-invalid'); password.removeAttribute('aria-invalid');
  if (!name || !password.value) {
    error.textContent = t('login_empty');
    if (!name) user.setAttribute('aria-invalid', 'true');
    if (!password.value) password.setAttribute('aria-invalid', 'true');
    (name ? password : user).focus();
    return;
  }
  busy(enter, t('entering'));
  try {
    if (await login(name, password.value, el('remember').checked)) {
      startSession(name, el('remember').checked);
      location.href = pageAfterLogin();
      return;
    }
    error.textContent = t('login_wrong');
    user.setAttribute('aria-invalid', 'true'); password.setAttribute('aria-invalid', 'true');
    password.select();
  } catch (problem) {
    console.error('Login:', problem);
    error.textContent = t(problem.code === 'auth/too-many-requests' ? 'login_too_many' : 'login_offline');
  }
  ready(enter, t('enter'));
});
