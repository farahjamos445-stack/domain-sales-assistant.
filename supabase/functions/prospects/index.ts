import sectors from "./sectors.json" with { type: "json" };
import { search } from "./search.mjs";
const allowed = [
  "https://brainixy.com",
  "https://www.brainixy.com",
  "https://brainixy.onrender.com",
];
Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (origin && !allowed.includes(origin))
    return new Response(null, { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": origin || allowed[0],
    Vary: "Origin",
    "Access-Control-Allow-Headers":
      "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "OPTIONS, POST",
    "Cache-Control": "no-store",
  };
  const reply = (obj: unknown, status = 200) =>
    Response.json(obj, { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply({}, 405);
  const Authorization = req.headers.get("Authorization") || "";
  if (!/^Bearer \S+$/.test(Authorization)) return reply({}, 401);
  const base = Deno.env.get("SUPABASE_URL");
  const auth = { Authorization, apikey: Deno.env.get("SUPABASE_ANON_KEY")! };
  try {
    const user = await fetch(base + "/auth/v1/user", { headers: auth });
    if (!user.ok || !(await user.json()).email_confirmed_at)
      return reply({}, 401);
    if (Number(req.headers.get("content-length")) > 1400) return reply({}, 413);
    const { term, lang, consent, ai } = await req.json().catch(() => ({}));
    if (
      consent !== true ||
      typeof term !== "string" ||
      !Object.hasOwn(sectors, term) ||
      !["en", "ar"].includes(lang)
    )
      return reply({}, 400);
    const quota = await fetch(base + "/rest/v1/rpc/reserve_research", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: "{}",
    });
    if (!quota.ok) return reply({}, 503);
    if ((await quota.json()) !== true) return reply({}, 429);
    const key =
      ai === true && Deno.env.get("GEMINI_FREE_ONLY") === "true"
        ? Deno.env.get("GEMINI_API_KEY")
        : undefined;
    return reply(await search({ term, lang }, key));
  } catch {
    return reply({}, 503);
  }
});
