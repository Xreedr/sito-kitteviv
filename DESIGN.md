# Kitteviv: design system

Strumento di lavoro, non un manuale. I token stanno in cima a `css/base.css`; i componenti comuni in `base.css`, quelli di una sola pagina nel CSS di quella pagina.

**La cosa memorabile è una sola: il gatto che cammina sulla riga dei progressi.** Tutto il resto è calmo.

## Token

| Gruppo | Token | Valore | Uso |
|---|---|---|---|
| Colore | `--notte` | `#0e0f1c` | sfondo delle pagine |
| | `--notte-fondo` | `#080811` | player, barra in basso, livello più scuro |
| | `--superficie` / `--superficie-chiara` | `#191b2e` / `#2a2d47` | superfici / hover e superfici sopra superfici |
| | `--cifra` | `#62668f` | numeri della classifica (3.5:1 su `--notte`) |
| | `--testo` / `--testo-spento` | `#eeedf5` / `#a3a6c2` | testo / testo secondario (7.1:1 su `--superficie`) |
| | `--gatto` | `#8e7cff` | **solo** il gatto-K e la riga dei progressi |
| | `--occhio` / `--occhio-chiaro` | `#f4c152` / `#f8d27f` | azione principale, focus, voto, voce attiva / suo hover |
| Spazio | `--s1` … `--s8` | 4 8 12 16 24 32 48 64px | gap, padding, margini. `--lato` e `--bar` per i bordi pagina e la barra |
| Testo | `--t-xs` `--t-s` `--t-m` `--t-l` `--t-xl` | .8125 .9375 1 1.1875 1.375rem | etichette → titoli di riga |
| | `--t-2xl` / `--t-3xl` | `clamp()` | titolo di scheda e player / titoli di pagina e apertura |
| Interlinea | `--i-titoli` `--i-compatta` `--i-testo` `--i-lungo` | 1.12 1.3 1.5 1.55 | titoli e pulsanti / etichette su due righe / testo / descrizioni |
| Raggi | `--r-s` `--r-m` `--r-l` `--r-xl` `--r-tondo` | 6 10 14 18 999px | miniature e badge / pulsanti, campi, voci / card, menu, player / scheda / tondi e righe |
| Elevazione | `--ombra-1` / `--ombra-2` | indaco | barra e toast / menu, anteprima, prossimo episodio |
| Veli | `--velo-chiaro-1…4` | panna .07 .14 .24 .3 | hover leggero, pulsante morbido, suo hover, riga vuota |
| | `--velo-notte` `--velo-fondo` `--velo-scheda` | | gradienti sulle immagini, pulsanti sopra le immagini, dietro la scheda |
| Movimento | `--d-veloce` `--d-media` `--d-lenta` | 120 200 320ms | hover / aperture / movimenti lunghi |
| | `--ease-uscita` / `--ease-entrata` | | ciò che appare / ciò che se ne va |
| Livelli | `--z-anteprima` `--z-barra` `--z-menu` `--z-toast` | 15 20 80 90 | |

Caratteri: **Dela Gothic One** (`--font-titoli`) solo per titoli e logotipo, **Gabarito** (`--font-testo`) per tutto il resto.

## Stati, per tutti i componenti

- **Hover** solo dentro `@media (hover: hover)`: al tocco non resta acceso.
- **Premuto**: `scale: .97`.
- **Focus da tastiera**: contorno `--occhio` di 3px, staccato di 3px (`:focus-visible` in `base.css`). Non toglierlo mai.
- **Disattivato**: opacità .5 e `cursor: not-allowed`.
- **In attesa**: `busy(btn, testo)` in `ui.js` blocca il pulsante, mette `aria-busy` e dentro cammina una piccola riga; `ready(btn, testo)` lo riporta com'era.

## Componenti

**`.btn`**: azione con testo, alto 48px. Varianti: `.btn-main` (oro, una sola per schermata), `.btn-soft` (velo). Stati: tutti, compreso in attesa.
```js
button(t('watch'), { look: 'main', iconName: 'play', onclick })
```

**`.round`**: pulsante solo icona, 44×44, tondo. Ha sempre `aria-label` e `title` (li mette `iconButton()`). Nella barra diventa quadrato con `--r-m`.
```js
iconButton(t('close'), 'close', onClose)
```

**`.input` / `.select`**: campi alti 48px su `--superficie`, bordo oro al focus. Errore con `aria-invalid="true"`. Sempre dentro un `<label class="field">`.

