import sectors from "./sectors.json" with { type: "json" };
import markets from "./markets.json" with { type: "json" };
import { search } from "./search.mjs";
import { checkMX } from "./contacts.mjs";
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
    const { term, batch = 0, market = "", lang, consent, ai, contacts, verifyLead, domainId } = await req.json().catch(() => ({}));
    if (verifyLead !== undefined) {
      if (typeof verifyLead !== "string" ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(verifyLead))
        return reply({}, 400);
      // Gmail reviews do not consume one of the user's daily company searches.
      const access = await fetch(base + "/rest/v1/rpc/outreach", {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ op: "list" }),
      });
      if (!access.ok) return reply({}, 503);
      if ((await access.json())?.enabled !== true) return reply({}, 403);
      // Resolve only the domain of an existing lead visible under the caller's RLS.
      const record = await fetch(base + "/rest/v1/leads?select=contact_email&id=eq." + verifyLead, { headers: auth });
      if (!record.ok) return reply({}, 503);
      const [lead] = await record.json();
      if (!lead) return reply({}, 404);
      const email = lead.contact_email || "";
      if (email.length > 254 || !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9.-]+$/i.test(email) ||
        email.indexOf("@") > 64) return reply({ state: "invalid" });
      const state = await checkMX(email.split("@")[1].toLowerCase());
      return reply({ state, email });
    }
    if (
      consent !== true ||
      !Number.isInteger(batch) || batch < 0 || batch > 3 ||
      typeof market !== "string" || (market !== "" && !Object.hasOwn(markets, market)) ||
      typeof term !== "string" ||
      !Object.hasOwn(sectors, term) ||
      !["en", "ar"].includes(lang)
    )
      return reply({}, 400);
    // Bind research to a portfolio row without sending its name to providers.
    if (typeof domainId !== "string" ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(domainId))
      return reply({}, 403);
    const quota = await fetch(base + "/rest/v1/rpc/reserve_domain_research", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ target: domainId }),
    });
    if (!quota.ok) {
      const fault = await quota.json().catch(() => ({}));
      return reply({}, fault?.code === "BX403" ? 403 : 503);
    }
    if ((await quota.json()) !== true) return reply({}, 429);
    const key =
      ai === true && Deno.env.get("GEMINI_FREE_ONLY") === "true"
        ? Deno.env.get("GEMINI_API_KEY")
        : undefined;
    return reply(await search({ term, lang, batch, market, country: markets[market as keyof typeof markets]?.[0] || "", contacts: contacts === true }, key));
  } catch {
    return reply({}, 503);
  }
});
