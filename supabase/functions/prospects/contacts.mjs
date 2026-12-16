// Only research public organization records. No recipient probes or guessed addresses.
const roles = [
  "partnerships", "partnership", "business", "bizdev", "bd", "marketing", "commercial", "alliances", "growth",
  "hello", "contact", "contacts", "info", "enquiries", "inquiries", "sales",
];
const label = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const agent = "Brainixy/1.0 (https://brainixy.com)";
const root = (host) => host.replace(/^www\./, "");
const validHost = (host) => host.length <= 253 && label.test(host) &&
  !/(^|\.)(localhost|local|internal|arpa|invalid|example|test|onion|lan|home|corp|alt|nip\.io|sslip\.io|example\.(com|org|net))$/.test(host);
function publicUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
        !validHost(root(url.hostname)) || (base && root(url.hostname) !== root(new URL(base).hostname)) ||
        url.href.length > 500) return null;
    url.hash = "";
    url.search = "";
    return url;
  } catch { return null; }
}
async function read(url, limit, signal, accept) {
  const response = await fetch(url, {
    redirect: "manual", signal,
    headers: { Accept: accept, "User-Agent": agent },
  });
  const redirect = response.headers.get("location");
  if (!response.ok || !response.body ||
      (accept === "text/html" && !/text\/html|application\/xhtml/i.test(response.headers.get("content-type") || ""))) {
    await response.body?.cancel();
    if (response.status >= 300 && response.status < 400 && redirect) return { redirect };
    throw Error("unavailable");
  }
  const decoder = new TextDecoder();
  let text = "", total = 0;
  for await (const bytes of response.body) {
    total += bytes.length;
    if (total > limit) throw Error("size");
    text += decoder.decode(bytes, { stream: true });
  }
  return { text: text + decoder.decode() };
}
async function dns(host, type, signal) {
  if (!validHost(host)) throw Error("host");
  for (const server of ["https://dns.google/resolve", "https://cloudflare-dns.com/dns-query"]) {
    try {
      const { text } = await read(server + "?name=" + host + "&type=" + type, 48000,
        AbortSignal.any([signal, AbortSignal.timeout(2300)]), "application/dns-json");
      const result = JSON.parse(text);
      if (result.Status === 3) return [];
      if (result.Status !== 0 || result.TC) continue;
      const code = { MX: 15, A: 1, AAAA: 28 }[type];
      return (result.Answer || []).filter((a) => a.type === code).map((a) => a.data);
    } catch { if (signal.aborted) break; }
  }
  throw Error("dns");
}
export async function checkMX(host, signal = AbortSignal.timeout(5000)) {
  if (!validHost(host)) return "invalid";
  try {
    const mx = await dns(host, "MX", signal);
    if (mx.some((r) => /^0\s+\.$/.test(r))) return "invalid";
    return mx.some((s) => {
      const m = /^(\d{1,5})\s+([\w.-]+?)\.?$/.exec(s);
      return m && Number(m[1]) <= 65535 && validHost(m[2].toLowerCase());
    }) ? "mx" : "invalid";
  } catch { return "unavailable"; }
}
// Reject private, loopback, reserved and mixed public/private DNS answers.
export function routable(ip) {
  if (ip.includes(":")) return /^[23][a-f\d]{3}:/i.test(ip) &&
    !/^2(?:001:(?:0*:|0?db8:|0?1\d:)|002:)/i.test(ip) && !ip.includes(".");
  const parts = ip.split(".").map(Number);
  const [a,b,c] = parts;
  return parts.length === 4 && parts.every((v) => Number.isInteger(v) && v >= 0 && v <= 255) &&
    a > 0 && a < 224 && ![10,127].includes(a) &&
    !(a === 100 && b >= 64 && b < 128) && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b < 32) && !(a === 192 && [0,88,168].includes(b)) &&
    !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113);
}
async function page(url, signal) {
  for (let hop = 0; hop <= 2 && url; hop++) {
    const addresses = (await Promise.all(["A","AAAA"].map((t) => dns(url.hostname, t, signal)))).flat();
    if (!addresses.length || !addresses.every(routable)) throw Error("host");
    const result = await read(url.href, 1650000, signal, "text/html");
    if (!result.redirect) return { url, ...parseContacts(result.text, url) };
    url = publicUrl(result.redirect, url.href);
  }
  throw Error("redirect");
}
function decode(text) {
  return text.replace(/&(?:#0*64|#x0*40|commat);/gi, "@")
    .replace(/&(?:#0*46|#x0*2e|period);/gi, ".").replace(/&amp;/gi, "&");
}
export function parseContacts(html, url) {
  const host = root(url.hostname);
  const visible = html.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi," ");
  const found = new Set(), links = new Set();
  const add = (value) => {
    const parts = value.toLowerCase().split("@");
    if (parts.length === 2 && parts[1] === host && roles.includes(parts[0]) &&
        value.length <= 254) found.add(parts[0]);
  };
  for (const tag of visible.matchAll(/<a\s[^<>]{1,3000}>/gi)) {
    const raw = tag[0].match(/\shref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'<>]+))/i);
    if (!raw) continue;
    const href = decode(raw[1] || raw[2] || raw[3]).trim();
    if (/^mailto:/i.test(href)) {
      try { add(decodeURIComponent(href.slice(7).split("?")[0])); } catch {}
    } else {
      const link = publicUrl(href, url.href);
      if (link && link.href !== url.href && /\/(contact(-?us)?|get-in-touch|contacts|contact-sales)(\.html?|\.php|\.aspx)?\/?$/i.test(link.pathname))
        links.add(link.href);
    }
  }
  const text = decode(visible.replace(/<[^<>]*>/g, " "));
  for (const m of text.matchAll(/(?:^|[\s(<>:,;])([a-z]{2,20}@[a-z\d.-]{3,253})(?=$|[\s<>),;:!?])/gi))
    add(m[1].replace(/\.$/, ""));
  const role = roles.find((name) => found.has(name));
  return { email: role ? role + "@" + host : null, next: [...links][0] };
}
async function wikidataWebsite(qid, signal) {
  if (!/^Q[1-9]\d{0,11}$/.test(qid)) return null;
  const api = "https://www.wikidata.org/w/rest.php/wikibase/v1/entities/items/";
  const { text } = await read(api + qid + "/statements?property=P856", 240000, signal, "application/json");
  const claims = (JSON.parse(text).P856 || []).filter((s) => s.rank !== "deprecated" &&
    !s.qualifiers?.some((q) => q.property?.id === "P582"));
  const urls = claims.map((s) => {
    const value = s.value?.content;
    if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return null;
    return publicUrl(value.replace(/^http:/i, "https:"));
  }).filter(Boolean);
  return urls.find((u) => u.pathname === "/") || urls[0];
}
async function inspect(item, signal) {
  // Both identifiers originate from server-side sources, never a request URL.
  const url = item.directory ? publicUrl(item.url) : await wikidataWebsite(item.qid, signal);
  if (!url) return { state: "unknown" };
  const website = url.origin + "/";
  try {
    let current = await page(url, signal);
    if (!current.email && current.next) current = await page(new URL(current.next), signal);
    if (!current.email) return { state: "missing", website };
    const state = await checkMX(root(url.hostname), signal);
    return { state, website, source: current.url.href, ...(state === "mx" ? { email: current.email } : {}) };
  } catch { return { state: "unavailable", website }; }
}
export async function enrich(items) {
  const deadline = AbortSignal.timeout(19000);
  const pending = items.filter((r) => r.directory || r.qid)
    .sort((a,b) => Number(!!b.directory) - Number(!!a.directory)).slice(0, 30);
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (pending.length && !deadline.aborted) {
      const item = pending.shift();
      const signal = AbortSignal.any([deadline, AbortSignal.timeout(7000)]);
      item.contact = await inspect(item, signal).catch(() => ({ state: "unavailable" }));
    }
  }));
  const seen = new Set();
  return items.filter((r) => {
    const email = r.contact?.email;
    if (!email) return true;
    if (seen.has(email)) return false;
    seen.add(email);
    return true;
  });
}
