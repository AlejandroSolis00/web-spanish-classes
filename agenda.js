/* Agenda del maestro: clases semanales por alumno, con repetición, duración variable y detección de choques.
   Los datos viven solo en este navegador (localStorage) y se pueden exportar/importar como respaldo. */
(function () {
  var root = document.getElementById('agView'); if (!root) return;
  var KEY = 'sc.agenda.v1', HPX = 48;
  var CAT = window.CATALOG || [], byHref = {}, allMat = [];
  CAT.forEach(function (sc) { sc.items.forEach(function (it, i) { var o = { it: it, sec: sc, i: i, key: (it.text + ' ' + sc.level + ' ' + sc.kind).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') }; byHref[it.href] = o; allMat.push(o); }); });
  var matUrl = function (it) { return it.type === 'pdf' ? 'ver.html?f=' + encodeURIComponent(it.href) : encodeURI(it.href); };
  var DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  var DAYS_L = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  var MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var STATUS = { programada: 'Programada', dada: 'Dada', 'cancel-alumno': 'Canceló el alumno', 'cancel-maestro': 'Canceló el maestro', descartada: 'Descartada' };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var IC_VIDEO = SVG + '<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="M15.5 10.5l6-3.5v10l-6-3.5"/></svg>';
  var IC_SEND = SVG + '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg>';
  var p2 = function (n) { return (n < 10 ? '0' : '') + n; };

  // ---------- Datos ----------
  var storageOk = true;
  function norm(d) { d.seq = d.seq || 1; d.settings = d.settings || {}; return d; }
  var TZ = (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } })();
  var sent = {};  // alumno|fecha|hora → hora de envío del recordatorio por correo
  function loadSent() { if (!SC.reminders) return; SC.reminders(addDays(today(), -14)).then(function (rs) { sent = {}; rs.forEach(function (r) { sent[r.clave] = r.enviado_en; }); if (!dialogOpen) render(); }); }
  var sentAt = function (c) { var t = sent[c.student + '|' + c.date + '|' + c.time]; if (!t) return ''; var d = new Date(t); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };
  var db = norm({ v: 1, seq: 1, students: [], classes: [], series: [] });  // se reemplaza al abrir la sesión
  function save() { storageOk = SC.save(db); $('agWarn').hidden = storageOk; }
  function uid(p) { return p + (db.seq++).toString(36) + Math.random().toString(36).slice(2, 5); }
  var student = function (id) { return db.students.filter(function (s) { return s.id === id; })[0]; };
  var cls = function (id) { return db.classes.filter(function (c) { return c.id === id; })[0]; };
  var serie = function (id) { return db.series.filter(function (s) { return s.id === id; })[0]; };

  // ---------- Fechas (cadenas AAAA-MM-DD en hora local) ----------
  function pd(s) { var a = s.split('-'); return new Date(+a[0], a[1] - 1, +a[2], 12); }
  function fd(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function addDays(s, n) { var d = pd(s); d.setDate(d.getDate() + n); return fd(d); }
  function wd(s) { return (pd(s).getDay() + 6) % 7; }
  function monday(s) { return addDays(s, -wd(s)); }
  function tm(t) { var a = t.split(':'); return +a[0] * 60 + +a[1]; }
  function ft(m) { return p2(Math.floor(m / 60)) + ':' + p2(m % 60); }
  function today() { return fd(new Date()); }
  function nowMin() { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
  function short(s) { var d = pd(s); return d.getDate() + ' ' + MONTHS[d.getMonth()]; }
  var endOf = function (c) { return tm(c.time) + c.dur; };
  var active = function (c) { return c.status === 'programada' || c.status === 'dada'; };
  var isPast = function (c) { var t = today(); return c.date < t || (c.date === t && endOf(c) <= nowMin()); };

  // ---------- Series: se materializan semana a semana ----------
  function ensureWeek(mon) {
    var changed = false;
    db.series.forEach(function (s) {
      var st = student(s.student); if (!st || st.archived) return;
      var date = addDays(mon, s.wd);
      if (date < s.start || (s.until && date > s.until) || s.skips.indexOf(date) > -1) return;
      if (db.classes.some(function (c) { return c.series === s.id && c.slot === date; })) return;
      db.classes.push({ id: uid('c'), student: s.student, date: date, time: s.time, dur: s.dur, status: 'programada', series: s.id, slot: date });
      changed = true;
    });
    return changed;
  }
  function ensureRange(from, to) {
    var changed = false, m = monday(from), end = monday(to);
    for (var i = 0; m <= end && i < 600; i++, m = addDays(m, 7)) changed = ensureWeek(m) || changed;
    if (changed) save();
  }
  function ensureAll() {
    var first = null;
    db.series.forEach(function (s) { if (!first || s.start < first) first = s.start; });
    if (first) ensureRange(first, addDays(today(), 28));
  }

  // ---------- Contacto ----------
  function waUrl(n) { var d = String(n || '').replace(/\D/g, ''); return d ? 'https://wa.me/' + d : ''; }
  // Mensaje listo para WhatsApp con el link de Zoom: al número del alumno si lo tiene; si no, WhatsApp pide elegir el contacto
  function waShare(st, z) { var d = String(st.whats || '').replace(/\D/g, ''); return 'https://wa.me/' + d + '?text=' + encodeURIComponent('Hola ' + String(st.name).trim().split(/\s+/)[0] + ', te veo más tarde. ' + z); }
  function safeUrl(u) { u = String(u || '').trim(); if (!u) return ''; if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u; return /^https?:\/\/[^\s]+$/i.test(u) ? u : ''; }

  // ---------- Choques ----------
  function clashes(c) {
    if (!active(c)) return [];
    var a = tm(c.time), b = endOf(c);
    return db.classes.filter(function (o) { return o.id !== c.id && o.date === c.date && active(o) && tm(o.time) < b && endOf(o) > a; });
  }

  // ---------- Vista ----------
  var weekStart = monday(today()), selDay = today();   // selDay: el día abierto en la vista por día (móvil)
  var dialogOpen = false;
  var inWeek = function (d) { return d >= weekStart && d <= addDays(weekStart, 6); };
  var byTime = function (x, y) { return tm(x.time) - tm(y.time); };
  var initials = function (n) { return String(n).trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join('').toUpperCase() || '?'; };

  // Lo último que se dio a un alumno y la siguiente lección o ejercicio en HTML del mismo listado
  function progress(id) {
    var l = lastMat(id), nx = null;
    if (l) for (var j = l.i + 1; j < l.sec.items.length; j++) if (l.sec.items[j].type === 'html') { nx = l.sec.items[j]; break; }
    return { last: l && l.it, next: nx };
  }
  // Clases de un día como tarjetas: hora, alumno, estado y el material (va en / sigue / de esta clase)
  function dayList(d, week) {
    var items = week.filter(function (c) { return c.date === d; }).sort(byTime);
    if (!items.length) return '<div class="ag-free"><p>Sin clases este día.</p><button type="button" class="btn btn-ghost" data-new="' + d + '">Agregar una clase</button></div>';
    var t = today(), nm = nowMin(), next = true;
    return '<ul class="ag-items">' + items.map(function (c) {
      var st = student(c.student) || { name: '(alumno eliminado)', hue: 0 }, a = tm(c.time), b = endOf(c), tag = '';
      if (c.status === 'dada') tag = '<em class="tag t-done">Dada</em>';
      else if (c.status !== 'programada') tag = '<em class="tag t-off">' + (c.status === 'descartada' ? 'Descartada' : 'Cancelada') + '</em>';
      else if (d === t && nm >= a && nm < b) tag = '<em class="tag t-now">Ahora</em>';
      else if (isPast(c)) tag = '<em class="tag t-pend">Por confirmar</em>';
      else if (d === t && next) { tag = '<em class="tag t-soon">Próxima</em>'; next = false; }
      var pr = st.id ? progress(st.id) : {}, z = c.status === 'programada' && !isPast(c) && safeUrl(st.zoom), mat = (c.material || []).map(function (h) { return byHref[h]; }).filter(Boolean), extra = '';
      if (mat.length) extra += '<span><b>Esta clase</b> ' + mat.map(function (m) { return '<a href="' + matUrl(m.it) + '">' + esc(m.it.text.split(':')[0]) + '</a>'; }).join(', ') + '</span>';
      else {
        if (pr.last) extra += '<span><b>Va en</b> <a href="' + matUrl(pr.last) + '">' + esc(pr.last.text) + '</a></span>';
        if (pr.next && c.status === 'programada') extra += '<span><b>Sigue</b> <a href="' + matUrl(pr.next) + '">' + esc(pr.next.text) + '</a></span>';
      }
      var meta = [st.level, c.dur + ' min', c.moved ? 'reagendada' : '', sentAt(c) ? 'aviso enviado ' + sentAt(c) : ''].filter(Boolean).join(' · ');
      return '<li class="ag-item st-' + c.status + (clashes(c).length ? ' clash' : '') + '" style="--h:' + st.hue + '">' +
        '<button type="button" class="ag-open" data-id="' + c.id + '" aria-label="' + esc(st.name + ', ' + c.time + ' a ' + ft(b) + ', ' + STATUS[c.status]) + '">' +
        '<span class="when"><b>' + c.time + '</b><small>' + ft(b) + '</small></span><span class="av" aria-hidden="true">' + esc(initials(st.name)) + '</span>' +
        '<span class="who"><b>' + esc(st.name) + '</b><small>' + esc(meta) + '</small></span>' + tag + '</button>' +
        (z ? '<span class="ag-cta"><a class="ag-zoom-btn" href="' + esc(z) + '" target="_blank" rel="noopener">' + IC_VIDEO + 'Zoom</a><a class="ag-wa-btn" href="' + esc(waShare(st, z)) + '" target="_blank" rel="noopener" aria-label="' + esc('Enviar el link de Zoom a ' + st.name + ' por WhatsApp') + '">' + IC_SEND + 'WhatsApp</a></span>' : '') +
        (extra ? '<div class="ag-mat">' + extra + '</div>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  // «Próximas clases» (pantallas anchas): hoy completo y, después, cada día con clases por delante
  // En móvil va debajo de la vista por día y se salta el día que ya está abierto (skip)
  function upcoming(t, skip) {
    var mn = addDays(t, 1), up = db.classes.filter(function (c) { return c.date === t || (c.date > t && c.status !== 'descartada'); }), days = [];
    up.forEach(function (c) { if (days.indexOf(c.date) < 0 && c.date !== skip) days.push(c.date); });
    if (!days.length) return '';
    days.sort();
    return '<section class="ag-hoy' + (skip ? ' ag-up-m' : '') + '"><h3>Próximas clases <small>' + up.filter(function (c) { return c.status === 'programada' && !isPast(c); }).length + ' por dar</small></h3>' + days.map(function (d) {
      var lbl = d === t ? 'Hoy, ' + DAYS_L[wd(d)].toLowerCase() : d === mn ? 'Mañana, ' + DAYS_L[wd(d)].toLowerCase() : DAYS_L[wd(d)];
      return '<div class="ag-up-day"><h4>' + lbl + ' <small>' + short(d) + (pd(d).getFullYear() !== pd(t).getFullYear() ? ' ' + pd(d).getFullYear() : '') + '</small></h4>' + dayList(d, up) + '</div>';
    }).join('') + '</section>';
  }

  function render() {
    ensureWeek(weekStart); save();
    var days = [], i;
    for (i = 0; i < 7; i++) days.push(addDays(weekStart, i));
    var a = pd(days[0]), b = pd(days[6]);
    $('agLabel').textContent = a.getDate() + (a.getMonth() === b.getMonth() ? '' : ' ' + MONTHS[a.getMonth()]) + ' – ' + b.getDate() + ' ' + MONTHS[b.getMonth()] + ' ' + b.getFullYear();
    var week = db.classes.filter(function (c) { return c.date >= days[0] && c.date <= days[6]; });
    var lo = 7 * 60, hi = 21 * 60;
    week.forEach(function (c) { lo = Math.min(lo, Math.floor(tm(c.time) / 60) * 60); hi = Math.max(hi, Math.ceil(endOf(c) / 60) * 60); });
    var t = today(), html = '';
    // Rejilla (pantallas anchas)
    html += '<div class="ag-grid" style="--hpx:' + HPX + 'px"><div class="ag-corner"></div>';
    days.forEach(function (d, k) { html += '<div class="ag-dayh' + (d === t ? ' today' : '') + '"><span>' + DAYS[k] + '</span><b>' + pd(d).getDate() + '</b></div>'; });
    html += '<div class="ag-hours" style="height:' + ((hi - lo) / 60 * HPX) + 'px">';
    for (var h = lo; h < hi; h += 60) html += '<span style="top:' + ((h - lo) / 60 * HPX) + 'px">' + ft(h) + '</span>';
    html += '</div>';
    days.forEach(function (d, k) {
      html += '<div class="ag-col' + (d === t ? ' today' : '') + '" data-date="' + d + '" data-lo="' + lo + '" style="height:' + ((hi - lo) / 60 * HPX) + 'px">';
      var dayCl = week.filter(function (c) { return c.date === d; }).sort(function (x, y) { return tm(x.time) - tm(y.time); }), lane = {}, n = {}, grp = [], gEnd = 0;
      dayCl.forEach(function (c) {  // clases que se solapan se reparten en columnas lado a lado
        if (grp.length && tm(c.time) >= gEnd) { grp.forEach(function (g) { n[g.id] = grp.reduce(function (m, o) { return Math.max(m, lane[o.id] + 1); }, 1); }); grp = []; gEnd = 0; }
        var used = grp.filter(function (o) { return endOf(o) > tm(c.time); }).map(function (o) { return lane[o.id]; }), k2 = 0;
        while (used.indexOf(k2) > -1) k2++;
        lane[c.id] = k2; grp.push(c); gEnd = Math.max(gEnd, endOf(c));
      });
      grp.forEach(function (g) { n[g.id] = grp.reduce(function (m, o) { return Math.max(m, lane[o.id] + 1); }, 1); });
      dayCl.forEach(function (c) {
        var st = student(c.student) || { name: '(alumno eliminado)', hue: 0 };
        var top = (tm(c.time) - lo) / 60 * HPX, ht = Math.max(c.dur / 60 * HPX, 26);
        html += '<button type="button" class="cls st-' + c.status + (clashes(c).length ? ' clash' : '') + (c.status === 'programada' && isPast(c) ? ' pend' : '') + '" data-id="' + c.id + '" style="top:' + top + 'px;height:' + ht + 'px;left:calc(' + lane[c.id] + ' * 100% / ' + n[c.id] + ' + 3px);width:calc(100% / ' + n[c.id] + ' - 6px);--h:' + st.hue + '">' +
          '<b>' + esc(st.name) + '</b><span>' + (c.moved ? '↪ ' : '') + c.time + '–' + ft(endOf(c)) + (c.status === 'dada' ? ' ✓' : '') + (c.notes || (c.material && c.material.length) ? ' ✎' : '') + (sentAt(c) ? ' ✉' : '') + '</span></button>';
      });
      if (d === t) { var nm = nowMin(); if (nm >= lo && nm <= hi) html += '<i class="ag-now" style="top:' + ((nm - lo) / 60 * HPX) + 'px"></i>'; }
      html += '</div>';
    });
    html += '</div>';
    // Vista por día (móvil): tira de la semana + las clases del día elegido
    if (!inWeek(selDay)) selDay = addDays(weekStart, wd(selDay));
    html += '<div class="ag-mobile"><div class="ag-strip" role="tablist" aria-label="Días de la semana">';
    days.forEach(function (d, k) {
      var on = week.filter(function (c) { return c.date === d && c.status !== 'descartada'; }).sort(byTime);
      html += '<button type="button" role="tab" class="ag-sday' + (d === t ? ' today' : '') + '" data-day="' + d + '" aria-selected="' + (d === selDay) + '" aria-label="' + DAYS_L[k] + ' ' + short(d) + ': ' + (on.length ? on.length + (on.length === 1 ? ' clase' : ' clases') : 'sin clases') + '">' +
        '<span>' + DAYS[k] + '</span><b>' + pd(d).getDate() + '</b><i class="ag-dots">' + on.slice(0, 3).map(function (c) { return '<i style="--h:' + (student(c.student) || { hue: 0 }).hue + '"></i>'; }).join('') + '</i></button>';
    });
    html += '</div><section class="ag-dayview" aria-live="polite"><h3>' + (selDay === t ? 'Hoy, ' + DAYS_L[wd(selDay)].toLowerCase() : DAYS_L[wd(selDay)]) + ' <small>' + short(selDay) + '</small></h3>' + dayList(selDay, week) + '</section>' + upcoming(t, selDay) + '</div>';
    // Pantallas anchas: «Próximas clases» con el material de cada alumno, sobre la rejilla
    // va encima de la navegación de semana: la navegación queda pegada a la rejilla que controla
    $('agHoy').innerHTML = upcoming(t);
    root.innerHTML = html;
    if (!db.students.length) root.insertAdjacentHTML('afterbegin', '<div class="ag-empty"><p>Empieza agregando a tus alumnos; después podrás programar sus clases.</p><button type="button" class="btn btn-primary" data-students>Agregar alumnos</button></div>');
    renderPending();
  }

  function renderPending() {
    var p = db.classes.filter(function (c) { return c.status === 'programada' && isPast(c); }).sort(function (x, y) { return (x.date + x.time) < (y.date + y.time) ? -1 : 1; });
    var box = $('agPending'); box.hidden = !p.length; if (!p.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<h2>Por confirmar <small>' + p.length + (p.length === 1 ? ' clase ya pasó' : ' clases ya pasaron') + '</small></h2><ul>' + p.map(function (c) {
      var st = student(c.student) || { name: '(alumno eliminado)' };
      return '<li><span><b>' + esc(st.name) + '</b> · ' + DAYS[wd(c.date)] + ' ' + short(c.date) + ', ' + c.time + '</span><span class="acts">' +
        '<button type="button" class="btn btn-primary" data-set="' + c.id + '" data-st="dada">Se dio</button>' +
        '<button type="button" class="btn btn-ghost" data-set="' + c.id + '" data-st="cancel-alumno">Canceló el alumno</button>' +
        '<button type="button" class="btn btn-ghost" data-set="' + c.id + '" data-st="cancel-maestro">Cancelé yo</button></span></li>';
    }).join('') + '</ul>';
  }

  // ---------- Diálogo de clase ----------
  var dc = $('dlgClass'), editing = null, forceSave = false, delArm = null, mode = 'edit';
  var weekClasses = function (c) { var m = monday(c.date), e = addDays(m, 6); return db.classes.filter(function (o) { return o.student === c.student && o.status === 'programada' && o.date >= m && o.date <= e; }); };
  function fillStudents(sel) {
    var opts = db.students.filter(function (s) { return !s.archived || s.id === sel; });
    $('cStudent').innerHTML = opts.map(function (s) { return '<option value="' + s.id + '"' + (s.id === sel ? ' selected' : '') + '>' + esc(s.name) + (s.archived ? ' (archivado)' : '') + '</option>'; }).join('');
  }
  function toggleRep() { $('cUntilW').hidden = !$('cRep').checked; }
  function openClass(c, date, time) {
    if (!db.students.some(function (s) { return !s.archived; }) && !c) { openStudents(); return; }
    editing = c || null; forceSave = false; mode = 'edit'; resetDel();
    $('clsTitle').textContent = c ? 'Editar clase' : 'Nueva clase';
    fillStudents(c ? c.student : (db.students.filter(function (s) { return !s.archived; })[0] || {}).id);
    $('cDate').value = c ? c.date : date || today();
    $('cTime').value = c ? c.time : time || '16:00';
    $('cDur').value = c ? c.dur : 60;
    $('cStatus').value = c ? c.status : 'programada';
    $('cStatusW').hidden = !c;
    $('cRepW').hidden = !!(c && c.series) || !!c; $('cRep').checked = false; $('cUntil').value = ''; toggleRep();
    var isSer = !!(c && c.series && serie(c.series));
    $('cScopeW').hidden = !isSer; document.querySelector('input[name=cScope][value=one]').checked = true;
    $('cDel').hidden = !c; $('cDelF').hidden = !isSer;
    $('cStudentW').hidden = false; $('cInfo').hidden = true;
    $('cNotesW').hidden = !c; $('cNotes').value = c && c.notes || ''; matSel = (c && c.material || []).filter(function (h) { return byHref[h]; }); $('cMatQ').value = ''; $('cMatRes').hidden = true; renderMat();
    var zs = c && student(c.student), zu = zs && safeUrl(zs.zoom), sa = c && sentAt(c); $('cZoom').hidden = !zu && !sa;
    $('cZoom').innerHTML = (zu ? '<a class="btn btn-ghost" href="' + esc(zu) + '" target="_blank" rel="noopener" aria-label="Abrir la reunión de Zoom">' + IC_VIDEO + 'Abrir Zoom</a><a class="btn btn-ghost btn-wa" href="' + esc(waShare(zs, zu)) + '" target="_blank" rel="noopener" aria-label="Enviar el link de Zoom por WhatsApp">' + IC_SEND + 'Link por WhatsApp</a>' : '') + (sa ? '<span class="sent">✉ Recordatorio enviado a ' + esc(zs.email || 'el alumno') + ' a las ' + sa + '</span>' : '');
    var wk = c ? weekClasses(c) : [];
    $('cResched').hidden = !c || c.status === 'dada';
    $('cDisc').hidden = !c || c.status !== 'programada';
    $('cDiscW').hidden = !(c && c.status === 'programada' && wk.length > 1); $('cDiscW').textContent = 'Descartar las ' + wk.length + ' de esta semana';
    $('cMore').hidden = !c || ($('cResched').hidden && $('cDisc').hidden);
    $('cDel').textContent = isSer ? 'Eliminar solo esta' : 'Eliminar';
    $('cWarn').hidden = true; $('cSave').textContent = 'Guardar';
    dialogOpen = true; dc.showModal();
  }
  var matSel = [];
  function renderMat() {
    $('cMat').innerHTML = matSel.map(function (h, i) {
      var m = byHref[h]; if (!m) return '';
      return '<li><a href="' + matUrl(m.it) + '" target="_blank" rel="noopener">' + esc(m.it.text) + '</a><button type="button" data-rm="' + i + '" aria-label="Quitar ' + esc(m.it.text) + '">×</button></li>';
    }).join('');
  }
  function searchMat() {
    var q = $('cMatQ').value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().split(/\s+/).filter(Boolean), box = $('cMatRes');
    if (!q.length) { box.hidden = true; return; }
    var res = allMat.filter(function (m) { return matSel.indexOf(m.it.href) < 0 && q.every(function (w) { return m.key.indexOf(w) > -1; }); }).sort(function (a, b) { return (a.sec.kind === 'Lección' ? 0 : 1) - (b.sec.kind === 'Lección' ? 0 : 1); }).slice(0, 8);
    box.innerHTML = res.length ? res.map(function (m) { return '<li><button type="button" data-add="' + esc(m.it.href) + '"><span class="k">' + (m.sec.kind === 'Lección' ? 'Lección' : 'Ejercicio') + '</span>' + esc(m.it.text) + '<small>' + esc(m.sec.level) + '</small></button></li>'; }).join('') : '<li class="none">Sin resultados.</li>';
    box.hidden = false;
  }
  $('cMatQ').addEventListener('input', searchMat);
  $('cMatQ').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); var b = $('cMatRes').querySelector('[data-add]'); if (b) b.click(); } });
  $('cMatRes').addEventListener('click', function (e) { var b = e.target.closest('[data-add]'); if (!b) return; matSel.push(b.dataset.add); $('cMatQ').value = ''; $('cMatRes').hidden = true; renderMat(); $('cMatQ').focus(); });
  $('cMat').addEventListener('click', function (e) { var b = e.target.closest('[data-rm]'); if (!b) return; matSel.splice(+b.dataset.rm, 1); renderMat(); });
  function resetDel() { clearTimeout(delArm && delArm.t); delArm = null; $('cDel').classList.remove('arm'); $('cDelF').classList.remove('arm'); if (editing) { $('cDel').textContent = editing.series ? 'Eliminar solo esta' : 'Eliminar'; $('cDelF').textContent = 'Eliminar esta y las siguientes'; } }
  ['cDate', 'cTime', 'cDur', 'cStudent'].forEach(function (id) { $(id).addEventListener('input', function () { forceSave = false; $('cWarn').hidden = true; $('cSave').textContent = 'Guardar'; }); });
  $('cRep').addEventListener('change', toggleRep);
  $('cResched').addEventListener('click', function () {
    mode = 'resched'; var c = editing;
    ['cStudentW', 'cStatusW', 'cZoom', 'cRepW', 'cScopeW', 'cMore', 'cDel', 'cDelF', 'cNotesW'].forEach(function (id) { $(id).hidden = true; });
    $('clsTitle').textContent = 'Reagendar clase';
    $('cInfo').textContent = (student(c.student) || { name: '' }).name + ' — ahora: ' + DAYS_L[wd(c.date)] + ' ' + short(c.date) + ', ' + c.time + '–' + ft(endOf(c)) + '. Elige el nuevo día y hora; solo cambia esta clase.';
    $('cInfo').hidden = false; $('cSave').textContent = 'Reagendar'; $('cDate').focus();
  });
  $('cDisc').addEventListener('click', function () { editing.status = 'descartada'; save(); dc.close(); });
  $('cDiscW').addEventListener('click', function () { weekClasses(editing).forEach(function (o) { o.status = 'descartada'; }); save(); dc.close(); });
  dc.addEventListener('close', function () { dialogOpen = false; render(); });
  $('cCancel').addEventListener('click', function () { dc.close(); });

  function formClass() {
    var date = $('cDate').value, time = $('cTime').value, dur = parseInt($('cDur').value, 10);
    if (!$('cStudent').value || !date || !time || !(dur >= 15 && dur <= 300)) return null;
    if (mode === 'resched') return { student: editing.student, date: date, time: time, dur: dur, status: editing.status, forceOne: true, notes: editing.notes, material: editing.material };
    return { student: $('cStudent').value, date: date, time: time, dur: dur, status: $('cStatus').value, notes: $('cNotes').value.trim(), material: matSel.slice() };
  }
  $('fClass').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = formClass();
    if (!f) { warn('Revisa el alumno, la fecha, la hora y la duración (entre 15 y 300 minutos).'); return; }
    var probe = { id: editing ? editing.id : '_new', date: f.date, time: f.time, dur: f.dur, status: editing ? f.status : 'programada' };
    var cl = clashes(probe);
    if (cl.length && !forceSave) {
      forceSave = true;
      warn('Choca con ' + cl.map(function (o) { return (student(o.student) || { name: '?' }).name + ' (' + o.time + '–' + ft(endOf(o)) + ')'; }).join(', ') + '.');
      $('cSave').textContent = 'Guardar de todos modos'; return;
    }
    if (editing) saveEdit(f); else saveNew(f);
    save(); dc.close();
  });
  function warn(msg) { var w = $('cWarn'); w.textContent = msg; w.hidden = false; }
  function saveNew(f) {
    if ($('cRep').checked) {
      var s = { id: uid('s'), student: f.student, wd: wd(f.date), time: f.time, dur: f.dur, start: f.date, until: $('cUntil').value || null, skips: [] };
      db.series.push(s); ensureRange(f.date, addDays(today(), 28) > f.date ? addDays(today(), 28) : f.date);
    } else db.classes.push({ id: uid('c'), student: f.student, date: f.date, time: f.time, dur: f.dur, status: 'programada' });
    weekStart = monday(f.date); selDay = f.date;
  }
  function saveEdit(f) {
    var c = editing, s = c.series && serie(c.series), scope = f.forceOne ? 'one' : document.querySelector('input[name=cScope]:checked').value;
    if (s && scope === 'following') {
      var old = { until: s.until, skips: s.skips.slice() };
      db.classes = db.classes.filter(function (o) { return !(o.series === s.id && o.slot >= c.slot && o.status === 'programada'); });
      s.until = addDays(c.slot, -1);
      var ns = { id: uid('s'), student: f.student, wd: wd(f.date), time: f.time, dur: f.dur, start: f.date, until: old.until, skips: wd(f.date) === s.wd ? old.skips.filter(function (d) { return d >= c.slot; }) : [] };
      db.series.push(ns);
      ensureRange(f.date, addDays(today(), 28) > f.date ? addDays(today(), 28) : f.date);
      var nc = db.classes.filter(function (o) { return o.series === ns.id && o.slot === f.date; })[0];
      if (nc) { nc.status = f.status; nc.notes = f.notes; nc.material = f.material; }
    } else {
      if (c.date !== f.date || c.time !== f.time) { if (!c.moved) c.moved = { date: c.date, time: c.time }; else if (c.moved.date === f.date && c.moved.time === f.time) delete c.moved; }
      c.notes = f.notes; c.material = f.material;
      c.student = f.student; c.date = f.date; c.time = f.time; c.dur = f.dur; c.status = f.status; }
    weekStart = monday(f.date); selDay = f.date;
  }
  function arm(btn, key, label) {
    if (delArm && delArm.key === key) return true;
    resetDel(); btn.textContent = label; btn.classList.add('arm');
    delArm = { key: key, t: setTimeout(resetDel, 4000) }; return false;
  }
  $('cDel').addEventListener('click', function () {
    if (!arm($('cDel'), 'one', '¿Seguro? Clic para eliminar')) return;
    var c = editing;
    if (c.series && serie(c.series)) serie(c.series).skips.push(c.slot);
    db.classes = db.classes.filter(function (o) { return o.id !== c.id; }); save(); dc.close();
  });
  $('cDelF').addEventListener('click', function () {
    if (!arm($('cDelF'), 'fol', '¿Seguro? Clic para eliminar')) return;
    var c = editing, s = serie(c.series);
    db.classes = db.classes.filter(function (o) { return !(o.series === s.id && o.slot >= c.slot && o.status === 'programada'); });
    s.until = addDays(c.slot, -1); save(); dc.close();
  });

  // ---------- Diálogo de alumnos ----------
  var ds = $('dlgStud'), editStud = null;
  // Dos vistas: la lista (lo esencial de cada alumno) y el formulario para agregar o editar uno
  function studView(form) { $('sListV').hidden = form; $('fStud').hidden = !form; ds.scrollTop = 0; }
  function openStudents() { dialogOpen = true; renderStud(); if (db.students.length) studView(false); else studForm(null); if (!ds.open) ds.showModal(); }
  function lastMat(id) {
    var cs = db.classes.filter(function (c) { return c.student === id && c.status === 'dada' && c.material && c.material.length; }).sort(function (a, b) { return (a.date + a.time) < (b.date + b.time) ? 1 : -1; });
    if (!cs.length) return null;
    var ms = cs[0].material.map(function (h) { return byHref[h]; }).filter(Boolean);
    return ms.filter(function (m) { return m.sec.kind === 'Lección'; }).pop() || ms[ms.length - 1] || null;
  }
  function studRow(s) {
    var n = db.classes.filter(function (c) { return c.student === s.id && c.status === 'dada'; }).length, lm = lastMat(s.id);
    var sub = [s.level, lm ? 'va en ' + lm.it.text.split(':')[0] : n ? n + (n === 1 ? ' clase dada' : ' clases dadas') : 'sin clases aún'].filter(Boolean).join(' · ');
    return '<li><button type="button" class="srow' + (s.archived ? ' arch' : '') + '" data-edit="' + s.id + '" style="--h:' + s.hue + '"><span class="av" aria-hidden="true">' + esc(initials(s.name)) + '</span>' +
      '<span class="nm"><b>' + esc(s.name) + '</b><small>' + esc(sub) + '</small></span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></li>';
  }
  function renderStud() {
    var byName = function (a, b) { return a.name.localeCompare(b.name, 'es'); };
    var act = db.students.filter(function (s) { return !s.archived; }).sort(byName), arch = db.students.filter(function (s) { return s.archived; }).sort(byName);
    $('sCount').textContent = act.length ? act.length + (act.length === 1 ? ' activo' : ' activos') : '';
    $('sList').innerHTML = act.length ? act.map(studRow).join('') : '<li class="none">Aún no hay alumnos activos.</li>';
    $('sArchW').innerHTML = arch.length ? '<details class="sarch"><summary>Archivados (' + arch.length + ')</summary><ul class="slist">' + arch.map(studRow).join('') + '</ul></details>' : '';
  }
  function studForm(s) {
    editStud = s || null;
    var lv = s && s.level || '', sel = $('sLevel');  // un nivel que ya no está en la lista se conserva
    if (lv && ![].some.call(sel.options, function (o) { return o.value === lv; })) sel.add(new Option(lv, lv));
    $('sName').value = s ? s.name : ''; sel.value = lv; $('sEmail').value = s && s.email || ''; $('sWhats').value = s && s.whats || ''; $('sZoom').value = s && s.zoom || '';
    $('sErr').hidden = true; $('sFormTitle').textContent = s ? 'Editar alumno' : 'Nuevo alumno';
    $('sMore').hidden = !s; resetArch();
    $('sBack').textContent = db.students.length ? 'Volver' : 'Cerrar';
    studView(true);
    if (!s && window.matchMedia('(hover: hover)').matches) $('sName').focus();
  }
  var archArm = null;
  function resetArch() { clearTimeout(archArm); archArm = null; var b = $('sArch'); b.classList.remove('arm', 'danger'); b.textContent = editStud && editStud.archived ? 'Reactivar alumno' : 'Archivar alumno'; }
  $('sArch').addEventListener('click', function () {
    var st = editStud, b = this; if (!st) return;
    if (!st.archived && !archArm) { b.textContent = '¿Seguro? Se quitan sus clases futuras'; b.classList.add('danger', 'arm'); archArm = setTimeout(resetArch, 4000); return; }
    st.archived = !st.archived;
    if (st.archived) db.classes = db.classes.filter(function (c) { return !(c.student === st.id && c.status === 'programada' && !isPast(c)); });
    save(); renderStud(); studView(false);
  });
  function onStudList(e) { var b = e.target.closest('[data-edit]'); if (b) studForm(student(b.dataset.edit)); }
  $('sList').addEventListener('click', onStudList); $('sArchW').addEventListener('click', onStudList);
  $('sAdd').addEventListener('click', function () { studForm(null); });
  $('sBack').addEventListener('click', function () { if (db.students.length) { renderStud(); studView(false); } else ds.close(); });
  $('fStud').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('sName').value.trim(); if (!name) { $('sErr').textContent = 'Escribe el nombre del alumno.'; $('sErr').hidden = false; $('sName').focus(); return; }
    var email = $('sEmail').value.trim(), whats = $('sWhats').value.trim(), zoom = $('sZoom').value.trim(), err = $('sErr');
    if (email && !$('sEmail').checkValidity()) { err.textContent = 'El correo no parece válido.'; err.hidden = false; $('sEmail').focus(); return; }
    if (whats && waUrl(whats).length < 21) { err.textContent = 'Escribe el WhatsApp con código de país, por ejemplo +52 55 1234 5678.'; err.hidden = false; $('sWhats').focus(); return; }
    if (zoom && !safeUrl(zoom)) { err.textContent = 'El link de la reunión no parece válido (debe ser https://…).'; err.hidden = false; $('sZoom').focus(); return; }
    var st = editStud;
    if (st) { st.name = name; st.level = $('sLevel').value; }
    else { st = { id: uid('a'), name: name, level: $('sLevel').value, hue: (db.students.length * 47 + 205) % 360, archived: false }; db.students.push(st); }
    st.email = email; st.whats = whats; st.zoom = zoom ? safeUrl(zoom) : '';
    save(); renderStud(); studView(false);
  });
  $('sClose').addEventListener('click', function () { ds.close(); });
  ds.addEventListener('close', function () { dialogOpen = false; render(); });

  // ---------- Interacción general ----------
  function onView(e) {
    var b = e.target.closest('[data-id]');
    if (b) { openClass(cls(b.dataset.id)); return; }
    var dy = e.target.closest('[data-day]');
    if (dy) { selDay = dy.dataset.day; render(); var sel = root.querySelector('[data-day="' + selDay + '"]'); if (sel) sel.focus(); return; }
    if (e.target.closest('[data-students]')) { openStudents(); return; }
    var n = e.target.closest('[data-new]');
    if (n) { openClass(null, n.dataset.new); return; }
    var col = e.target.closest('.ag-col');
    if (col) {
      var y = e.clientY - col.getBoundingClientRect().top, m = Math.floor((+col.dataset.lo + y / HPX * 60) / 15) * 15;
      openClass(null, col.dataset.date, ft(Math.max(0, Math.min(m, 23 * 60 + 45))));
    }
  }
  root.addEventListener('click', onView); $('agHoy').addEventListener('click', onView);
  $('agPending').addEventListener('click', function (e) {
    var b = e.target.closest('[data-set]'); if (!b) return;
    cls(b.dataset.set).status = b.dataset.st; save(); render();
  });
  $('agPrev').addEventListener('click', function () { weekStart = addDays(weekStart, -7); selDay = addDays(selDay, -7); render(); });
  $('agNext').addEventListener('click', function () { weekStart = addDays(weekStart, 7); selDay = addDays(selDay, 7); render(); });
  $('agToday').addEventListener('click', function () { weekStart = monday(today()); selDay = today(); render(); });
  $('agNew').addEventListener('click', function () { openClass(null, inWeek(selDay) ? selDay : weekStart); });
  // Deslizar sobre las clases del día cambia de día (como en el calendario del teléfono)
  var touch = null;
  root.addEventListener('touchstart', function (e) { touch = e.target.closest('.ag-dayview') && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  root.addEventListener('touchend', function (e) {
    if (!touch) return; var p = e.changedTouches[0], dx = p.clientX - touch.x, dy = p.clientY - touch.y; touch = null;
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * .6) return;
    selDay = addDays(selDay, dx < 0 ? 1 : -1); if (!inWeek(selDay)) weekStart = monday(selDay);
    render(); var v = root.querySelector('.ag-dayview'); if (v) v.classList.add(dx < 0 ? 'from-r' : 'from-l');
  }, { passive: true });
  $('agStudents').addEventListener('click', openStudents);
  document.addEventListener('keydown', function (e) {
    if (dialogOpen || e.target.closest('input, select, textarea') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest('.ag-strip') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault(); selDay = addDays(selDay, e.key === 'ArrowLeft' ? -1 : 1); if (!inWeek(selDay)) weekStart = monday(selDay);
      render(); var f = root.querySelector('[data-day="' + selDay + '"]'); if (f) f.focus(); return;
    }
    if (e.key === 'ArrowLeft') $('agPrev').click(); else if (e.key === 'ArrowRight') $('agNext').click();
  });
  setInterval(function () { if (!dialogOpen) render(); }, 60000);
  setInterval(loadSent, 10 * 60000);

  // ---------- Avisos push (pwa.js + función «avisos») ----------
  var dav = $('dlgAvisos'), AV_DEFAULT = 15;  // window.SC_PWA llega con pwa.js, que se carga después
  var AV_MSG = {
    'on': 'Activados en este dispositivo.',
    'off': 'Desactivados en este dispositivo.',
    'denied': 'Este dispositivo bloqueó las notificaciones. Actívalas en Ajustes → Notificaciones → Clases (o en los permisos del navegador) y vuelve a intentarlo.',
    'unsupported': 'Este navegador no puede recibir avisos. En iPhone usa la app instalada (iOS 16.4 o posterior); en computadora, Chrome, Edge, Firefox o Safari.',
    'ios-install': 'Primero instala la app en la pantalla de inicio.'
  };
  function avMin() { var v = db.settings.avisoMin; return v == null ? AV_DEFAULT : v; }
  function avErr(t) { $('avErr').textContent = t || ''; $('avErr').hidden = !t; }
  function avRender() {
    if (!window.SC_PWA) return Promise.resolve();
    return SC_PWA.state().then(function (st) {
      $('avState').textContent = AV_MSG[st] || ''; $('avState').className = 'av-state ' + st;
      $('avIOS').hidden = st !== 'ios-install';
      $('avOn').hidden = st !== 'off'; $('avOff').hidden = $('avTest').hidden = st !== 'on';
      $('agAvisosDot').hidden = !(st === 'on' && avMin() > 0);
    });
  }
  function avBusy(b, on, label) { b.disabled = on; if (label) b.textContent = label; }
  $('agAvisos').addEventListener('click', function () { dialogOpen = true; avErr(''); $('avMin').value = String(avMin()); avRender(); dav.showModal(); });
  $('avClose').addEventListener('click', function () { dav.close(); });
  dav.addEventListener('close', function () { dialogOpen = false; render(); });
  $('avMin').addEventListener('change', function () { db.settings.avisoMin = +this.value; save(); avRender(); });
  $('avOn').addEventListener('click', function () {
    var b = this; avErr(''); avBusy(b, true, 'Activando…');
    SC_PWA.enable().then(function () { avErr(''); }, function (e) {
      var m = e && e.message;
      avErr(m === 'denied' ? '' : m === 'dismissed' ? 'No se dio permiso. Vuelve a tocar «Activar» y elige «Permitir».' : 'No se pudo activar: revisa la conexión e inténtalo otra vez.');
    }).then(function () { avBusy(b, false, 'Activar en este dispositivo'); return avRender(); });
  });
  $('avOff').addEventListener('click', function () {
    var b = this; avErr(''); avBusy(b, true);
    SC_PWA.disable().catch(function () { avErr('No se pudo desactivar del todo: revisa la conexión.'); }).then(function () { avBusy(b, false); return avRender(); });
  });
  $('avTest').addEventListener('click', function () {
    var b = this; avErr(''); avBusy(b, true, 'Enviando…');
    SC_PWA.test().then(function (r) {
      if (!r || !r.enviados) avErr('No llegó a ningún dispositivo' + (r && r.errores && r.errores.length ? ': ' + r.errores[0] : '.') + ' Desactiva y vuelve a activar.');
    }, function () { avErr('No se pudo enviar la prueba: revisa la conexión.'); }).then(function () { avBusy(b, false, 'Enviar prueba'); });
  });
  // Al tocar un aviso: agenda.html?clase=alumno|fecha|hora abre esa clase
  function openFromLink() {
    var k = new URLSearchParams(location.search).get('clase'); if (!k) return;
    history.replaceState(null, '', location.pathname);
    var p = k.split('|'), c = db.classes.filter(function (o) { return o.student === p[0] && o.date === p[1] && o.time === p[2]; })[0];
    if (!c) return;
    weekStart = monday(c.date); selDay = c.date; render(); openClass(c);
  }

  // ---------- Sesión y sincronización ----------
  var SYNC = { saving: 'Guardando…', saved: 'Guardado en la nube', offline: 'Sin conexión: guardado solo en este navegador; se enviará al volver internet', conflict: 'Los datos cambiaron en otro dispositivo. Recarga la página antes de seguir.' };
  SC.onStatus(function (st) { var e = $('agSync'); e.textContent = SYNC[st] || ''; e.className = st; if (st === 'conflict') e.insertAdjacentHTML('beforeend', ' <button type="button" class="btn btn-ghost" onclick="location.reload()">Recargar</button>'); });
  function show(which) { $('agLoad').hidden = which !== 'load'; $('agLogin').hidden = which !== 'login'; $('agApp').hidden = $('agActs').hidden = which !== 'app'; }
  function start(r) {
    db = norm(r.data || { v: 1, seq: 1, students: [], classes: [], series: [] });
    if (TZ && db.settings.tz !== TZ) { db.settings.tz = TZ; save(); }  // el servidor usa esta zona para avisar 4 h antes
    show('app'); ensureAll(); render(); loadSent(); avRender(); openFromLink();
    if (r.state === 'offline') $('agSync').textContent = SYNC.offline, $('agSync').className = 'offline';
    else if (r.migrated) { $('agSync').textContent = 'Se subieron a la nube los datos que tenías en este navegador.'; $('agSync').className = 'saved'; }
    else if (r.conflict) { $('agSync').textContent = 'Había cambios sin subir en este navegador, pero la nube tenía datos más nuevos: se usaron los de la nube.'; $('agSync').className = 'conflict'; }
  }
  function boot() {
    show('load');
    SC.open().then(function (r) {
      if (r.state === 'login') { show('login'); return; }
      if (r.state === 'offline' && !r.data) { show('login'); $('lErr').textContent = 'No hay conexión y no hay datos guardados en este navegador.'; $('lErr').hidden = false; return; }
      start(r);
    });
  }
  $('fLogin').addEventListener('submit', function (e) {
    e.preventDefault(); $('lErr').hidden = true; var b = $('lBtn'); b.disabled = true; b.textContent = 'Entrando…';
    SC.signIn($('lEmail').value.trim(), $('lPass').value).then(function () { $('lPass').value = ''; boot(); }).catch(function () {
      $('lErr').textContent = 'Correo o contraseña incorrectos, o no hay conexión.'; $('lErr').hidden = false;
    }).then(function () { b.disabled = false; b.textContent = 'Entrar'; });
  });
  boot();
})();
