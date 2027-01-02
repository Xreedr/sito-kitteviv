// Firebase: accesso, cronologia e liste. Si carica solo quando serve.
import { currentUser, sessionExpired } from './session.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.0';
const config = {
  apiKey: 'AIzaSyAhqo2VEhtM4WMYtRSWaDj542aaFvv0Xp8',
  authDomain: 'mystreamkitteviv.firebaseapp.com',
  projectId: 'mystreamkitteviv',
  storageBucket: 'mystreamkitteviv.firebasestorage.app',
  messagingSenderId: '1088703261672',
  appId: '1:1088703261672:web:cb2b0ddbda6eb235ba125d',
};

// Firebase vuole un'email: si ricava dal nome utente. Lo stesso dominio è in firestore.rules.
const emailOf = name => `${name}@mystreamkitteviv.firebaseapp.com`;

// Firebase vuole almeno 6 caratteri: le password più corte si allungano sempre allo stesso modo.
// Vale solo per non farle rifiutare, non le rende più sicure.
const fullPassword = password => (password.length < 6 ? `${password}-kitteviv` : password);

let ready = null;
function connect() {
  if (!ready) ready = Promise.all(['app', 'auth', 'firestore-lite'].map(part => import(`${SDK}/firebase-${part}.js`)))
    .then(([{ initializeApp }, authKit, store]) => {
      const app = initializeApp(config);
      return { authKit, store, auth: authKit.getAuth(app), db: store.getFirestore(app) };
    })
    .catch(error => { ready = null; throw error; });
  return ready;
}

const WRONG = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email', 'auth/user-disabled'];

// true se nome e password sono giusti, false se non lo sono. Lancia un errore se la rete non va.
export async function login(name, password, remember) {
  const { authKit, auth } = await connect();
  await authKit.setPersistence(auth, remember ? authKit.browserLocalPersistence : authKit.browserSessionPersistence);
  try {
    await authKit.signInWithEmailAndPassword(auth, emailOf(name), fullPassword(password));
    return true;
  } catch (error) {
    if (WRONG.includes(error.code)) return false;
    throw error;
  }
}

export async function signOut() {
  const { authKit, auth } = await connect();
  await authKit.signOut(auth);
}

// Ognuno può leggere e scrivere solo i propri dati: senza accesso valido si torna al login.
async function connectAsUser() {
  const cloud = await connect();
  await cloud.auth.authStateReady();
  if ((cloud.auth.currentUser || {}).email !== emailOf(currentUser())) {
    sessionExpired();
    throw new Error('Accesso scaduto');
  }
  return cloud;
}

// Restituisce il documento, oppure null se non esiste. Lancia un errore se la rete non va.
export async function load(collection, id) {
  const { store, db } = await connectAsUser();
  const snap = await store.getDoc(store.doc(db, collection, id));
  return snap.exists() ? snap.data() : null;
}

// Legge e riscrive in un colpo solo: se intanto un altro dispositivo ha salvato, si riparte dai suoi dati.
// Se change restituisce null non si scrive niente.
export async function update(collection, id, change) {
  const { store, db } = await connectAsUser();
  const ref = store.doc(db, collection, id);
  await store.runTransaction(db, async transaction => {
    const snap = await transaction.get(ref);
    const data = change(snap.exists() ? snap.data() : null);
    if (data) transaction.set(ref, data);
  });
}

// Aggiunge o cambia solo i campi dati, senza toccare gli altri. make riceve il segnaposto per l'ora del server.
export async function merge(collection, id, make) {
  const { store, db } = await connectAsUser();
  await store.setDoc(store.doc(db, collection, id), make(store.serverTimestamp()), { merge: true });
}

export async function save(collection, id, data) {
  const { store, db } = await connectAsUser();
  await store.setDoc(store.doc(db, collection, id), data);
}
