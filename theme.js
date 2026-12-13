/* Zet het gekozen thema (licht/donker/automatisch) vóór de pagina getekend wordt. */
(function () {
  try {
    var t = localStorage.getItem('rp.theme.v1');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) {}
})();
