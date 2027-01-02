// L'avatar scelto nel profilo. Resta su questo dispositivo, come la lingua.
import { currentUser } from './session.js';

// Nome del file in img/avatar e testo per chi non vede l'immagine (js/i18n.js).
export const AVATARS = ['popcorn', 'occhiali-3d', 'cuffie', 'corona', 'sciarpa', 'campanella', 'pesce', 'festa'];
export const avatarSrc = name => `img/avatar/${name}.svg`;

const key = () => `ms_${currentUser()}_avatar`;
// null se non è stato scelto: al suo posto c'è l'icona.
export const getAvatar = () => { const name = localStorage.getItem(key()); return AVATARS.includes(name) ? name : null; };
export const setAvatar = name => localStorage.setItem(key(), name);
