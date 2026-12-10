/* Arma el documento de un PDF a partir de una lección o ejercicio guardado: toma solo el contenido
   (títulos, texto, tablas, listas y preguntas) y lo vuelve a escribir con el diseño de plantilla.css.
   Nada del sitio original (menús, estilos, formularios, enlaces) pasa al PDF.
   pdfs.mjs llama a SC_armar(ruta); en el navegador, plantilla.html?f=<ruta> lo muestra para revisarlo. */
(function () {
  var LOGO = "<svg viewBox='0 0 96 96' aria-hidden='true'><rect width='96' height='96' fill='#2547d0'/><path d='M48 6c10 14 24 14 42 0-14 18-14 32 0 42-14 10-14 24 0 42-18-14-32-14-42 0-10-14-24-14-42 0 14-18 14-32 0-42 14-10 14-24 0-42 18 14 32 14 42 0z' fill='#fff' fill-opacity='.22'/><circle cx='48' cy='48' r='13' fill='#f6b92b'/></svg>";
  // etiqueta original -> etiqueta limpia (los h1 del contenido son secciones: bajan a h2)
  var MAP = { P: 'p', UL: 'ul', OL: 'ol', LI: 'li', TABLE: 'table', THEAD: 'tbody', TBODY: 'tbody', TFOOT: 'tbody', TR: 'tr', TD: 'td', TH: 'td',
    B: 'strong', STRONG: 'strong', I: 'em', EM: 'em', U: 'u', SUP: 'sup', SUB: 'sub', BR: 'br', BLOCKQUOTE: 'p',
    H1: 'h2', H2: 'h3', H3: 'h3', H4: 'h4', H5: 'h4', H6: 'h4', IMG: 'img' };
  var SKIP = /^(SCRIPT|STYLE|NOSCRIPT|INPUT|TEXTAREA|SELECT|BUTTON|LABEL|CANVAS|SVG|IFRAME|OBJECT|EMBED|FORM|LINK|META|HR)$/;
  var el = function (tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  var txt = function (n) { return (n.textContent || '').replace(/\s+/g, ' ').trim(); };

  // Copia limpia de un nodo: solo estructura y énfasis, sin atributos (salvo colspan/rowspan y la imagen)
  function limpio(src, base, out) {
    src.childNodes.forEach(function (n) {
      if (n.nodeType === 3) { out.appendChild(document.createTextNode(n.textContent)); return; }
      if (n.nodeType !== 1 || SKIP.test(n.tagName)) return;
      var tag = MAP[n.tagName];
      if (!tag) { limpio(n, base, out); return; }   // div, span, a, font...: se queda su contenido
      var e = document.createElement(tag);
      if (tag === 'img') { if (!n.getAttribute('src')) return; e.src = new URL(n.getAttribute('src'), base).href; e.alt = ''; out.appendChild(e); return; }
      ['colspan', 'rowspan'].forEach(function (a) { if (n.getAttribute(a)) e.setAttribute(a, n.getAttribute(a)); });
      limpio(n, base, e); out.appendChild(e);
    });
    return out;
  }

  // Quita lo vacío (párrafos de &nbsp;, títulos sin texto, <br> sobrantes) y marca las filas de encabezado de las tablas
  function pulir(root) {
    root.querySelectorAll('p, h2, h3, h4, li, strong, em, u').forEach(function (e) { if (!txt(e) && !e.querySelector('img')) e.remove(); });
    root.querySelectorAll('ul, ol').forEach(function (e) { if (!e.querySelector('li')) e.remove(); });
    // <br> al principio o al final de un bloque, o repetidos
    var borde = function (s, d) { while (s && s.nodeType === 3 && !s.textContent.trim()) s = d < 0 ? s.previousSibling : s.nextSibling; return !s || s.nodeName === 'BR' && d > 0; };
    root.querySelectorAll('br').forEach(function (b) { if (borde(b.previousSibling, -1) || borde(b.nextSibling, 1)) b.remove(); });
    // texto suelto entre bloques: se envuelve en un párrafo
    Array.prototype.slice.call(root.childNodes).forEach(function (n) {
      if (n.nodeType === 3) { if (n.textContent.trim()) { var p = el('p'); n.replaceWith(p); p.appendChild(n); } else n.remove(); }
      else if (/^(STRONG|EM|U|SUP|SUB)$/.test(n.nodeName)) { var q = el('p'); n.replaceWith(q); q.appendChild(n); }
    });
    root.querySelectorAll('table').forEach(function (t) {
      var rows = t.querySelectorAll('tr'); if (!rows.length) { t.remove(); return; }
      var cells = Array.prototype.filter.call(rows[0].children, function (c) { return txt(c); });
      var bold = cells.length && rows.length > 1 && cells.every(function (c) { var b = c.querySelector('strong'); return b && txt(b) === txt(c); });
      if (bold) rows[0].className = 'cab';
    });
  }

  // Pregunta numerada: "3. ¿Dónde vives?" -> número aparte y la pregunta
  function pregunta(label, cuerpo) {
    var t = label ? txt(label) : '', m = t.match(/^(\d{1,3})\s*[.)\-–]\s*(.*)$/);
    var p = el('div', 'p'), c = el('div', 'c');
    p.appendChild(el('span', 'n')).textContent = m ? m[1] : '';
    if (cuerpo === 'linea') { var f = el('div', 'fila'); if (t) f.appendChild(el('span', 't')).textContent = m ? m[2] : t; f.appendChild(el('span', 'linea')); c.appendChild(f); }
    else { if (t) c.appendChild(el('div', 't')).textContent = m ? m[2] : t; c.appendChild(cuerpo); }
    p.appendChild(c); return p;
  }

  function campo(f, base, out) {
    var tipo = (f.className.match(/wpforms-field-([a-z-]+)/) || [])[1], label = f.querySelector(':scope > .wpforms-field-label');
    if (label) { label = label.cloneNode(true); label.querySelectorAll('.wpforms-required-label').forEach(function (x) { x.remove(); }); }
    if (tipo === 'html' || tipo === 'content') {
      var box = limpio(f, base, el('div', tipo === 'html' ? 'consigna' : 'bloque')); pulir(box);
      if (!txt(box) && !box.querySelector('img')) return;
      if (tipo === 'content') { while (box.firstChild) out.appendChild(box.firstChild); } else out.appendChild(box);
    } else if (tipo === 'radio' || tipo === 'checkbox' || tipo === 'select') {
      var ops = el('ul', 'op');
      f.querySelectorAll('li, option').forEach(function (o) { var s = txt(o); if (s && !/^(-+|select.*|seleccione.*)$/i.test(s)) ops.appendChild(el('li')).textContent = s; });
      out.appendChild(pregunta(label, ops));
    } else if (tipo === 'textarea') {
      var ls = el('div', 'lineas'); for (var i = 0; i < 3; i++) ls.appendChild(el('span', 'linea'));
      out.appendChild(pregunta(label, ls));
    } else if (label && txt(label)) {
      out.appendChild(pregunta(label, 'linea'));
    } else if (f.querySelector('input, textarea')) {
      out.appendChild(pregunta(null, 'linea'));
    }
  }

  // Recorre el contenido: los campos de formulario se convierten en preguntas; el resto se copia limpio
  function contenido(src, base, out) {
    Array.prototype.forEach.call(src.children, function (n) {
      if (n.classList.contains('wpforms-field')) { campo(n, base, out); return; }
      if (n.querySelector('.wpforms-field')) { contenido(n, base, out); return; }
      if (SKIP.test(n.tagName)) return;
      var tmp = el('div'); limpio({ childNodes: [n] }, base, tmp); pulir(tmp);
      while (tmp.firstChild) out.appendChild(tmp.firstChild);
    });
  }

  window.SC_armar = function (href) {
    var cur, sec;
    (window.CATALOG || []).forEach(function (s) { s.items.forEach(function (it) { if (it.href === href) { cur = it; sec = s; } }); });
    if (!cur) return Promise.reject(new Error('No está en el catálogo: ' + href));
    var base = new URL('../' + encodeURI(href), location.href);
    return fetch(base).then(function (r) { if (!r.ok) throw new Error(r.status + ' ' + href); return r.text(); }).then(function (html) {
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var src = doc.querySelector('.single_post_content > .thn_post_wrap:not(.wp_link_pages)');
      if (!src) throw new Error('Sin contenido: ' + href);
      var lesson = sec.kind === 'Lección', m = cur.text.match(/^(Lesson|Exercise)\s+([^:]+):\s*(.+)$/);
      document.title = m ? (lesson ? 'Lección ' : 'Ejercicio ') + m[2].trim() + ': ' + m[3].trim() : cur.text;
      document.documentElement.lang = 'es';
      var h = el('header', 'doc-h');
      var marca = el('div', 'marca', LOGO + '<span>Spanish Classes</span>'); marca.appendChild(el('span', 'nivel')).textContent = sec.level + ' · ' + (lesson ? 'Lección' : 'Ejercicio');
      h.appendChild(marca);
      if (m) h.appendChild(el('p', 'antetitulo')).textContent = (lesson ? 'Lección ' : 'Ejercicio ') + m[2].trim();
      h.appendChild(el('h1')).textContent = m ? m[3].trim() : cur.text;
      if (!lesson) h.appendChild(el('div', 'campos', '<span>Nombre</span><span>Fecha</span>'));
      var body = el('main', lesson ? 'cuerpo' : 'cuerpo ej'); contenido(src, base, body);
      // un título de sección idéntico al título del documento sobra
      var first = body.firstElementChild; if (first && /^H\d$/.test(first.tagName) && txt(first).toLowerCase() === txt(h.querySelector('h1')).toLowerCase()) first.remove();
      document.body.replaceChildren(h, body);
      // las imágenes originales son PNG enormes: se pasan a JPEG de tamaño de página para que el PDF pese poco
      var imgs = Array.prototype.map.call(document.images, function (i) {
        return i.decode().then(function () {
          var k = Math.min(1, 900 / i.naturalWidth), c = document.createElement('canvas');
          c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k);
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height);
          i.src = c.toDataURL('image/jpeg', 0.82); return i.decode();
        }).catch(function () { i.remove(); });
      });
      return Promise.all(imgs.concat(document.fonts.ready)).then(function () { return { title: (m ? (lesson ? 'Lección ' : 'Ejercicio ') + m[2].trim() + ' · ' + m[3].trim() : cur.text), level: sec.level }; });
    });
  };

  var f = new URLSearchParams(location.search).get('f');
  if (f) window.SC_armar(f).catch(function (e) { document.body.textContent = e.message; });
})();
