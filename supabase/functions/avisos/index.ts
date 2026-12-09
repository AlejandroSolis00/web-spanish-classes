// Avisos push al maestro: cada 5 minutos (pg_cron, ver supabase/avisos.sql) revisa la agenda de cada maestro con
// dispositivos suscritos y, si una clase empieza dentro de los minutos elegidos en la agenda (settings.avisoMin,
// 15 por omisión; 0 = sin avisos), envía una notificación a todos sus dispositivos. Nunca repite el mismo aviso.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY   la misma clave pública que está en pwa.js
//   VAPID_PRIVATE_KEY  su clave privada
//   VAPID_SUBJECT      mailto:tu-correo@…  (Apple lo exige válido)
//   CRON_SECRET        el mismo de «recordatorios»
// Llamadas:
//   cron:    POST con cabecera x-cron-secret  (?dry=1 solo lista lo que enviaría)
//   prueba:  POST {"prueba":true} con la sesión del maestro (botón «Enviar prueba» de la agenda)
// Desplegar sin verificación de JWT en la pasarela (la función comprueba el secreto o la sesión):
//   supabase functions deploy avisos --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";
import { type Agenda, json, wallMinutes, nowSafe, endTime, upcoming } from "../_shared/agenda.ts";

const DEFAULT_MIN = 15;
// Solo se envía a servicios push conocidos (Apple, Google, Mozilla, Microsoft)
const PUSH_HOST = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)(:\d+)?\//i;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };

type Sub = { endpoint: string; user_id: string; p256dh: string; auth: string; fallos: number };
type Payload = { title: string; body: string; url: string; tag: string; ts: number };
// deno-lint-ignore no-explicit-any
type Db = ReturnType<typeof createClient<any>>;

// Envía a todos los dispositivos; borra los que el servicio da por caducados. Devuelve cuántos lo recibieron.
async function sendAll(db: Db, subs: Sub[], p: Payload, ttl: number, errors: string[]) {
  let ok = 0;
  await Promise.all(subs.map(async (s) => {
    if (!PUSH_HOST.test(s.endpoint)) { await db.from("push_subs").delete().eq("endpoint", s.endpoint); return; }
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(p), { TTL: ttl, urgency: "high" });
      ok++;
      if (s.fallos) await db.from("push_subs").update({ fallos: 0 }).eq("endpoint", s.endpoint);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode, body = (e as { body?: string }).body || (e as Error).message;
      if (code === 404 || code === 410) await db.from("push_subs").delete().eq("endpoint", s.endpoint);
      else await db.from("push_subs").update({ fallos: (s.fallos || 0) + 1 }).eq("endpoint", s.endpoint);
      errors.push(`${new URL(s.endpoint).host} ${code || ""} ${String(body).slice(0, 160)}`.trim());
    }
  }));
  return ok;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY"), subject = Deno.env.get("VAPID_SUBJECT");
  if (!pub || !priv || !subject) return json({ error: "faltan VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY o VAPID_SUBJECT" }, 500, CORS);
  webpush.setVapidDetails(subject, pub, priv);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const secret = Deno.env.get("CRON_SECRET"), errors: string[] = [];

  // ---------- Prueba desde la agenda (con la sesión del maestro) ----------
  if (!secret || req.headers.get("x-cron-secret") !== secret) {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = token ? await db.auth.getUser(token) : { data: { user: null } };
    if (!u?.user) return json({ error: "no autorizado" }, 401, CORS);
    const body = await req.json().catch(() => ({}));
    if (!body?.prueba) return json({ error: "nada que hacer" }, 400, CORS);
    const { data: subs, error } = await db.from("push_subs").select("endpoint,user_id,p256dh,auth,fallos").eq("user_id", u.user.id);
    if (error) return json({ error: error.message }, 500, CORS);
    if (!subs?.length) return json({ enviados: 0, dispositivos: 0, errores: ["no hay dispositivos suscritos"] }, 200, CORS);
    const n = await sendAll(db, subs as Sub[], { title: "Notificación de prueba", body: "Así te avisaré antes de cada clase.", url: "agenda.html", tag: "prueba", ts: Date.now() }, 300, errors);
    return json({ enviados: n, dispositivos: subs.length, errores: errors }, 200, CORS);
  }

  // ---------- Ciclo del cron ----------
  const dry = new URL(req.url).searchParams.has("dry");
  const { data: allSubs, error: e1 } = await db.from("push_subs").select("endpoint,user_id,p256dh,auth,fallos");
  if (e1) return json({ error: e1.message }, 500);
  const byUser = new Map<string, Sub[]>();
  for (const s of (allSubs || []) as Sub[]) byUser.set(s.user_id, [...(byUser.get(s.user_id) || []), s]);
  if (!byUser.size) return json({ enviados: [], pendientes: [], errores: [] });

  const { data: rows, error: e2 } = await db.from("agenda").select("user_id,data").in("user_id", [...byUser.keys()]);
  if (e2) return json({ error: e2.message }, 500);

  const result = { enviados: [] as string[], pendientes: [] as string[], errores: errors };
  for (const row of rows || []) {
    const a = (row.data || {}) as Agenda, lead = Number(a.settings?.avisoMin ?? DEFAULT_MIN);
    if (!(lead > 0)) continue;
    const now = nowSafe(a.settings?.tz), nowM = wallMinutes(now.date, now.time), students = new Map((a.students || []).map((s) => [s.id, s]));
    for (const c of upcoming(a, now.date)) {
      const st = students.get(c.student), left = wallMinutes(c.date, c.time) - nowM;
      if (!st || st.archived || left <= 0 || left > lead) continue;
      const key = `${c.student}|${c.date}|${c.time}`, label = `${st.name} ${c.date} ${c.time}`;
      if (dry) { result.pendientes.push(label); continue; }
      // Se reserva el aviso antes de enviar: si ya existía, otro ciclo lo envió
      const ins = await db.from("avisos_push").insert({ user_id: row.user_id, clave: key }).select("id");
      if (ins.error) { if (ins.error.code !== "23505") errors.push(`${label}: ${ins.error.message}`); continue; }
      const p: Payload = {
        title: `Clase con ${st.name} en ${left} min`,
        body: `${c.date === now.date ? "Hoy" : "Mañana"} de ${c.time} a ${endTime(c.time, c.dur)}.${st.zoom ? " Toca para abrirla y entrar a Zoom." : ""}`,
        url: `agenda.html?clase=${encodeURIComponent(key)}`, tag: key, ts: Date.now(),
      };
      // Caduca al empezar la clase: un aviso que llega tarde ya no sirve
      const n = await sendAll(db, byUser.get(row.user_id)!, p, Math.max(60, left * 60), errors);
      if (n) result.enviados.push(label);
      else await db.from("avisos_push").delete().eq("id", ins.data![0].id);   // nadie lo recibió: se reintenta en el próximo ciclo
    }
  }
  return json(result);
});
