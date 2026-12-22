// Browser vecchi, soprattutto quelli delle TV: aggiunge le funzioni che mancano, senza toccare gli altri.
// Si carica prima dei moduli. Gli altri file possono usare la sintassi di Chrome 68: niente ?. ?? ??= e niente await fuori dalle funzioni.
(function () {
  function add(object, name, value) {
    if (!(name in object)) Object.defineProperty(object, name, { value: value, writable: true, configurable: true });
  }
  add(window, 'globalThis', window);
  add(Array.prototype, 'flat', function (depth) {
    var deep = depth === undefined ? 1 : depth;
    return this.reduce(function (all, x) { return all.concat(Array.isArray(x) && deep > 1 ? x.flat(deep - 1) : x); }, []);
  });
  add(Array.prototype, 'flatMap', function (change, self) { return this.map(change, self).flat(); });
  add(Object, 'fromEntries', function (pairs) {
    return Array.from(pairs).reduce(function (all, pair) { all[pair[0]] = pair[1]; return all; }, {});
  });
  // Serve a Firebase.
  add(Promise, 'allSettled', function (all) {
    return Promise.all(Array.from(all).map(function (one) {
      return Promise.resolve(one).then(
        function (value) { return { status: 'fulfilled', value: value }; },
        function (reason) { return { status: 'rejected', reason: reason }; });
    }));
  });
  [Element, Document, DocumentFragment].forEach(function (kind) {
    add(kind.prototype, 'replaceChildren', function () {
      while (this.lastChild) this.removeChild(this.lastChild);
      this.append.apply(this, arguments);
    });
  });

  // Troppo vecchio anche così (prima di Chrome 61 non esistono i moduli): lo diciamo, invece di una pagina vuota.
  if ('noModule' in document.createElement('script')) return;
  var words = {
    it: 'Il browser di questo dispositivo è troppo vecchio per Kitteviv. Aggiorna il software, oppure usa un telefono, un computer o una chiavetta TV.',
    en: 'This device’s browser is too old for Kitteviv. Update its software, or use a phone, a computer or a TV stick.',
    fr: 'Le navigateur de cet appareil est trop ancien pour Kitteviv. Mettez-le à jour, ou utilisez un téléphone, un ordinateur ou une clé TV.',
    es: 'El navegador de este dispositivo es demasiado antiguo para Kitteviv. Actualiza su software o usa un teléfono, un ordenador o un stick de TV.',
    de: 'Der Browser dieses Geräts ist zu alt für Kitteviv. Aktualisiere die Software oder nutze ein Handy, einen Computer oder einen TV-Stick.',
  };
  document.addEventListener('DOMContentLoaded', function () {
    var text = document.createElement('p');
    text.style.cssText = 'padding: 15% 10%; font-size: 28px; line-height: 1.5';
    text.textContent = words[(navigator.language || '').slice(0, 2)] || words.it;
    document.body.innerHTML = '';
    document.body.appendChild(text);
  });
})();
