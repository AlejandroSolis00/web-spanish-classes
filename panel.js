/* Panel de control: qué alumnos reciben los recordatorios por correo (campo noMail de cada alumno en la agenda)
   y, para administradores, las cuentas que pueden entrar a la app (función «usuarios»). */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var db = null, accts = [], edit = null;

  // ---------- Recordatorios por correo ----------
  function students() { return (db.students || []).filter(function (s) { return !s.archived; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); }); }
  function renderMail() {
    var list = students(), withMail = list.filter(function (s) { return s.email; }), on = withMail.filter(function (s) { return !s.noMail; });
    $('mBulk').hidden = withMail.length < 2;
    $('mSum').textContent = !list.length ? '' : on.length + ' de ' + withMail.length + ' alumnos con correo reciben recordatorios.';
    $('mList').innerHTML = !list.length ? '<li class="none">Todavía no tienes alumnos. Agrégalos desde la agenda, en el botón Alumnos.</li>' : list.map(function (s) {
      var dis = !s.email, chk = s.email && !s.noMail;
      return '<li' + (dis ? ' class="off"' : '') + '><label class="cp-sw"><input type="checkbox" data-id="' + esc(s.id) + '"' + (chk ? ' checked' : '') + (dis ? ' disabled' : '') + '>' +
        '<span class="nm"><b>' + esc(s.name) + '</b><small>' + (s.email ? esc(s.email) : 'Sin correo: agrégalo en la agenda para poder avisarle') + '</small></span>' +
        '<i aria-hidden="true"></i></label></li>';
    }).join('');
  }
  function setMail(ids, on) {
    db.students.forEach(function (s) { if (ids.indexOf(s.id) >= 0) { if (on) delete s.noMail; else s.noMail = true; } });
    if (SC.save(db) === false) { $('pSync').textContent = 'El navegador no permite guardar datos.'; $('pSync').className = 'cp-sync bad'; }
    renderMail();
  }
  $('mList').addEventListener('change', function (e) { var c = e.target.closest('input[data-id]'); if (c) setMail([c.dataset.id], c.checked); });
  $('mAll').addEventListener('click', function () { setMail(students().filter(function (s) { return s.email; }).map(function (s) { return s.id; }), true); });
  $('mNone').addEventListener('click', function () { setMail(students().map(function (s) { return s.id; }), false); });
  var SYNC = { saving: 'Guardando…', saved: 'Guardado', offline: 'Sin conexión: se guardará al volver internet.', conflict: 'Los datos cambiaron en otro dispositivo. Recarga la página antes de seguir.' };
  SC.onStatus(function (st) { var e = $('pSync'); e.textContent = SYNC[st] || ''; e.className = 'cp-sync' + (st === 'offline' || st === 'conflict' ? ' bad' : st === 'saved' ? ' good' : ''); });

  // ---------- Cuentas ----------
  var fmt = function (t) { if (!t) return 'nunca'; var d = new Date(t); return d.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }); };
  function renderAccts() {
    $('uList').hidden = false; $('uNote').hidden = true; $('uNew').hidden = false;
    $('uList').innerHTML = accts.map(function (a) {
      return '<li><span class="av" aria-hidden="true">' + esc((a.nombre || a.correo).charAt(0).toUpperCase()) + '</span>' +
        '<span class="nm"><b>' + esc(a.nombre || a.correo) + (a.yo ? ' <em class="tag t-soon">Tú</em>' : '') + (a.admin ? ' <em class="tag t-done">Admin</em>' : '') + '</b>' +
        '<small>' + (a.nombre ? esc(a.correo) + ' · ' : '') + 'último acceso: ' + fmt(a.ultimo) + '</small></span>' +
        '<button type="button" class="btn btn-ghost" data-edit="' + esc(a.id) + '">Editar</button></li>';
    }).join('');
  }
  function loadAccts() {
    return SC.accounts({ accion: 'listar' }).then(function (r) { accts = r.cuentas || []; renderAccts(); }, function (e) {
      $('uList').hidden = true; $('uNew').hidden = true; $('uNote').hidden = false;
      $('uNote').textContent = e.status === 403 ? 'Solo un administrador puede ver y gestionar las cuentas.' : 'No se pudieron cargar las cuentas: ' + e.message;
    });
  }
  function openUser(a) {
    edit = a || null; disarm();
    $('uFormTitle').textContent = a ? 'Editar cuenta' : 'Nueva cuenta';
    $('uName').value = a ? a.nombre : ''; $('uEmail').value = a ? a.correo : ''; $('uPass').value = '';
    $('uPassL').textContent = a ? 'Nueva contraseña (opcional)' : 'Contraseña';
    $('uPassH').textContent = a ? 'Déjala vacía para no cambiarla. Mínimo 8 caracteres.' : 'Mínimo 8 caracteres. Compártela con la persona para que entre.';
    $('uAdmin').checked = !!(a && a.admin); $('uAdmin').disabled = !!(a && a.yo);
    $('uDel').hidden = !a || a.yo; $('uErr').hidden = true;
    $('dlgUser').showModal(); $(a ? 'uName' : 'uEmail').focus();
  }
  function fail(m) { $('uErr').textContent = m; $('uErr').hidden = false; }
  function busy(on) { ['uSave', 'uDel', 'uClose'].forEach(function (id) { $(id).disabled = on; }); }
  function run(body, done) {
    busy(true); $('uErr').hidden = true;
    SC.accounts(body).then(function () { $('dlgUser').close(); return loadAccts().then(done); }, function (e) { fail(e.message); }).then(function () { busy(false); });
  }
  $('uNew').addEventListener('click', function () { openUser(null); });
  $('uList').addEventListener('click', function (e) { var b = e.target.closest('[data-edit]'); if (b) openUser(accts.filter(function (a) { return a.id === b.dataset.edit; })[0]); });
  $('uClose').addEventListener('click', function () { $('dlgUser').close(); });
  $('fUser').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('uEmail').value.trim(), pass = $('uPass').value, name = $('uName').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { fail('Escribe un correo válido.'); $('uEmail').focus(); return; }
    if ((!edit || pass) && pass.length < 8) { fail('La contraseña debe tener al menos 8 caracteres.'); $('uPass').focus(); return; }
    var body = { accion: edit ? 'editar' : 'crear', nombre: name, admin: $('uAdmin').checked };
    if (edit) { body.id = edit.id; if (email !== edit.correo) body.correo = email; if (edit.yo) delete body.admin; } else body.correo = email;
    if (pass) body.contrasena = pass;
    run(body);
  });
  // Eliminar: el primer toque arma el botón y el segundo confirma
  var armT = null;
  function disarm() { clearTimeout(armT); $('uDel').classList.remove('arm'); $('uDel').textContent = 'Eliminar cuenta'; }
  $('uDel').addEventListener('click', function () {
    var b = $('uDel');
    if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = 'Sí, eliminar con su agenda'; armT = setTimeout(disarm, 5000); return; }
    disarm(); run({ accion: 'eliminar', id: edit.id });
  });

  // ---------- Arranque ----------
  SC.open().then(function (r) {
    if (r.state === 'login') { location.replace('index.html?next=panel.html'); return; }
    if (!r.data && r.state === 'offline') { $('pLoad').textContent = 'No hay conexión y no hay datos guardados en este navegador.'; return; }
    db = r.data || { v: 1, seq: 1, students: [], classes: [], series: [] };
    ['students', 'classes', 'series'].forEach(function (k) { db[k] = db[k] || []; });
    $('pLoad').hidden = true; $('pApp').hidden = false;
    renderMail();
    if (r.state === 'offline') { $('uNote').textContent = 'Sin conexión: las cuentas se cargan cuando vuelva internet.'; return; }
    loadAccts();
  });
})();
