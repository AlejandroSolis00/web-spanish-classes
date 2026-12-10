// Recordatorios por correo: cada 10 minutos (pg_cron) revisa la agenda de cada maestro y,
// a cada alumno con clase programada dentro de las próximas 4 horas (salvo los desmarcados en el panel), le envía un correo
// desde el Gmail del maestro con la hora y su link de Zoom. Nunca envía dos veces el mismo aviso.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   GMAIL_USER          la dirección @gmail.com que envía
//   GMAIL_APP_PASSWORD  contraseña de aplicación de Google (16 letras)
//   CRON_SECRET         clave compartida con el job de pg_cron (la misma que está en Vault)
// Parámetros opcionales: ?dry=1 (solo lista lo que enviaría)  ·  ?prueba=1 (envía un correo de ejemplo a GMAIL_USER)
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.16";
import { type Klass, type Student, type Agenda, json, wallMinutes, nowIn, nowSafe, endTime, niceDate, safeUrl, upcoming } from "../_shared/agenda.ts";

const HOURS_BEFORE = 4;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function message(st: Student, c: Klass, teacher: string, today: string) {
  const zoom = safeUrl(st.zoom), first = st.name.trim().split(/\s+/)[0], when = `${niceDate(c.date)}, de ${c.time} a ${endTime(c.time, c.dur)}`;
  const day = c.date === today ? "hoy" : "mañana", subject = `Recordatorio: clase de español ${day} a las ${c.time}`;
  const text = `Hola ${first}:\n\nTe recuerdo que ${day} tenemos clase de español.\n\n${when[0].toUpperCase() + when.slice(1)}.\n` +
    (zoom ? `\nEntra a la reunión aquí:\n${zoom}\n` : "") + `\nSi no puedes asistir, avísame con tiempo, por favor.\n\n¡Nos vemos!`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1b2340;max-width:520px">
<p>Hola ${esc(first)}:</p><p>Te recuerdo que ${day} tenemos clase de español.</p>
<p style="background:#eef2fd;border-radius:10px;padding:12px 16px;margin:16px 0"><b>${esc(when[0].toUpperCase() + when.slice(1))}</b></p>
${zoom ? `<p><a href="${esc(zoom)}" style="display:inline-block;background:#2547d0;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px">Entrar a la clase en Zoom</a></p><p style="font-size:13px;color:#5b6380">O copia este enlace: ${esc(zoom)}</p>` : ""}
<p>Si no puedes asistir, avísame con tiempo, por favor.</p><p>¡Nos vemos!</p></div>`;
  return { from: { name: "Clases de español", address: teacher }, to: st.email!, replyTo: teacher, subject, text, html };
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "no autorizado" }, 401);
  const user = Deno.env.get("GMAIL_USER"), pass = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "");
  if (!user || !pass) return json({ error: "faltan GMAIL_USER o GMAIL_APP_PASSWORD" }, 500);
  const url = new URL(req.url), dry = url.searchParams.has("dry");
  const mail = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });

  if (url.searchParams.has("prueba")) {
    const nt = nowIn("UTC"), demo = { id: "demo", name: "Prueba", email: user, zoom: "https://zoom.us/j/1234567890" };
    await mail.sendMail(message(demo, { id: "demo", student: "demo", date: nt.date, time: "16:00", dur: 60, status: "programada" }, user, nt.date));
    return json({ ok: true, enviado_a: user });
  }

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: rows, error } = await db.from("agenda").select("user_id,data");
  if (error) return json({ error: error.message }, 500);

  const result: { enviados: string[]; pendientes: string[]; errores: string[] } = { enviados: [], pendientes: [], errores: [] };
  for (const row of rows || []) {
    const a = (row.data || {}) as Agenda, now = nowSafe(a.settings?.tz);
    const nowM = wallMinutes(now.date, now.time), students = new Map((a.students || []).map((s) => [s.id, s]));
    for (const c of upcoming(a, now.date)) {
      const st = students.get(c.student), left = wallMinutes(c.date, c.time) - nowM;
      if (!st || st.archived || st.noMail || !st.email || left <= 0 || left > HOURS_BEFORE * 60) continue;
      const key = `${c.student}|${c.date}|${c.time}`, label = `${st.name} ${c.date} ${c.time}`;
      if (dry) { result.pendientes.push(label); continue; }
      // Se reserva el aviso antes de enviar: si ya existía, otro ciclo lo envió
      const ins = await db.from("recordatorios").insert({ user_id: row.user_id, clave: key, alumno: st.name, correo: st.email, clase_fecha: c.date, clase_hora: c.time }).select("id");
      if (ins.error) { if (ins.error.code !== "23505") result.errores.push(`${label}: ${ins.error.message}`); continue; }
      try { await mail.sendMail(message(st, c, user, now.date)); result.enviados.push(label); }
      catch (e) { await db.from("recordatorios").delete().eq("id", ins.data![0].id); result.errores.push(`${label}: ${(e as Error).message}`); }
    }
  }
  return json(result);
});
