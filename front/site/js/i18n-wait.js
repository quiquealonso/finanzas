// Idioma: si la web se va a ver en ingles (js/i18n.js), el texto se esconde hasta que esta traducido
// (como mucho 1,5 s) para que no se vea un instante en espanol. Va en el <head>, sin defer.
(function () {
  try {
    var root = document.documentElement;
    var q = new URLSearchParams(location.search).get('lang');
    if (q === 'en' || (q !== 'es' && localStorage.getItem('qa-lang') === 'en')) {
      root.lang = 'en';
      root.classList.add('i18n-wait');
      setTimeout(function () {
        root.classList.remove('i18n-wait');
      }, 1500);
    }
  } catch (e) {
    // Sin almacenamiento: en espanol
  }
})();
