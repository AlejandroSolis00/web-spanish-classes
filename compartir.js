/* Botón «Compartir» de lecciones y ejercicios: comparte el archivo PDF (WhatsApp, correo, Archivos...).
   Si la página es HTML se comparte su PDF hecho con pdfs.mjs (pdf/<ruta>.pdf); si ya es un PDF, ese mismo archivo.
   Donde el navegador no puede compartir archivos (p. ej. Firefox de escritorio), el botón descarga el PDF.
   En computadora (ratón) se añade además «Descargar PDF», porque ahí el menú de compartir no guarda archivos.
   Uso: SC_compartir(url del PDF, nombre del archivo, 'lección' | 'ejercicio') -> fragmento con el botón (o los dos) para la barra. */
(function () {
  var BAJAR = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7.5 10.5 12 15l4.5-4.5"/><path d="M5 17v1.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V17"/></svg>';
  var ICONO = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5"/><path d="M5 12v6.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V12"/></svg>';
  var puede = (function () {
    try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [new File(['%PDF'], 'x.pdf', { type: 'application/pdf' })] })); } catch (e) { return false; }
  })();

  window.SC_compartir = function (url, nombre, que) {
    nombre = nombre.replace(/\s*:\s*/g, ' - ').replace(/[\\/?*"<>|]+/g, '').trim() + '.pdf';
    var b = document.createElement('button'), archivo = null, pidiendo = null;
    b.type = 'button'; b.className = 'lm-pdf lm-share';
    var etiqueta = function (t) { b.innerHTML = ICONO + '<span class="lm-long">' + t + '</span>'; };
    etiqueta(puede ? 'Compartir' : 'Descargar PDF');
    if (!puede) b.innerHTML = BAJAR + '<span class="lm-long">Descargar </span><span>PDF</span>';
    b.title = puede ? 'Compartir esta ' + que + ' en PDF' : 'Descargar esta ' + que + ' en PDF';
    b.setAttribute('aria-label', b.title);

    var bajar = function () {
      return pidiendo || (pidiendo = fetch(url).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      }).then(function (bl) { archivo = new File([bl], nombre, { type: 'application/pdf' }); return archivo; })
        .catch(function (e) { pidiendo = null; throw e; }));
    };
    // Se descarga antes de tocar el botón: el iPhone solo deja compartir justo después del toque
    if (puede) {
      var pronto = function () { bajar().catch(function () {}); };
      if ('requestIdleCallback' in window) requestIdleCallback(pronto, { timeout: 3000 }); else setTimeout(pronto, 1200);
    }

    var compartir = function () {
      navigator.share({ files: [archivo] }).then(function () { etiqueta('Compartir'); }, function (e) {
        // el permiso del toque caducó mientras se descargaba: el siguiente toque ya comparte al instante
        if (e && e.name === 'NotAllowedError') etiqueta('Toca para compartir');
        else etiqueta('Compartir');
      });
    };
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!puede) {
        var a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
        return;
      }
      if (archivo) { compartir(); return; }
      etiqueta('Preparando…'); b.disabled = true;
      bajar().then(function () { b.disabled = false; compartir(); }, function () {
        b.disabled = false; etiqueta('Sin conexión');
        setTimeout(function () { etiqueta('Compartir'); }, 2500);
      });
    });
    var out = document.createDocumentFragment();
    if (puede && matchMedia('(pointer: fine)').matches) {
      var d = document.createElement('a'); d.className = 'lm-pdf'; d.href = url; d.download = nombre;
      d.title = 'Descargar esta ' + que + ' en PDF'; d.setAttribute('aria-label', d.title);
      d.innerHTML = BAJAR + '<span class="lm-long">PDF</span>';
      out.appendChild(d);
    }
    out.appendChild(b);
    return out;
  };
})();
