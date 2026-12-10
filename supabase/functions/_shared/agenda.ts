// Utilidades compartidas por las funciones «recordatorios» (correo al alumno) y «avisos» (push al maestro).
export type Student = { id: string; name: string; email?: string; zoom?: string; archived?: boolean; noMail?: boolean };  // noMail: sin recordatorios por correo (panel de control)
export type Klass = { id: string; student: string; date: string; time: string; dur: number; status: string; series?: string; slot?: string };
export type Serie = { id: string; student: string; wd: number; time: string; dur: number; start: string; until?: string | null; skips: string[] };
export type Agenda = { students?: Student[]; classes?: Klass[]; series?: Serie[]; settings?: { tz?: string; avisoMin?: number } };

export const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const DEFAULT_TZ = "America/Guatemala";

export const json = (b: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json", ...headers } });
export const p2 = (n: number) => String(n).padStart(2, "0");

// Fecha y hora "de pared" en la zona del maestro, como minutos desde 1970 (sirve para comparar y restar)
export function wallMinutes(date: string, time: string) { const [y, m, d] = date.split("-").map(Number), [h, mi] = time.split(":").map(Number); return Date.UTC(y, m - 1, d, h, mi) / 60000; }
export function nowIn(tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export function nowSafe(tz?: string) { try { return nowIn(tz || DEFAULT_TZ); } catch { return nowIn(DEFAULT_TZ); } }
export function addDays(date: string, n: number) { const [y, m, d] = date.split("-").map(Number), t = new Date(Date.UTC(y, m - 1, d + n)); return `${t.getUTCFullYear()}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())}`; }
export const weekday = (date: string) => (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7; // 0 = lunes, como en la agenda
export const endTime = (time: string, dur: number) => { const [h, m] = time.split(":").map(Number), t = h * 60 + m + dur; return `${p2(Math.floor(t / 60) % 24)}:${p2(t % 60)}`; };
export function niceDate(date: string) { const d = new Date(date + "T12:00:00Z"); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]}`; }
export function safeUrl(u?: string) { u = (u || "").trim(); if (!u) return ""; if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = "https://" + u; return /^https?:\/\/\S+$/i.test(u) ? u : ""; }

// Clases programadas de hoy y mañana, incluidas las de series que la agenda aún no ha "materializado"
export function upcoming(a: Agenda, today: string) {
  const days = [today, addDays(today, 1)], out: Klass[] = [];
  const classes = a.classes || [], students = new Map((a.students || []).map((s) => [s.id, s]));
  for (const c of classes) if (days.includes(c.date) && c.status === "programada") out.push(c);
  for (const s of a.series || []) for (const d of days) {
    const st = students.get(s.student);
    if (!st || st.archived || weekday(d) !== s.wd || d < s.start || (s.until && d > s.until) || (s.skips || []).includes(d)) continue;
    if (classes.some((c) => c.series === s.id && c.slot === d)) continue;
    out.push({ id: `${s.id}:${d}`, student: s.student, date: d, time: s.time, dur: s.dur, status: "programada" });
  }
  return out;
}
