// Cuentas de la app, para el panel de control: listar, crear, editar y eliminar.
// Solo responde a quien inició sesión y está en public.admins (supabase/panel.sql).
// Despliegue:  supabase functions deploy usuarios --no-verify-jwt   (la sesión se comprueba aquí dentro)
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { json } from "../_shared/agenda.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type Body = { accion?: string; id?: string; correo?: string; contrasena?: string; nombre?: string; admin?: boolean };

function traducir(m: string) {
  if (/already (been )?registered|already exists/i.test(m)) return "Ya existe una cuenta con ese correo.";
  if (/password/i.test(m)) return "La contraseña no es válida: usa al menos 8 caracteres.";
  if (/email/i.test(m)) return "El correo no es válido.";
  return m;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const r = (b: unknown, s = 200) => json(b, s, CORS);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = token ? await db.auth.getUser(token) : { data: { user: null } };
  const me = u?.user;
  if (!me) return r({ error: "Inicia sesión de nuevo." }, 401);
  const { data: adm } = await db.from("admins").select("user_id").eq("user_id", me.id).maybeSingle();
  if (!adm) return r({ error: "Solo un administrador puede gestionar las cuentas." }, 403);

  const b = (await req.json().catch(() => ({}))) as Body;
  const nombre = typeof b.nombre === "string" ? b.nombre.trim().slice(0, 60) : undefined;
  const correo = typeof b.correo === "string" ? b.correo.trim().toLowerCase() : undefined;
  const pass = typeof b.contrasena === "string" ? b.contrasena : undefined;
  if (correo !== undefined && !EMAIL.test(correo)) return r({ error: "El correo no es válido." }, 400);
  if (pass && pass.length < 8) return r({ error: "La contraseña debe tener al menos 8 caracteres." }, 400);
  const setAdmin = async (id: string, on: boolean) => {
    const q = on ? await db.from("admins").upsert({ user_id: id }) : await db.from("admins").delete().eq("user_id", id);
    if (q.error) throw new Error(q.error.message);
  };

  try {
    switch (b.accion) {
      case "listar": {
        const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
        if (error) throw error;
        const { data: admins } = await db.from("admins").select("user_id");
        const set = new Set((admins || []).map((a) => a.user_id));
        const cuentas = data.users.map((x) => ({
          id: x.id, correo: x.email || "", nombre: (x.user_metadata?.nombre as string) || "",
          admin: set.has(x.id), yo: x.id === me.id, creada: x.created_at, ultimo: x.last_sign_in_at || null,
        })).sort((a, z) => Number(z.yo) - Number(a.yo) || a.correo.localeCompare(z.correo));
        return r({ cuentas });
      }
      case "crear": {
        if (!correo || !pass) return r({ error: "Escribe el correo y una contraseña." }, 400);
        const { data, error } = await db.auth.admin.createUser({ email: correo, password: pass, email_confirm: true, user_metadata: { nombre: nombre || "" } });
        if (error) throw error;
        if (b.admin) await setAdmin(data.user.id, true);
        return r({ ok: true, id: data.user.id });
      }
      case "editar": {
        if (!b.id) return r({ error: "Falta la cuenta." }, 400);
        if (b.id === me.id && b.admin === false) return r({ error: "No puedes quitarte a ti mismo el permiso de administrador." }, 400);
        const attrs: { email?: string; password?: string; email_confirm?: boolean; user_metadata?: Record<string, string> } = {};
        if (correo) { attrs.email = correo; attrs.email_confirm = true; }
        if (pass) attrs.password = pass;
        if (nombre !== undefined) attrs.user_metadata = { nombre };
        if (Object.keys(attrs).length) { const { error } = await db.auth.admin.updateUserById(b.id, attrs); if (error) throw error; }
        if (typeof b.admin === "boolean") await setAdmin(b.id, b.admin);
        return r({ ok: true });
      }
      case "eliminar": {
        if (!b.id) return r({ error: "Falta la cuenta." }, 400);
        if (b.id === me.id) return r({ error: "No puedes eliminar tu propia cuenta." }, 400);
        const { error } = await db.auth.admin.deleteUser(b.id);   // su agenda, preferencias y avisos se borran en cascada
        if (error) throw error;
        return r({ ok: true });
      }
      default: return r({ error: "Acción desconocida." }, 400);
    }
  } catch (e) {
    return r({ error: traducir((e as Error).message || String(e)) }, 400);
  }
});
