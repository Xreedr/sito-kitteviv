import { currentUser } from './session.js';

export const LANGS = { 'it-IT': 'Italiano', 'en-US': 'English', 'fr-FR': 'Français', 'es-ES': 'Español', 'de-DE': 'Deutsch' };
const ORDER = Object.keys(LANGS);

const langKey = () => `ms_${currentUser()}_lang`;
export const browserLang = () => ORDER.find(l => l.slice(0, 2) === (navigator.language || '').slice(0, 2)) || 'it-IT';
export const getLang = () => localStorage.getItem(langKey()) || browserLang();
export const setLang = lang => localStorage.setItem(langKey(), lang);

// Ogni voce: [italiano, inglese, francese, spagnolo, tedesco]
const TEXT = {
  // Pagina non trovata (404.html)
  not_found: ['Questa pagina non c’è', 'This page isn’t here', 'Cette page n’existe pas', 'Esta página no existe', 'Diese Seite gibt es nicht'],
  not_found_text: ['L’indirizzo è sbagliato o la pagina è stata spostata.', 'The address is wrong or the page has moved.', 'L’adresse est incorrecte ou la page a été déplacée.', 'La dirección no es correcta o la página se ha movido.', 'Die Adresse stimmt nicht oder die Seite wurde verschoben.'],
  go_home: ['Vai al catalogo', 'Go to the catalog', 'Aller au catalogue', 'Ir al catálogo', 'Zum Katalog'],

  // Login
  login_title: ['Accedi', 'Sign in', 'Connexion', 'Iniciar sesión', 'Anmelden'],
  login_intro: ['Entra e riparti da dove eri rimasto.', 'Sign in and pick up where you left off.', 'Connectez-vous et reprenez là où vous étiez.', 'Entra y sigue donde lo dejaste.', 'Anmelden und dort weiterschauen, wo du warst.'],
  username: ['Nome utente', 'Username', 'Identifiant', 'Usuario', 'Benutzername'],
  username_help: ['Scrivi solo il nome, non l’email.', 'Type just the name, not your email.', 'Saisissez seulement le nom, pas l’e-mail.', 'Escribe solo el nombre, no el correo.', 'Nur den Namen eingeben, nicht die E-Mail.'],
  password: ['Password', 'Password', 'Mot de passe', 'Contraseña', 'Passwort'],
  show_password: ['Mostra', 'Show', 'Afficher', 'Mostrar', 'Zeigen'],
  hide_password: ['Nascondi', 'Hide', 'Masquer', 'Ocultar', 'Verbergen'],
  remember: ['Ricordami su questo dispositivo', 'Remember me on this device', 'Se souvenir de moi sur cet appareil', 'Recordarme en este dispositivo', 'Auf diesem Gerät merken'],
  enter: ['Entra', 'Sign in', 'Entrer', 'Entrar', 'Anmelden'],
  entering: ['Accesso in corso', 'Signing in', 'Connexion en cours', 'Entrando', 'Anmeldung läuft'],
  login_empty: ['Scrivi nome utente e password.', 'Enter your username and password.', 'Saisissez l’identifiant et le mot de passe.', 'Escribe usuario y contraseña.', 'Benutzername und Passwort eingeben.'],
  login_wrong: ['Nome o password sbagliati. Controlla le maiuscole e riprova.', 'Wrong name or password. Check capital letters and try again.', 'Nom ou mot de passe incorrect. Vérifiez les majuscules et réessayez.', 'Nombre o contraseña incorrectos. Revisa las mayúsculas e inténtalo de nuevo.', 'Name oder Passwort falsch. Groß- und Kleinschreibung prüfen und erneut versuchen.'],
  login_offline: ['Il server non risponde. Controlla la connessione e riprova.', 'The server isn’t responding. Check your connection and try again.', 'Le serveur ne répond pas. Vérifiez la connexion et réessayez.', 'El servidor no responde. Revisa la conexión e inténtalo de nuevo.', 'Der Server antwortet nicht. Verbindung prüfen und erneut versuchen.'],
  login_too_many: ['Troppi tentativi. Aspetta qualche minuto e riprova.', 'Too many attempts. Wait a few minutes and try again.', 'Trop de tentatives. Attendez quelques minutes et réessayez.', 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.', 'Zu viele Versuche. Warte ein paar Minuten und versuche es erneut.'],
  private_site: ['Sito privato: l’accesso te lo dà chi lo gestisce.', 'Private site: ask the owner for access.', 'Site privé : demandez l’accès au gérant.', 'Sitio privado: pide acceso a quien lo gestiona.', 'Private Seite: Zugang gibt es beim Betreiber.'],

  // Navigazione
  home: ['Home', 'Home', 'Accueil', 'Inicio', 'Start'],
  movies: ['Film', 'Movies', 'Films', 'Películas', 'Filme'],
  shows: ['Serie TV', 'TV shows', 'Séries', 'Series', 'Serien'],
  genres: ['Generi', 'Genres', 'Genres', 'Géneros', 'Genres'],
  lists: ['Liste', 'Lists', 'Listes', 'Listas', 'Listen'],
  search: ['Cerca un film o una serie', 'Search movies and shows', 'Chercher un film ou une série', 'Buscar una película o serie', 'Film oder Serie suchen'],
  search_short: ['Film o serie', 'Movies or shows', 'Films ou séries', 'Películas o series', 'Film oder Serie'],
  account: ['Profilo', 'Account', 'Profil', 'Perfil', 'Profil'],
  language: ['Lingua', 'Language', 'Langue', 'Idioma', 'Sprache'],
  avatar: ['Scegli il tuo gatto', 'Choose your cat', 'Choisissez votre chat', 'Elige tu gato', 'Wähle deine Katze'],
  avatar_popcorn: ['Gatto con i popcorn', 'Cat with popcorn', 'Chat avec du pop-corn', 'Gato con palomitas', 'Katze mit Popcorn'],
  'avatar_occhiali-3d': ['Gatto con gli occhiali 3D', 'Cat with 3D glasses', 'Chat avec des lunettes 3D', 'Gato con gafas 3D', 'Katze mit 3D-Brille'],
  avatar_cuffie: ['Gatto con le cuffie', 'Cat with headphones', 'Chat avec un casque', 'Gato con auriculares', 'Katze mit Kopfhörern'],
  avatar_corona: ['Gatto con la corona', 'Cat with a crown', 'Chat avec une couronne', 'Gato con corona', 'Katze mit Krone'],
  avatar_sciarpa: ['Gatto con la sciarpa', 'Cat with a scarf', 'Chat avec une écharpe', 'Gato con bufanda', 'Katze mit Schal'],
  avatar_campanella: ['Gatto con la campanella', 'Cat with a bell', 'Chat avec un grelot', 'Gato con cascabel', 'Katze mit Glöckchen'],
  avatar_pesce: ['Gatto con il pesce', 'Cat with a fish', 'Chat avec un poisson', 'Gato con un pez', 'Katze mit Fisch'],
  avatar_festa: ['Gatto in festa', 'Party cat', 'Chat en fête', 'Gato de fiesta', 'Party-Katze'],
  tv_view: ['Attiva vista TV', 'Turn on TV view', 'Activer la vue TV', 'Activar vista de TV', 'TV-Ansicht einschalten'],
  tv_view_off: ['Disattiva vista TV', 'Turn off TV view', 'Désactiver la vue TV', 'Desactivar vista de TV', 'TV-Ansicht ausschalten'],
  open_player: ['Apri il video a schermo intero', 'Open the video full screen', 'Ouvrir la vidéo en plein écran', 'Abrir el vídeo a pantalla completa', 'Video im Vollbild öffnen'],
  logout: ['Esci', 'Sign out', 'Se déconnecter', 'Cerrar sesión', 'Abmelden'],
  back: ['Indietro', 'Back', 'Retour', 'Volver', 'Zurück'],
  skip_to_content: ['Salta al contenuto', 'Skip to content', 'Aller au contenu', 'Saltar al contenido', 'Zum Inhalt springen'],
  close: ['Chiudi', 'Close', 'Fermer', 'Cerrar', 'Schließen'],
  scroll_prev: ['Scorri indietro', 'Scroll back', 'Défiler en arrière', 'Desplazar atrás', 'Zurückblättern'],
  scroll_next: ['Scorri avanti', 'Scroll forward', 'Défiler en avant', 'Desplazar adelante', 'Weiterblättern'],

  // Continua a guardare
  continue: ['Continua a guardare', 'Continue watching', 'Reprendre la lecture', 'Seguir viendo', 'Weiterschauen'],
  stopped_at: ['Ti sei fermato a {t}', 'You stopped at {t}', 'Arrêté à {t}', 'Te quedaste en {t}', 'Angehalten bei {t}'],
  min_left: ['Mancano {n} min', '{n} min left', 'Encore {n} min', 'Quedan {n} min', 'Noch {n} Min.'],
  min_left_1: ['Manca 1 min', '1 min left', 'Encore 1 min', 'Queda 1 min', 'Noch 1 Min.'],
  resume_from: ['Riprendi da {t}', 'Resume from {t}', 'Reprendre à {t}', 'Seguir desde {t}', 'Weiter ab {t}'],
  resume_ep: ['Riprendi S{s} E{e}', 'Resume S{s} E{e}', 'Reprendre S{s} E{e}', 'Seguir T{s} E{e}', 'Weiter mit S{s} E{e}'],
  watch: ['Guarda', 'Watch', 'Regarder', 'Ver', 'Ansehen'],
  watch_ep: ['Guarda S{s} E{e}', 'Watch S{s} E{e}', 'Regarder S{s} E{e}', 'Ver T{s} E{e}', 'S{s} E{e} ansehen'],
  restart: ['Ricomincia da capo', 'Start over', 'Recommencer', 'Empezar de nuevo', 'Von vorn beginnen'],
  details: ['Vai alla scheda', 'See details', 'Voir la fiche', 'Ver ficha', 'Details ansehen'],
  ep_long: ['Stagione {s}, episodio {e}', 'Season {s}, episode {e}', 'Saison {s}, épisode {e}', 'Temporada {s}, episodio {e}', 'Staffel {s}, Folge {e}'],
  ep_short: ['S{s} E{e}', 'S{s} E{e}', 'S{s} E{e}', 'T{s} E{e}', 'S{s} E{e}'],
  remove_continue: ['Togli da Continua a guardare', 'Remove from Continue watching', 'Retirer de la reprise', 'Quitar de Seguir viendo', 'Aus Weiterschauen entfernen'],
  removed_continue: ['{name}: tolto da Continua a guardare', '{name}: removed from Continue watching', '{name} : retiré de la reprise', '{name}: quitado de Seguir viendo', '{name}: aus Weiterschauen entfernt'],
  undo: ['Annulla', 'Undo', 'Annuler', 'Deshacer', 'Rückgängig'],

  // Righe del catalogo
  top10: ['Top 10 di oggi', 'Top 10 today', 'Top 10 du jour', 'Top 10 de hoy', 'Top 10 heute'],
  top10_shows: ['Top 10 serie di oggi', 'Top 10 shows today', 'Top 10 des séries du jour', 'Top 10 de series de hoy', 'Top 10 Serien heute'],
  top10_movies: ['Top 10 film di oggi', 'Top 10 movies today', 'Top 10 des films du jour', 'Top 10 de películas de hoy', 'Top 10 Filme heute'],
  trending: ['Di tendenza questa settimana', 'Trending this week', 'Tendances de la semaine', 'Tendencias de la semana', 'Trends der Woche'],
  popular_movies: ['Film più popolari', 'Popular movies', 'Films populaires', 'Películas populares', 'Beliebte Filme'],
  popular_shows: ['Serie più popolari', 'Popular shows', 'Séries populaires', 'Series populares', 'Beliebte Serien'],
  top_movies: ['Film più votati', 'Top rated movies', 'Films les mieux notés', 'Películas mejor valoradas', 'Bestbewertete Filme'],
  top_shows: ['Serie più votate', 'Top rated shows', 'Séries les mieux notées', 'Series mejor valoradas', 'Bestbewertete Serien'],
  now_playing: ['Al cinema ora', 'In theaters now', 'En salle', 'En cines', 'Jetzt im Kino'],
  upcoming: ['Prossimamente', 'Coming soon', 'À venir', 'Próximamente', 'Demnächst'],
  airing_today: ['In onda oggi', 'Airing today', 'Diffusées aujourd’hui', 'En emisión hoy', 'Heute im TV'],
  on_air: ['Serie in corso', 'Currently on air', 'Séries en cours', 'Series en emisión', 'Laufende Serien'],
  recent_movies: ['Film recenti', 'Recent movies', 'Films récents', 'Películas recientes', 'Neue Filme'],
  recent_shows: ['Serie recenti', 'Recent shows', 'Séries récentes', 'Series recientes', 'Neue Serien'],
  row_error: ['Questa riga non si è caricata.', 'This row didn’t load.', 'Cette ligne ne s’est pas chargée.', 'Esta fila no se ha cargado.', 'Diese Zeile wurde nicht geladen.'],
  page_error: ['Il catalogo non risponde. Controlla la connessione e riprova.', 'The catalog isn’t responding. Check your connection and try again.', 'Le catalogue ne répond pas. Vérifiez la connexion et réessayez.', 'El catálogo no responde. Revisa la conexión e inténtalo de nuevo.', 'Der Katalog antwortet nicht. Verbindung prüfen und erneut versuchen.'],
  retry: ['Riprova', 'Try again', 'Réessayer', 'Reintentar', 'Erneut versuchen'],

  // Ricerca
  results_for: ['Risultati per “{q}”', 'Results for “{q}”', 'Résultats pour « {q} »', 'Resultados de «{q}»', 'Ergebnisse für „{q}“'],
  no_results: ['Nessun titolo trovato. Prova con meno parole o con il titolo originale.', 'No titles found. Try fewer words or the original title.', 'Aucun titre trouvé. Essayez moins de mots ou le titre original.', 'No hay títulos. Prueba con menos palabras o con el título original.', 'Keine Titel gefunden. Versuche weniger Wörter oder den Originaltitel.'],
  search_page: ['Cerca', 'Search', 'Recherche', 'Buscar', 'Suche'],
  search_filter: ['Tipo di titolo', 'Type of title', 'Type de titre', 'Tipo de título', 'Art des Titels'],
  all_titles: ['Tutti', 'All', 'Tous', 'Todos', 'Alle'],
  recent_searches: ['Ricerche recenti', 'Recent searches', 'Recherches récentes', 'Búsquedas recientes', 'Letzte Suchen'],
  other_results: ['Altri risultati', 'More results', 'Autres résultats', 'Más resultados', 'Weitere Ergebnisse'],
  remove_search: ['Togli “{q}” dalle ricerche recenti', 'Remove “{q}” from recent searches', 'Retirer « {q} » des recherches récentes', 'Quitar «{q}» de las búsquedas recientes', '„{q}“ aus den letzten Suchen entfernen'],
  corrected: ['Niente per “{q}”: ecco i risultati per “{better}”.', 'Nothing for “{q}”: showing results for “{better}”.', 'Rien pour « {q} » : voici les résultats pour « {better} ».', 'Nada para «{q}»: estos son los resultados de «{better}».', 'Nichts für „{q}“: hier sind die Ergebnisse für „{better}“.'],
  did_you_mean: ['Forse cercavi', 'Did you mean', 'Vouliez-vous dire', 'Quizá buscabas', 'Meintest du'],
  titles_with: ['{name}: film e serie', '{name}: movies and shows', '{name} : films et séries', '{name}: películas y series', '{name}: Filme und Serien'],
  similar_to: ['Simili a {name}', 'More like {name}', 'Similaires à {name}', 'Parecidos a {name}', 'Ähnlich wie {name}'],
  movie: ['Film', 'Movie', 'Film', 'Película', 'Film'],
  show: ['Serie', 'Show', 'Série', 'Serie', 'Serie'],

  // Scheda
  trailer: ['Trailer', 'Trailer', 'Bande-annonce', 'Tráiler', 'Trailer'],
  add_to_list: ['Aggiungi a una lista', 'Add to a list', 'Ajouter à une liste', 'Añadir a una lista', 'Zu einer Liste hinzufügen'],
  similar_shows: ['Serie simili', 'Similar shows', 'Séries similaires', 'Series parecidas', 'Ähnliche Serien'],
  similar_movies: ['Film simili', 'Similar movies', 'Films similaires', 'Películas parecidas', 'Ähnliche Filme'],
  no_similar: ['Non ci sono ancora titoli simili a questo.', 'There are no similar titles yet.', 'Pas encore de titres similaires.', 'Aún no hay títulos parecidos.', 'Noch keine ähnlichen Titel.'],
  no_overview: ['Manca la descrizione in questa lingua.', 'No description in this language.', 'Pas de description dans cette langue.', 'No hay descripción en este idioma.', 'Keine Beschreibung in dieser Sprache.'],
  seasons: ['{n} stagioni', '{n} seasons', '{n} saisons', '{n} temporadas', '{n} Staffeln'],
  seasons_1: ['{n} stagione', '{n} season', '{n} saison', '{n} temporada', '{n} Staffel'],
  season_n: ['Stagione {n}', 'Season {n}', 'Saison {n}', 'Temporada {n}', 'Staffel {n}'],
  episodes: ['Episodi', 'Episodes', 'Épisodes', 'Episodios', 'Folgen'],
  episode_n: ['Episodio {n}', 'Episode {n}', 'Épisode {n}', 'Episodio {n}', 'Folge {n}'],
  no_episodes: ['Questa stagione non ha ancora episodi.', 'This season has no episodes yet.', 'Cette saison n’a pas encore d’épisodes.', 'Esta temporada aún no tiene episodios.', 'Diese Staffel hat noch keine Folgen.'],
  airs_on: ['Esce il {d}', 'Airs {d}', 'Sort le {d}', 'Se estrena el {d}', 'Erscheint am {d}'],
  mark_seen: ['Segna come visto', 'Mark as watched', 'Marquer comme vu', 'Marcar como visto', 'Als gesehen markieren'],
  mark_unseen: ['Segna come non visto', 'Mark as unwatched', 'Marquer comme non vu', 'Marcar como no visto', 'Als ungesehen markieren'],

  // Liste
  my_lists: ['Le mie liste', 'My lists', 'Mes listes', 'Mis listas', 'Meine Listen'],
  list_name: ['Nome della nuova lista', 'New list name', 'Nom de la nouvelle liste', 'Nombre de la nueva lista', 'Name der neuen Liste'],
  create_list: ['Crea lista', 'Create list', 'Créer la liste', 'Crear lista', 'Liste erstellen'],
  no_lists: ['Non hai ancora liste. Creane una qui sopra, per esempio “Da vedere nel weekend”.', 'You have no lists yet. Create one above, for example “Weekend watch”.', 'Pas encore de liste. Créez-en une ci-dessus, par exemple « Ce week-end ».', 'Aún no tienes listas. Crea una arriba, por ejemplo «Para el finde».', 'Noch keine Listen. Erstelle oben eine, zum Beispiel „Fürs Wochenende“.'],
  empty_list: ['Questa lista è vuota. Apri un titolo e premi “Aggiungi a una lista”.', 'This list is empty. Open a title and press “Add to a list”.', 'Cette liste est vide. Ouvrez un titre et choisissez « Ajouter à une liste ».', 'Esta lista está vacía. Abre un título y pulsa «Añadir a una lista».', 'Diese Liste ist leer. Öffne einen Titel und wähle „Zu einer Liste hinzufügen“.'],
  delete_list: ['Elimina lista', 'Delete list', 'Supprimer la liste', 'Eliminar lista', 'Liste löschen'],
  list_deleted: ['Lista “{name}” eliminata', 'List “{name}” deleted', 'Liste « {name} » supprimée', 'Lista «{name}» eliminada', 'Liste „{name}“ gelöscht'],
  added_to: ['Aggiunto a “{name}”', 'Added to “{name}”', 'Ajouté à « {name} »', 'Añadido a «{name}»', 'Zu „{name}“ hinzugefügt'],
  removed_from: ['Tolto da “{name}”', 'Removed from “{name}”', 'Retiré de « {name} »', 'Quitado de «{name}»', 'Aus „{name}“ entfernt'],
  remove_from: ['Togli {title} da “{name}”', 'Remove {title} from “{name}”', 'Retirer {title} de « {name} »', 'Quitar {title} de «{name}»', '{title} aus „{name}“ entfernen'],

  // Guarda sulla TV
  watch_on_tv: ['Guarda sulla TV', 'Watch on TV', 'Regarder sur la TV', 'Ver en la TV', 'Auf dem TV ansehen'],
  cast_looking: ['Cerco la TV', 'Looking for the TV', 'Recherche de la TV', 'Buscando la TV', 'Suche den TV'],
  cast_started: ['Parte sulla TV', 'Starting on the TV', 'Lancement sur la TV', 'Empieza en la TV', 'Startet auf dem TV'],
  cast_none: ['Nessuna TV ha risposto. Apri Kitteviv sulla TV con lo stesso utente entro 2 minuti: il video parte da solo.', 'No TV answered. Open Kitteviv on the TV with the same user within 2 minutes and the video starts by itself.', 'Aucune TV n’a répondu. Ouvrez Kitteviv sur la TV avec le même utilisateur dans les 2 minutes : la vidéo démarre toute seule.', 'Ninguna TV ha respondido. Abre Kitteviv en la TV con el mismo usuario antes de 2 minutos: el vídeo empieza solo.', 'Kein TV hat geantwortet. Öffne Kitteviv innerhalb von 2 Minuten mit demselben Benutzer auf dem TV: Das Video startet von selbst.'],
  cast_error: ['Non riesco a contattare la TV. Controlla la connessione e riprova.', 'Can’t reach the TV. Check your connection and try again.', 'Impossible de joindre la TV. Vérifiez la connexion et réessayez.', 'No se puede contactar con la TV. Comprueba la conexión e inténtalo de nuevo.', 'Der TV ist nicht erreichbar. Prüfe die Verbindung und versuche es erneut.'],
  on_tv: ['Stai guardando sulla TV', 'Playing on the TV', 'Lecture sur la TV', 'Viendo en la TV', 'Läuft auf dem TV'],
  tv_controls: ['Comandi della TV', 'TV controls', 'Commandes de la TV', 'Controles de la TV', 'TV-Steuerung'],
  tv_stop: ['Ferma la TV', 'Stop the TV', 'Arrêter la TV', 'Detener la TV', 'TV stoppen'],
  tv_minute: ['Minuto del video', 'Video position', 'Position de la vidéo', 'Minuto del vídeo', 'Position im Video'],
  back_10: ['Indietro di 10 secondi', 'Back 10 seconds', 'Reculer de 10 secondes', 'Retroceder 10 segundos', '10 Sekunden zurück'],
  forward_10: ['Avanti di 10 secondi', 'Forward 10 seconds', 'Avancer de 10 secondes', 'Avanzar 10 segundos', '10 Sekunden vor'],
  resume_here: ['Riprendi qui', 'Resume here', 'Reprendre ici', 'Seguir aquí', 'Hier fortsetzen'],

  // Vista TV: tastiera e comandi del video. Li usa anche l'app
  space: ['Spazio', 'Space', 'Espace', 'Espacio', 'Leerzeichen'],
  erase: ['Cancella', 'Delete', 'Effacer', 'Borrar', 'Löschen'],
  capitals: ['Maiuscole', 'Capitals', 'Majuscules', 'Mayúsculas', 'Großbuchstaben'],
  done: ['Fatto', 'Done', 'OK', 'Listo', 'Fertig'],
  bar_pause: ['Pausa', 'Pause', 'Pause', 'Pausa', 'Pause'],
  chapters: ['Capitoli', 'Chapters', 'Chapitres', 'Capítulos', 'Kapitel'],
  chapter_recap: ['Riassunto', 'Recap', 'Résumé', 'Resumen', 'Rückblick'],
  chapter_opening: ['Inizio', 'Opening', 'Début', 'Inicio', 'Anfang'],
  chapter_intro: ['Sigla', 'Intro', 'Générique', 'Intro', 'Vorspann'],
  chapter_main_tv: ['Episodio', 'Episode', 'Épisode', 'Episodio', 'Folge'],
  chapter_main_movie: ['Film', 'Movie', 'Film', 'Película', 'Film'],
  chapter_credits: ['Titoli di coda', 'Credits', 'Générique de fin', 'Créditos', 'Abspann'],
  chapter_after: ['Dopo i titoli', 'After the credits', 'Après le générique', 'Tras los créditos', 'Nach dem Abspann'],
  bar_play: ['Riprendi', 'Resume', 'Reprendre', 'Reanudar', 'Weiter'],
  paused: ['In pausa', 'Paused', 'En pause', 'En pausa', 'Pausiert'],
  audio_it: ['Audio: italiano', 'Audio: Italian', 'Audio : italien', 'Audio: italiano', 'Ton: Italienisch'],
  audio_en: ['Audio: inglese', 'Audio: English', 'Audio : anglais', 'Audio: inglés', 'Ton: Englisch'],
  bar_hint: ['OK mette in pausa, destra e sinistra spostano di 10 secondi, giù mostra i pulsanti, Indietro esce', 'OK pauses, left and right skip 10 seconds, down shows the buttons, Back exits', 'OK met en pause, gauche et droite sautent 10 secondes, bas affiche les boutons, Retour quitte', 'OK pausa, izquierda y derecha saltan 10 segundos, abajo muestra los botones, Atrás sale', 'OK pausiert, links und rechts springen 10 Sekunden, unten zeigt die Tasten, Zurück beendet'],
  bar_hint_other: ['Questa fonte si comanda solo con il puntatore. Indietro esce', 'This source only works with a pointer. Back exits', 'Cette source se commande seulement au pointeur. Retour quitte', 'Esta fuente solo se maneja con el puntero. Atrás sale', 'Diese Quelle lässt sich nur mit einem Zeiger bedienen. Zurück beendet'],

  // Player
  player_loading: ['Il player si sta caricando', 'Loading the player', 'Chargement du lecteur', 'Cargando el reproductor', 'Player wird geladen'],
  source: ['Fonte video', 'Video source', 'Source vidéo', 'Fuente de vídeo', 'Videoquelle'],
  source_n: ['Fonte {n}', 'Source {n}', 'Source {n}', 'Fuente {n}', 'Quelle {n}'],
  sources_note: ['Solo VixSrc ricorda il minuto. Con le fonti 2 e 3 si salva solo il titolo.', 'Only VixSrc remembers the minute. Sources 2 and 3 save just the title.', 'Seul VixSrc retient la minute. Les sources 2 et 3 n’enregistrent que le titre.', 'Solo VixSrc recuerda el minuto. Las fuentes 2 y 3 solo guardan el título.', 'Nur VixSrc merkt sich die Minute. Quellen 2 und 3 speichern nur den Titel.'],
  resumed_from: ['Ripreso da {t}', 'Resumed from {t}', 'Repris à {t}', 'Reanudado desde {t}', 'Fortgesetzt ab {t}'],
  saving: ['Il punto si salva da solo mentre guardi.', 'Your spot is saved automatically while you watch.', 'Votre position s’enregistre pendant la lecture.', 'El punto se guarda solo mientras ves.', 'Deine Stelle wird beim Schauen automatisch gespeichert.'],
  source_no_time: ['Con questa fonte si salva solo il titolo, non il minuto. Per ripartire dal punto esatto usa VixSrc.', 'With this source only the title is saved, not the time. To resume at the exact spot, use VixSrc.', 'Avec cette source, seul le titre est enregistré, pas le minutage. Pour reprendre au point exact, utilisez VixSrc.', 'Con esta fuente solo se guarda el título, no el minuto. Para seguir en el punto exacto, usa VixSrc.', 'Bei dieser Quelle wird nur der Titel gespeichert, nicht die Zeit. Für die genaue Stelle nimm VixSrc.'],
  next_episode: ['Prossimo episodio', 'Next episode', 'Épisode suivant', 'Siguiente episodio', 'Nächste Folge'],
  next_in: ['Parte tra {n}', 'Starts in {n}', 'Démarre dans {n}', 'Empieza en {n}', 'Startet in {n}'],
  play_now: ['Guarda subito', 'Play now', 'Lancer maintenant', 'Ver ahora', 'Jetzt abspielen'],
  // Novità (js/novita.js)
  news_title: ['Ora si guarda insieme', 'Now you can watch together', 'Regardez maintenant ensemble', 'Ahora podéis ver juntos', 'Jetzt zusammen schauen'],
  news_text: ['Tu e i tuoi amici sullo stesso video, allo stesso minuto, ognuno da casa sua. Ci sono anche gli avatar e i capitoli.', 'You and your friends on the same video, at the same minute, each from home. There are avatars and chapters too.', 'Vous et vos amis sur la même vidéo, à la même minute, chacun chez soi. Il y a aussi des avatars et des chapitres.', 'Tú y tus amigos con el mismo vídeo, en el mismo minuto, cada uno desde su casa. También hay avatares y capítulos.', 'Du und deine Freunde beim selben Video, zur selben Minute, jeder von zu Hause. Dazu gibt es Avatare und Kapitel.'],
  news_show: ['Fammi vedere', 'Show me', 'Montrez-moi', 'Enséñame', 'Zeig es mir'],
  news_known: ['Lo so già', 'I know already', 'Je sais déjà', 'Ya lo sé', 'Kenne ich schon'],
  news_step: ['{n} di {tot}', '{n} of {tot}', '{n} sur {tot}', '{n} de {tot}', '{n} von {tot}'],
  news_next: ['Avanti', 'Next', 'Suivant', 'Siguiente', 'Weiter'],
  news_done: ['Ho capito', 'Got it', 'Compris', 'Entendido', 'Verstanden'],
  news_open: ['Apri un film o un episodio', 'Open a movie or an episode', 'Ouvrez un film ou un épisode', 'Abre una película o un episodio', 'Öffne einen Film oder eine Folge'],
  news_open_text: ['Sotto il video premi “Guarda insieme”.', 'Press “Watch together” under the video.', 'Sous la vidéo, appuyez sur « Regarder ensemble ».', 'Debajo del vídeo, pulsa «Ver juntos».', 'Drücke unter dem Video auf „Zusammen schauen“.'],
  news_link: ['Manda il link', 'Send the link', 'Envoyez le lien', 'Envía el enlace', 'Schick den Link'],
  news_link_text: ['Chi lo apre entra col suo utente Kitteviv e parte dal tuo stesso minuto.', 'Whoever opens it signs in with their Kitteviv user and starts at your minute.', 'Ceux qui l’ouvrent se connectent avec leur compte Kitteviv et démarrent à la même minute que vous.', 'Quien lo abra entra con su usuario de Kitteviv y empieza en tu mismo minuto.', 'Wer ihn öffnet, meldet sich mit seinem Kitteviv-Konto an und startet bei deiner Minute.'],
  news_control: ['Comandate tutti', 'Everyone has the controls', 'Tout le monde a les commandes', 'Todos tenéis el mando', 'Alle steuern mit'],
  news_control_text: ['Se uno mette in pausa, salta o cambia episodio, succede anche agli altri dopo qualche secondo.', 'When someone pauses, skips or changes episode, it happens for the others a few seconds later.', 'Si quelqu’un met en pause, saute ou change d’épisode, les autres suivent quelques secondes après.', 'Si alguien pausa, salta o cambia de episodio, a los demás les pasa unos segundos después.', 'Wenn jemand pausiert, springt oder die Folge wechselt, passiert das bei den anderen ein paar Sekunden später.'],
  news_avatar: ['Scegli il tuo gatto', 'Choose your cat', 'Choisissez votre chat', 'Elige tu gato', 'Wähle deine Katze'],
  news_avatar_text: ['Apri il profilo, in alto a destra. Gli amici lo vedono accanto al tuo nome.', 'Open your profile, top right. Friends see it next to your name.', 'Ouvrez votre profil, en haut à droite. Vos amis le voient à côté de votre nom.', 'Abre tu perfil, arriba a la derecha. Tus amigos lo ven junto a tu nombre.', 'Öffne dein Profil oben rechts. Freunde sehen sie neben deinem Namen.'],
  news_chapters: ['Salta la sigla', 'Skip the intro', 'Passez le générique', 'Sáltate la intro', 'Überspring das Intro'],
  news_chapters_text: ['Con VixSrc, molti episodi hanno i capitoli sotto la riga del tempo. Toccane uno per andarci.', 'With VixSrc, many episodes have chapters under the time line. Tap one to go there.', 'Avec VixSrc, beaucoup d’épisodes ont des chapitres sous la ligne de temps. Touchez-en un pour y aller.', 'Con VixSrc, muchos episodios tienen capítulos debajo de la línea de tiempo. Toca uno para ir allí.', 'Mit VixSrc haben viele Folgen Kapitel unter der Zeitleiste. Tippe auf eines, um dorthin zu springen.'],

  // Guarda insieme
  resume: ['Riprendi', 'Resume', 'Reprendre', 'Seguir', 'Weiter'],
  together: ['Guarda insieme', 'Watch together', 'Regarder ensemble', 'Ver juntos', 'Zusammen schauen'],
  together_note: ['Manda il link a chi ha un utente Kitteviv. Pausa, salti ed episodi valgono per tutti.', 'Send the link to anyone with a Kitteviv user. Pauses, skips and episodes apply to everyone.', 'Envoyez le lien à ceux qui ont un compte Kitteviv. Pauses, sauts et épisodes valent pour tous.', 'Envía el enlace a quien tenga un usuario de Kitteviv. Las pausas, los saltos y los episodios valen para todos.', 'Schick den Link an alle mit einem Kitteviv-Konto. Pausen, Sprünge und Folgen gelten für alle.'],
  together_copy: ['Copia il link', 'Copy link', 'Copier le lien', 'Copiar enlace', 'Link kopieren'],
  together_copied: ['Link copiato', 'Link copied', 'Lien copié', 'Enlace copiado', 'Link kopiert'],
  together_leave: ['Esci', 'Leave', 'Quitter', 'Salir', 'Verlassen'],
  together_error: ['Non riesco a collegarmi agli altri. Controlla la connessione e riprova.', 'Can’t connect to the others. Check your connection and try again.', 'Impossible de se connecter aux autres. Vérifiez la connexion et réessayez.', 'No puedo conectar con los demás. Revisa la conexión e inténtalo de nuevo.', 'Keine Verbindung zu den anderen. Verbindung prüfen und erneut versuchen.'],
  together_gone: ['Questo link non vale più. Chiedine uno nuovo.', 'This link no longer works. Ask for a new one.', 'Ce lien ne marche plus. Demandez-en un nouveau.', 'Este enlace ya no sirve. Pide uno nuevo.', 'Dieser Link gilt nicht mehr. Bitte um einen neuen.'],
  together_pause: ['{name} ha messo in pausa', '{name} paused', '{name} a mis en pause', '{name} ha pausado', '{name} hat pausiert'],
  together_play: ['{name} ha fatto ripartire il video', '{name} resumed the video', '{name} a relancé la vidéo', '{name} ha reanudado el vídeo', '{name} hat das Video fortgesetzt'],
  together_minute: ['{name} ha spostato il video', '{name} skipped in the video', '{name} a déplacé la vidéo', '{name} ha movido el vídeo', '{name} ist im Video gesprungen'],
  together_episode: ['{name} ha cambiato episodio', '{name} changed episode', '{name} a changé d’épisode', '{name} ha cambiado de episodio', '{name} hat die Folge gewechselt'],
  together_behind: ['Sei indietro di {n} secondi', 'You’re {n} seconds behind', 'Vous avez {n} secondes de retard', 'Vas {n} segundos por detrás', 'Du bist {n} Sekunden zurück'],
  together_ahead: ['Sei avanti di {n} secondi', 'You’re {n} seconds ahead', 'Vous avez {n} secondes d’avance', 'Vas {n} segundos por delante', 'Du bist {n} Sekunden voraus'],
  together_align: ['Raggiungi gli altri', 'Catch up', 'Rejoindre les autres', 'Ponerte al día', 'Zu den anderen'],

  series_end: ['Era l’ultimo episodio', 'That was the last episode', 'C’était le dernier épisode', 'Era el último episodio', 'Das war die letzte Folge'],
  series_end_text: ['Per ora non ce ne sono altri.', 'There are no more for now.', 'Il n’y en a pas d’autres pour le moment.', 'Por ahora no hay más.', 'Im Moment gibt es keine weiteren.'],
  stay: ['Resta qui', 'Stay here', 'Rester ici', 'Quedarme aquí', 'Hier bleiben'],
};

export function t(name, vars = {}) {
  const entry = TEXT[name];
  if (!entry) return name;
  return entry[Math.max(0, ORDER.indexOf(getLang()))].replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : vars[k]));
}

// Testo con numero: usa la voce "_1" quando n è 1.
export const tn = (name, n) => t(n === 1 ? `${name}_1` : name, { n });
