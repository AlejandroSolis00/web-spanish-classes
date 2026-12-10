// Genera los PDF para compartir de cada lección y ejercicio HTML: pdf/<misma ruta>.pdf
// Usa Chrome sin ventana con la plantilla de pdf/ (plantilla.html, .css, .js): solo el contenido, con diseño propio.
// Uso: node pdfs.mjs              (rehace los que faltan o cuyo original/plantilla cambió)
//      node pdfs.mjs --todo       (rehace todos)
//      node pdfs.mjs Lesson-001   (solo los que contienen ese texto en la ruta)
// Ejecutar después de python3 build.py cuando se añaden o cambian lecciones/ejercicios.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
process.chdir(path.dirname(new URL(import.meta.url).pathname));

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 8772, DBG = 9342, B = `http://127.0.0.1:${PORT}/`;
const args = process.argv.slice(2), todo = args.includes('--todo'), filtro = args.filter(a => !a.startsWith('--'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };

const catalog = JSON.parse(fs.readFileSync('catalog.json', 'utf8'));
const plantilla = Math.max(...['pdf/plantilla.html', 'pdf/plantilla.css', 'pdf/plantilla.js', 'pdf/fuentes', 'pdfs.mjs'].map(mtime));
const items = catalog.flatMap(s => s.items).filter(it => it.type === 'html')
  .filter(it => !filtro.length || filtro.some(f => it.href.includes(f)))
  .map(it => ({ ...it, out: 'pdf/' + it.href.replace(/\.html$/, '.pdf') }))
  .filter(it => todo || filtro.length || mtime(it.out) < Math.max(mtime(it.href), plantilla));
if (!items.length) { console.log('PDF al día.'); process.exit(0); }

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfs-'));
const procs = [
  spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { stdio: 'ignore' }),
  spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
];
const fin = () => { procs.forEach(p => p.kill()); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} };
process.on('exit', fin);

let tab;
for (let i = 0; i < 60 && !tab; i++) { await sleep(250); tab = await fetch(`http://127.0.0.1:${DBG}/json/new?about:blank`, { method: 'PUT' }).then(r => r.json()).catch(() => null); }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const wait = {};
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && wait[m.id]) wait[m.id](m); };
const cmd = (method, params = {}) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
const ev = async x => { const r = await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result.result.value; };
await cmd('Page.enable');
for (let i = 0; i < 40; i++) { if (await fetch(B + 'pdf/plantilla.html').then(r => r.ok).catch(() => false)) break; await sleep(250); }

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let ok = 0; const fallos = [];
for (const it of items) {
  try {
    const loaded = new Promise(r => { const prev = ws.onmessage; ws.onmessage = e => { prev(e); if (JSON.parse(e.data).method === 'Page.loadEventFired') { ws.onmessage = prev; r(); } }; });
    await cmd('Page.navigate', { url: B + 'pdf/plantilla.html' }); await loaded;
    const meta = await ev(`SC_armar(${JSON.stringify(it.href)})`);
    const pie = `<div style="width:100%;margin:0 0.75in;display:flex;justify-content:space-between;font:7.5px Helvetica,Arial,sans-serif;color:#7a829e;letter-spacing:.02em">
      <span>Spanish Classes · ${esc(meta.level)} · ${esc(meta.title)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
    const r = await cmd('Page.printToPDF', {
      paperWidth: 8.5, paperHeight: 11, marginTop: 0.62, marginBottom: 0.7, marginLeft: 0.75, marginRight: 0.75,
      printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: pie,
      generateDocumentOutline: true, generateTaggedPDF: true
    });
    if (!r.result) throw new Error(JSON.stringify(r.error));
    fs.mkdirSync(path.dirname(it.out), { recursive: true });
    fs.writeFileSync(it.out, Buffer.from(r.result.data, 'base64'));
    ok++; process.stdout.write(`\r${ok}/${items.length} ${it.out.slice(0, 90).padEnd(90)}`);
  } catch (e) { fallos.push(`${it.href}: ${e.message}`); }
}
console.log(`\n${ok} PDF generados${fallos.length ? `, ${fallos.length} con error:\n  ` + fallos.join('\n  ') : ''}`);
process.exit(fallos.length ? 1 : 0);
