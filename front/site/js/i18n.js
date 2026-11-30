// Traducción español / inglés.
// La página se escribe en español (idioma por defecto). El diccionario
// window.I18N_EN (js/i18n-en.js) traduce cada texto usando como clave el propio
// texto en español, así que el HTML no necesita marcas: se recorre la página y
// cada bloque de texto que esté en el diccionario se cambia por su versión en
// inglés. Lo que no esté en el diccionario se queda en español.
// - El idioma elegido se guarda en localStorage ("qa-lang") y lo comparten todas
//   las webs de quiquealonso.github.io. También vale ?lang=en / ?lang=es.
// - Los botones [data-lang-toggle] cambian de idioma con un clic.
// - Lo que no se deba traducir (código, nombres) va con translate="no".
// - Para textos creados desde JS: I18N.t("texto en español").
(function () {
  "use strict";
  var KEY = "qa-lang";
  var doc = document;
  var root = doc.documentElement;
  var dict = window.I18N_EN || {};
  var ATTRS = [
    "aria-label",
    "alt",
    "title",
    "placeholder",
    "data-text",
    "data-say",
    "data-scramble",
    "data-cursor",
    "data-label",
  ];
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, PRE: 1, CODE: 1, svg: 1, TEMPLATE: 1, TEXTAREA: 1 };
  var norm = function (s) {
    return s.replace(/\s+/g, " ").trim();
  };
  var hasWords = function (s) {
    return /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,}/.test(s.replace(/<[^>]*>/g, ""));
  };

  var read = function () {
    try {
      var q = new URLSearchParams(location.search).get("lang");
      if (q === "en" || q === "es") {
        localStorage.setItem(KEY, q);
        return q;
      }
    } catch (e) {}
    try {
      return localStorage.getItem(KEY) === "en" ? "en" : "es";
    } catch (e) {
      return "es";
    }
  };

  // Bloques de texto: el primer elemento que tenga texto propio se traduce entero
  // (con sus etiquetas internas); si no tiene texto propio, se baja a sus hijos.
  var units = null;
  var collect = function () {
    var list = [];
    var visit = function (el) {
      if (SKIP[el.tagName] || el.getAttribute("translate") === "no") return;
      ATTRS.forEach(function (name) {
        var v = el.getAttribute(name);
        if (v && hasWords(v)) list.push({ el: el, attr: name, es: v });
      });
      var own = false;
      for (var n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3 && /\S/.test(n.nodeValue)) {
          own = true;
          break;
        }
      }
      // Con campos de formulario dentro no se reescribe el HTML (se perderían los
      // valores y los eventos): se traduce cada trozo de texto por separado.
      if (own && el.querySelector("input, select, textarea")) {
        for (var t2 = el.firstChild; t2; t2 = t2.nextSibling) {
          if (t2.nodeType === 3 && hasWords(t2.nodeValue)) list.push({ node: t2, es: t2.nodeValue });
        }
        for (var k = el.firstElementChild; k; k = k.nextElementSibling) visit(k);
        return;
      }
      if (own) {
        var html = norm(el.innerHTML);
        if (hasWords(html)) list.push({ el: el, es: el.innerHTML, key: html });
        // Los atributos de los hijos también cuentan (p. ej. alt de una imagen).
        Array.prototype.forEach.call(el.querySelectorAll("*"), function (child) {
          ATTRS.forEach(function (name) {
            var v = child.getAttribute(name);
            if (v && hasWords(v)) list.push({ el: child, attr: name, es: v });
          });
        });
        return;
      }
      for (var c = el.firstElementChild; c; c = c.nextElementSibling) visit(c);
    };
    visit(doc.body);
    doc.querySelectorAll('meta[name="description"], meta[property="og:title"], meta[property="og:description"], meta[name="twitter:title"], meta[name="twitter:description"]').forEach(function (m) {
      list.push({ el: m, attr: "content", es: m.getAttribute("content") });
    });
    list.push({ title: true, es: doc.title });
    return list;
  };

  var t = function (es) {
    if (lang !== "en" || es == null) return es;
    var v = dict[norm(String(es))];
    return v == null ? es : v;
  };

  var apply = function (next) {
    if (!units) units = collect();
    units.forEach(function (u) {
      var key = u.key || norm(u.es);
      var value = next === "en" && dict[key] != null ? dict[key] : u.es;
      if (u.title) doc.title = value;
      else if (u.node) u.node.nodeValue = value === u.es ? u.es : " " + value + " ";
      else if (u.attr) u.el.setAttribute(u.attr, value);
      else if (u.el.innerHTML !== value) u.el.innerHTML = value;
    });
    root.lang = next;
    root.classList.remove("i18n-wait");
    doc.querySelectorAll("[data-lang-toggle]").forEach(function (b) {
      var other = next === "en" ? "es" : "en";
      b.setAttribute("aria-label", next === "en" ? "Cambiar a español" : "Switch to English");
      b.setAttribute("lang", other);
      var label = b.querySelector("[data-lang-label]") || b;
      label.textContent = other.toUpperCase();
    });
  };

  var lang = read();
  var set = function (next) {
    lang = next === "en" ? "en" : "es";
    try {
      localStorage.setItem(KEY, lang);
    } catch (e) {}
    apply(lang);
    doc.dispatchEvent(new CustomEvent("langchange", { detail: { lang: lang } }));
  };

  // Textos sin traducir (para revisar el diccionario desde la consola).
  var missing = function () {
    var seen = {};
    return (units || collect())
      .map(function (u) {
        return u.key || norm(u.es);
      })
      .filter(function (k) {
        if (seen[k] || dict[k] != null) return false;
        seen[k] = true;
        return true;
      });
  };

  window.I18N = {
    get lang() {
      return lang;
    },
    t: t,
    set: set,
    missing: missing,
    // La página puede cambiar cómo se pasa de idioma (p. ej. con una transición).
    onToggle: null,
  };

  if (lang === "en") apply("en");
  else apply("es");
  doc.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-lang-toggle]");
    if (!b) return;
    e.preventDefault();
    var next = lang === "en" ? "es" : "en";
    if (typeof window.I18N.onToggle === "function") window.I18N.onToggle(next, e);
    else set(next);
  });
})();