**`.tail`**: la riga dei progressi con il gatto. Taglie `.tail-small`, `.tail-medium`, `.tail-large`; `.tail-walk` cammina una volta all'apertura, `.tail-loop` avanti e indietro (caricamenti), `.tail-empty` senza gatto. Sempre `aria-hidden`: il minuto si scrive accanto in testo.
```js
tail(0.42, { size: 'large', walk: true })
```

**`.card`**: locandina 2:3 di un titolo. Il nome (`.card-name`) compare solo se manca il poster.

**`.saved`**: locandina con riga dei progressi e note sotto (Continua a guardare, liste). Il pulsante `.round` in alto a destra appare al passaggio del mouse o col focus; al tocco è sempre visibile.

**`.rank`**: locandina con il numero della classifica, che è la posizione vera.

**`.ep`**: riga di un episodio. Stati: `.ep-current` (in corso, con `aria-current`), `.ep-future` (non ancora uscito), `.ep-seen.is-seen` (visto, spunta oro).

**`.toast`**: avviso breve in basso, `role="status"`. Ripete il verbo del pulsante. Con "Annulla" dura 7 secondi, senza 3.

**`.message`**: messaggio di lista vuota o errore, con un pulsante quando c'è un'azione.

Illustrazioni (`img/*.svg`, 4:3, decorative con `alt=""`):

| File | Quando |
|---|---|
| `lista-vuota` | lista vuota, nessuna lista |
| `nessun-risultato` | ricerca senza titoli |
| `nessun-episodio` | stagione senza episodi |
| `nessun-simile` | nessun titolo simile |
| `errore` | una riga non si carica |
| `senza-connessione` | il catalogo non risponde |
| `pagina-non-trovata` | solo `404.html` |
| `tv-spenta` | nessuna TV risponde (nell'avviso) |
| `serie-finita` | finito l'ultimo episodio |

Si muovono da sole: l'animazione è CSS dentro il file SVG e si ferma con `prefers-reduced-motion`. Gli avatar si muovono una volta sola, all'apertura.

Avatar: `img/avatar/*.svg`, quadrati, da arrotondare con `--r-tondo`. Sono l'unico posto dove il gatto cambia colore.

**`.float` + `.pick`**: menu fluttuante (profilo, scelta della lista). `.pick` sono voci con `aria-pressed`.

**`.preview`**: anteprima al passaggio del mouse, solo col mouse. Nessuna azione deve esistere solo qui.

**`.sheet`**: scheda del titolo (`<dialog>`). Schermo intero su telefono.

**`.tabs`**: barra in basso su telefono; voce attiva con `aria-current` e segno oro.

**`.bar-nav`**: voci della barra in alto; `aria-expanded` per i generi, `aria-current` per la pagina.

**`.sources`**: scelta della fonte video, `aria-pressed`.

**`.up-next`**: riquadro del prossimo episodio sopra il player.

**`.actions`**: fila di pulsanti sotto un titolo (`base.css`).

## Sì / No

| Sì | No |
|---|---|
| Un token per ogni colore, spazio, raggio, ombra e durata | Valori scritti a mano nei CSS |
| Raggio più grande per oggetti più grandi | Lo stesso raggio su tutto |
| Una sola azione oro per schermata | Due pulsanti oro vicini |
| `--gatto` solo sul gatto e sulla riga | Lavanda su icone, link o segni |
| Lo spazio tra gli elementi per separarli | Separatori ` · ` |
| Etichette in minuscolo normale | Etichette TUTTO MAIUSCOLO sopra i titoli |
| Il testo dice cosa succede ("Riprendi S2 E4") | Frecce `→` aggiunte ai pulsanti |
| Animazione solo quando risponde a un gesto, o nelle illustrazioni dei messaggi | Entrate animate su ogni sezione |
| Testi in `js/i18n.js`, in 5 lingue | Testi scritti nel codice |
| Hover dentro `@media (hover: hover)` | Hover che resta acceso al tocco |

## Vista TV

Si accende da sola quando il browser dice di essere una TV, dal menu del profilo, o aprendo una pagina con `?tv=1` (`?tv=0` la spegne). Aggiunge la classe `tv` a `<html>`: testi e locandine crescono con lo schermo e l'elemento scelto ha il bordo oro e si ingrandisce.

Le frecce sono in `js/remote.js` e trovano da sole link, pulsanti e campi visibili: un componente nuovo non deve fare niente, basta che sia un vero `<a>` o `<button>`.
