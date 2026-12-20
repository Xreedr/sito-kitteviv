// Chi sta usando il sito. Il login vero e proprio è in index.js.

export function restoreSession() {
  if (sessionStorage.getItem('ms_auth') === '1') return true;
  const user = localStorage.getItem('ms_remember_user');
  if (localStorage.getItem('ms_remember_auth') !== '1' || !user) return false;
  sessionStorage.setItem('ms_auth', '1');
  sessionStorage.setItem('ms_user', user);
  return true;
}

export function startSession(user, remember) {
  sessionStorage.setItem('ms_user', user);
  sessionStorage.setItem('ms_auth', '1');
  if (remember) {
    localStorage.setItem('ms_remember_user', user);
    localStorage.setItem('ms_remember_auth', '1');
  } else {
    forgetDevice();
  }
}

// Porta al login e, una volta entrati, di nuovo alla pagina richiesta.
export function requireSession() {
  if (!restoreSession()) goToLogin();
}

function goToLogin() {
  sessionStorage.setItem('ms_next', location.pathname.split('/').pop() + location.search + location.hash);
  location.replace('index.html');
}

export function pageAfterLogin() {
  const next = sessionStorage.getItem('ms_next') || '';
  sessionStorage.removeItem('ms_next');
  return /^(home|watch)\.html/.test(next) ? next : 'home.html';
}

// L'accesso a Firebase non vale più: i dati salvati sul dispositivo restano, si rifà solo il login.
export function sessionExpired() {
  endSession();
  goToLogin();
}

export async function logout() {
  endSession();
  const signOut = import('./cloud.js').then(cloud => cloud.signOut()).catch(() => {});
  await Promise.race([signOut, new Promise(done => setTimeout(done, 2500))]);
  location.href = 'index.html';
}

function endSession() {
  sessionStorage.removeItem('ms_auth');
  sessionStorage.removeItem('ms_user');
  forgetDevice();
}

function forgetDevice() {
  localStorage.removeItem('ms_remember_user');
  localStorage.removeItem('ms_remember_auth');
}

export const currentUser = () => sessionStorage.getItem('ms_user') || 'utente';
