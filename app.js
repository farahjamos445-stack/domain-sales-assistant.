"use strict";
function hasPrice(s, domain) {
  if (domain && domainPattern.test(domain)) s = s.split(domain).join(" ");
  return /[\p{Sc}]|\b(?:usd|jod|eur|aed|sar|gbp|dollars?|price|pricing|cost|euros?|pounds?|amount)\b|سعر|ثمن|تكلفة|مبلغ|دولار|ريال|دينار|يورو|درهم|(?:^|[^\p{L}\p{N}])\p{N}+(?![\p{L}\p{N}])/iu.test(
    s,
  );
}
// Derive evidence locally, independently of public-sector and AI queries.
function matchingWords(item, domain) {
  const stem = domain.toLowerCase().split(".")[0].replaceAll("-", "");
  const source = [item.company, item.detail, item.fit].join(" ").toLowerCase();
  const ignored = new Set("the and inc ltd company group llc for could page domain name use used with your this dedicated".split(" "));
  const terms = new Set(source.match(/[a-z]{3,}/g) || []);
  for (const root of ["pay","solar","bank","cloud","shop","health","travel","tech","card","wallet","link","home","media","learn","food","green","store","hotel","care","market","energy","mobile","crypto","smart"]) {
    if ([...terms].some(w => w.startsWith(root))) terms.add(root);
  }
  return [...terms].filter(w => !ignored.has(w) && stem.includes(w))
    .sort((a,b) => b.length-a.length)
    .filter((w,i,all) => !all.slice(0,i).some(longer => longer.includes(w))).slice(0,3);
}
function rankLocal(items, domain) {
  const scored = items.map(item => ({
    item, score: matchingWords(item, domain).reduce((n, w) => n+w.length, 0),
  }));
  return scored.sort((a,b) => b.score-a.score).map(x => x.item);
}
function freshBatch(previous, incoming) {
  const companies = new Set(), emails = new Set();
  const unique = r => {
    const name = r.company.toLowerCase().replace(/\s/g, "");
    const email = r.contact?.email?.toLowerCase();
    if (!name || companies.has(name) || (email && emails.has(email))) return false;
    companies.add(name);
    if (email) emails.add(email);
    return true;
  };
  previous.forEach(unique);
  return incoming.filter(unique);
}
// Keep the connected sender's company correspondence independent of the UI.
function draftLanguage(uiLanguage, mailbox) {
  return mailbox.enabled ? "en" : uiLanguage;
}
function offer(d, l, lang, follow = false) {
  const name = d.name,
    company = l.company.replace(/[\r\n]+/g, " ").trim(),
    fit = (l.fit || "").replace(/[\r\n]+/g, " ").trim();
  const title = follow ? "Following up on " + name : name + " for " + company;
  const copy =
    lang === "ar"
      ? `الموضوع: ${follow ? "متابعة بشأن" : "فرصة امتلاك"} ${name}

فريق ${company} المحترم،

${follow ? "أتابع معكم بخصوص" : "أود أن أعرض عليكم"} الدومين ${name}. ${fit}
هل يناسبكم أن نناقش إمكانية نقل ملكيته إلى ${company}؟

مع التحية،
Brainixy`
      : `Subject: ${title.length <= 180 ? title : "Domain acquisition inquiry"}

Hello ${company} team,

${follow ? "I’m following up on my offer to sell" : "I’m reaching out to offer"} ${name}${follow ? "." : " for sale."}${fit && !/\p{Script=Arabic}/u.test(fit) ? " " + fit : ""}

${follow ? "Is the domain of interest to your team? If not, I’ll leave it here." : "Would you be open to discussing a transfer of the domain to " + company + "?"}

Best regards,
Brainixy`;
  return copy.trim();
}
const domainPattern = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
function safeUrl(value) {
  try {
    let url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function localDateKey(date) {
  return new Date(+date - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
function activitySeries(records, days, now = new Date()) {
  const values = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(now);
    date.setDate(date.getDate() - i);
    values.set(localDateKey(date), 0);
  }
  for (const row of records) {
    const date = new Date(row.created_at);
    if (!Number.isFinite(+date)) continue;
    const key = localDateKey(date);
    if (values.has(key)) values.set(key, values.get(key) + 1);
  }
  return Array.from(values, ([date, count]) => ({ date, count }));
}
function detectSector(text, sectors) {
  const normalized = text
    .toLowerCase()
    .replace(/[ً-ٟ]/g, "")
    .replace(/[إأآ]/g, "ا");
  const aliases = {
    "Solar energy": ["solar", "شمس"],
    "Real estate": ["realty", "property", "عقار"],
    "Artificial intelligence": ["ذكاء اصطناعي", "الذكاء الاصطناعي"],
    Technology: ["tech", "تقنية", "تكنولوجيا"],
    Ecommerce: ["متجر", "shop"],
    Travel: ["سفر", "trips"],
    Coffee: ["قهوة", "cafe"],
    Education: ["تعليم", "learn"],
    Health: ["صحة", "medical"],
    Finance: ["تمويل"],
    "Digital marketing": ["تسويق رقمي"],
    Software: ["برمجيات"],
    "Cloud computing": ["cloud", "سحابة"],
    Fashion: ["ازياء"],
  };
  const matches = Object.entries(sectors)
    .flatMap(([en, ar]) =>
      [en.toLowerCase(), ar, ...(aliases[en] || [])].map((word) => [
        word.replace(/[إأآ]/g, "ا"),
        en,
      ]),
    )
    .sort((a, b) => b[0].length - a[0].length);
  const found = matches.find(([word]) => normalized.includes(word))?.[1];
  if (found) return found;
  if (sectors.Payments && /^pay[a-z0-9-]*\.[a-z]/.test(normalized))
    return "Payments";
  return "";
}

// A transparent naming checklist. No price prediction or provider request.
function nameReport(value, sectors) {
  const name = value.trim().toLowerCase();
  if (!domainPattern.test(name) || name.length > 253) return null;
  const stem = name.split(".")[0];
  const short = stem.length <= 10;
  const digits = /\d/.test(stem), dash = stem.includes("-");
  return {name, stem, short, digits, dash, sector:detectSector(name,sectors),
    registry:/^[^.]+\.(com|net)$/.test(name), checks:Number(short)+Number(!digits)+Number(!dash)};
}
function generateNames(value, extension, round = 0) {
  const stem = value.trim().toLowerCase().split(".")[0].replace(/[ -]+/g,"");
  if (!/^[a-z]{2,30}$/.test(stem) || !["com","net"].includes(extension)) return [];
  const before = ["try","go","my","use","get","join","meet","hey","hello"];
  const after = ["nest","link","flow","pilot","wave","base","port","path","bridge","loop","peak","rise","kit","lane","wise","spot","deck","grid"];
  const names = [];
  for (let i=round*3; i<round*3+3; i++) {
    names.push(before[i]+stem, stem+after[2*i], stem+after[2*i+1]);
  }
  return [...new Set(names)].map(s => s+"."+extension);
}
async function registration(name) {
  if (!nameReport(name,{})?.registry) return "unknown";
  try {
    const ext = name.split(".")[1];
    const res = await fetch("https://rdap.verisign.com/"+ext+"/v1/domain/"+name,{
      credentials:"omit", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(8000)
    });
    // Verisign returns an empty RDAP response for some missing domains.
    if (res.status === 404 && /^application\/rdap\+json/i.test(res.headers.get("content-type") || "")) return "absent";
    const record = await res.json();
    if (res.status === 404 && record.errorCode === 404) return "absent";
    if (res.ok && record.objectClassName === "domain" && record.ldhName?.toLowerCase() === name)
      return "registered";
  } catch {}
  return "unknown";
}

function salePage(domain, language) {
  const url = safeUrl(domain.purchase_url);
  if (domain.status !== "available" || !domainPattern.test(domain.name) ||
      !url?.startsWith("https://")) return "";
  const host = new URL(url).hostname;
  const arabic = language === "ar";
  const name = esc(domain.name);
  return `<!doctype html>
<html lang="${arabic ? "ar" : "en"}" dir="${arabic ? "rtl" : "ltr"}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${name} · ${arabic ? "دومين للبيع" : "Domain for sale"}</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(ellipse at 50% 0,#33275d,transparent 62%),#090d21;color:#fff;font:17px/1.8 system-ui,sans-serif;padding:5vw}
main{width:min(880px,100%);min-width:0;text-align:center;background:#151932ea;border:1px solid #44436c;padding:clamp(28px,7vw,82px) 6%;border-radius:32px;overflow-wrap:anywhere}
h1{font-size:clamp(28px,6vw,66px);letter-spacing:-.035em;line-height:1.25;margin:24px 0}
strong{color:#79e9d6}a{display:inline-block;color:white;background:#6847dc;border-radius:14px;text-decoration:none;font-weight:bold;padding:14px 30px;margin:16px 0}
a:hover,a:focus{background:#7656ef;outline:2px solid #bca9ff}p,small{color:#c0cae9}small{display:block}
</style></head><body><main>
<strong>${arabic ? "دومين متاح للبيع" : "Domain for sale"}</strong>
<h1 dir="ltr">${name}</h1>
<p>${arabic ? "هل يناسب هذا الاسم مشروعك؟ اطّلع على تفاصيل الشراء في صفحة العرض." : "Could this be the name for your next project? Visit the listing to review purchase details."}</p>
<a rel="noreferrer" href="${esc(url)}">${arabic ? "عرض تفاصيل الشراء" : "View purchase details"}</a>
<small>${arabic ? "ستنتقل إلى" : "Continue to"} <bdi>${esc(host)}</bdi></small>
</main></body></html>`;
}

function hasPaidAccess(access, now = Date.now()) {
  return ["monthly", "quarterly"].includes(access?.plan) &&
    Date.parse(access.ends_at) > now;
}

function cooldownSeconds(until, now = Date.now()) {
  return Number.isFinite(until)
    ? Math.min(60, Math.max(0, Math.ceil((until - now) / 1000)))
    : 0;
}
if (typeof module !== "undefined")
  module.exports = {
    salePage, nameReport, generateNames, registration, hasPaidAccess,
    cooldownSeconds,
    activitySeries,
    detectSector,
    rankLocal, matchingWords, freshBatch,
    draftLanguage,
    offer,
    hasPrice,
    domainPattern,
    safeUrl,
    esc,
  };
if (typeof document !== "undefined") {
  const queryParams = new URLSearchParams(location.search);
  const oauthReturn = queryParams.has("state") && (queryParams.has("code") || queryParams.has("error")) ? queryParams : null;
  const paymentReturn = queryParams.get("payment");
  if(oauthReturn || paymentReturn)history.replaceState(null,"",location.pathname);
  const recoveryLink = new URLSearchParams(location.hash.slice(1)).get("type") === "recovery";
  let recoveryRequested = false, recoveryUser = "";
  const expiredLink = [location.hash.slice(1), location.search].some(
    (part) => new URLSearchParams(part).get("error_code") === "otp_expired",
  );
  if (expiredLink) history.replaceState(null, "", location.pathname);
  const db = supabase.createClient(
    "https://bunjegrhsvctkjdqvooq.supabase.co",
    "sb_publishable_mk_7igA4TztpAY7OWsrghg_Of1rly0n",
    { auth: { storage: sessionStorage } },
  );
  const root = document.querySelector("#app"),
    toast = document.querySelector("#toast");
  let lang = localStorage.getItem("brainixy-lang") === "en" ? "en" : "ar",
    user = null,
    page = "home",
    mode = expiredLink ? "confirm" : "landing",
    busy = false,
    timer,
    results = null,
    focusId = "",
    sectors = {}, markets = {};
  const blank = () => ({
    domains: [],
    leads: [],
    offers: [],
    negotiations: [],
  });
  let data = blank(),
    access = null,
    delivery = {};
  const writingLanguage = () => draftLanguage(lang, delivery);
  const t = (ar, en) => (lang === "ar" ? ar : en);
  const words = {
    home: ["نظرة عامة", "Overview"],
    domains: ["الدومينات", "Domains"],
    research: ["وكيل التسويق", "AI agent"],
    leads: ["العملاء", "Leads"],
    offers: ["العروض", "Offers"],
    negotiations: ["المفاوضات", "Negotiations"],
    due: ["المتابعات", "Follow-ups"],
    available: ["متاح", "Available"],
    reserved: ["محجوز", "Reserved"],
    archived: ["مؤرشف", "Archived"],
    sold: ["مباع", "Sold"],
    new: ["جديد", "New"],
    contacted: ["تم التواصل", "Contacted"],
    negotiating: ["تفاوض", "Negotiating"],
    won: ["تم الاتفاق", "Won"],
    lost: ["مغلق", "Lost"],
    blocked: ["عدم التواصل", "Do not contact"],
    draft: ["مسودة", "Draft"],
    recorded: ["سُجّل التواصل", "Contact logged"],
    initial: ["عرض أول", "Initial offer"],
    follow: ["متابعة", "Follow-up"],
    open: ["مفتوح", "Open"],
    login: ["تسجيل الدخول", "Sign in"],
    signup: ["إنشاء حساب", "Create account"],
    confirm: ["تأكيد البريد الإلكتروني", "Confirm email"],
    forgot: ["استعادة كلمة المرور", "Reset password"],
    recover: ["كلمة مرور جديدة", "New password"],
  };
  const label = (k) => (words[k] ? t(...words[k]) : esc(k));
  const paths = {
    sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5M18.5 18.5 20 20M4 20l1.5-1.5M18.5 5.5 20 4",
    moon: "M21 13a9 9 0 1 1-10-10 8 8 0 0 0 10 10",
    arrow: "M3 12h17M14 5l7 7-7 7",
    back: "M21 12H4M10 5l-7 7 7 7",
    play: "M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0M10 8l6 4-6 4Z",
    target:
      "M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5M12 12l8-8M17 7V4l3-3v3h3l-3 3z",
    chart: "M3 3v18h18M7 16v-4m6 4V8m6 8V4",
    code: "M6 7l-5 5 5 5M18 7l5 5-5 5M14 4l-4 16",
    send: "M21 3 3 10l8 3 3 8zM11 13 21 3",
    download: "M4 16v5h16v-5M12 3v12m-5-5 5 5 5-5",
    home: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
    domains:
      "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18",
    research:
      "M9 3Q9 11 2 12Q9 13 9 21Q10 13 17 12Q10 11 9 3M18 2v6M15 5h6M19 16v5M16.5 18.5h5",
    leads:
      "M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M2 21v-2q0-5 8-5t8 5v2M17 5q6 4 0 7M19 14q4 1 3 7",
    offers: "M3 5h18v14H3zM3 6l9 7 9-7",
    negotiations: "M4 4h16v13H9l-5 4zM8 9h8m-8 4h5",
    due: "M3 5h18v16H3zM7 3v5M17 3v5M3 10h18m-13 5 3 3 5-5",
    add: "M12 4v16M4 12h16",
    logout: "M11 4H4v16h7M9 12h12m-5-5 5 5-5 5",
  };
  const icon = (k) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
  const brand =
    '<span class="brand"><img src="mark.svg" alt="" width="43" height="43">Brainixy</span>';
  function themeButton() {
    const dark = document.documentElement.dataset.theme === "dark";
    return `<button type="button" data-action="theme" class="theme iconOnly" aria-label="${dark ? t("الوضع الفاتح", "Light mode") : t("الوضع الليلي", "Dark mode")}">${icon(dark ? "sun" : "moon")}</button>`;
  }
  const language = () =>
    btn("language", t("EN", "عربي"), "", "language", "domains");
  function globe() {
    return `<div class="world" aria-hidden="true" dir="ltr"><img src="globe.webp" fetchpriority="high" alt="" width="780" height="660"><span class="com">${icon("domains")}.com</span><span class="ai">${icon("research")}.ai</span><span class="io">${icon("code")}.io</span></div>`;
  }
  let tour = 0;
  function publicHeader() {
    return `<header class="publicHeader"><div class="wrap row">${btn("landing", brand, "", "logo")}
    <nav>${[
      ["top", t("الرئيسية", "Home")],
      ["tools", t("أدوات مجانية", "Free tools")],
      ["how", t("كيف يعمل؟", "How it works")],
      ["pricing", t("الخطط", "Pricing")],
      ["faq", t("الأسئلة الشائعة", "FAQ")],
    ]
      .map(([id, txt]) => btn("jump", txt, id, "link"))
      .join("")}</nav>
    <div class="flex controls">${themeButton()}${language()}${btn("mode", label("login"), "login", "signIn")}</div></div></header>`;
  }
  let services={},syncBusy=false,lastSync=0;
  const commerce = async (op,fields={})=>{
    const {data:result,error}=await db.functions.invoke("commerce",{body:{op,...fields}});
    if(error){
      const detail=await error.context?.json?.().catch(()=>null);
      if(detail?.reason==="dns")fail(t("لم يظهر سجل TXT بعد. تحقّق من القيمة وانتظر انتشارها.","TXT not found. Check the value and allow time for DNS propagation."));
      if(detail?.reason==="url")fail(t("استخدم رابط شراء HTTPS عامًا وصحيحًا.","Enter a valid public HTTPS listing URL."));
      fail(t("تعذّر إتمام الطلب. راجع الربط وحالة الحساب.","Request failed. Check the connection and account status."));
    }
    return result;
  };
  function estimate(r) {
    const band=priceBand(r);
    return `<div class="estimate">
      <b>${t("نطاق سعر عرض مقترح","Suggested asking range")}</b>
      ${band?`<output dir="ltr">$${band.low} – $${band.high}</output>`:""}
      <small>${t("تقدير تجريبي بالدولار يعتمد على طول الاسم والامتداد والأرقام والشرطات. لا يستخدم صفقات فعلية ولا يُضاف إلى الرسائل أو الإعلان.","Illustrative USD range based on length, extension, digits and hyphens. No sales data. Kept out of emails and listings.")}</small>
      <details><summary>${t("احسب من مبيعات مشابهة","Use comparable sales")}</summary>
        <form id="comps"><label>${t("أدخل ٣ أسعار بيع مشابهة أو أكثر بالدولار، بينها مسافات","Enter 3 or more comparable USD sales separated by spaces")}
        <input name="sales" dir="ltr" required maxlength="600" placeholder="500 850 1100"></label>
        ${submit(t("احسب الوسيط والنطاق","Calculate median and range"))}<p role="status"></p></form>
      </details>
      <details><summary>${t("قوة الدومين والروابط الخلفية","Domain rating and backlinks")}</summary>
       <p>${t("افتح Ahrefs وأدخل الاسم للحصول على DR الأصلي. لا نولّد هذا المؤشر محليًا.","Enter the name at Ahrefs to check its official DR score. We do not calculate this metric locally.")}</p>
       <div class="flex">${link("https://ahrefs.com/website-authority-checker","Ahrefs DR")} ${link("https://ahrefs.com/backlink-checker",t("فحص الروابط","Backlink checker"))}</div>
       <form id="ahrefsReport"><label>${t("استيراد تقرير Ahrefs بصيغة CSV","Import an Ahrefs CSV report")}
       <input name="report" required type="file" accept=".csv,.tsv"></label>
       <small>${t("اختر تقرير النطاق لقراءة DR أو تقرير Backlinks لعدّ الصفحات المُحيلة. يبقى الملف على جهازك.","Use a domain overview for DR or a backlinks export to count referring pages. Your file stays local.")}</small>
       ${submit(t("قراءة التقرير","Read report"))}<p role="status"></p></form>
       ${btn("wikiLinks",t("افحص إشارات ويكيبيديا","Check Wikipedia links"),r.name)}
       <small>${t("يرسل الفحص الاسم إلى ويكيبيديا العربية والإنجليزية. العينة محدودة وليست مجموع روابط الويب.","Sends the name to Arabic and English Wikipedia. This sample covers only those sources.")}</small>
       <div class="stack" role="status"></div>
      </details>
    </div>`;
  }
  function publication(d){
    const listed=services.published?.[d.id];
    const path="/market.html?domain="+encodeURIComponent(d.name);
    if(listed)return `<div class="marketBox">${link(location.origin+path,t("صفحة البيع المنشورة","Live sales page"))}
      <small>${t("تنتهي بعد ٣٠ يومًا من التحقق أو عند تغيير الرابط أو الحالة أو انتهاء صلاحية التسويق.","Expires 30 days after verification or when the link, status or marketing access changes.")}</small>
      ${btn("unpublish",t("سحب الإعلان","Withdraw listing"),d.id,"outline")}</div>`;
    if(!allowed(d.name) || d.status!=="available")return "";
    return `<details><summary>${t("النشر في السوق وصفحة البيع","Publish a hosted sales page")}</summary>
      <div class="marketBox"><small>${t("يظهر اسم الدومين ورابط الشراء للعامة لمدة ٣٠ يومًا بعد إثبات الملكية بسجل TXT. أضف رابط شراء HTTPS عامًا من تعديل أولًا.","Publish the name and purchase link for 30 days after TXT verification. Add a public HTTPS purchase link under Edit first.")}</small>
      ${safeUrl(d.purchase_url)?.startsWith("https://")?btn("challenge",t("عرض تعليمات التحقق","Show verification steps"),d.id):""}</div></details>`;
  }
  function subscribeButton(key) {
    if(!services.paypal)return `<small>${t("الدفع غير مفعّل حاليًا","Checkout currently unavailable")}</small>`;
    if(!user)return btn("mode",label("login"),"login","outline");
    if(services.billing){
      if(services.billing.plan!==key)return "";
      if(services.billing.phase==="pending")return btn("subscribe",t("متابعة الاشتراك عبر PayPal","Continue with PayPal"),key,"primary");
      return link("https://www.paypal.com/myaccount/autopay/",t("إدارة التجديد والإلغاء","Manage renewal and cancellation"));
    }
    return btn("subscribe",t("اشتراك متجدّد عبر PayPal","Subscribe with PayPal"),key,"primary");
  }
  const verdictLabels={
    interested:["مهتم محتمل","Potential interest"],declined:["غير مهتم","Declined"],stop:["طلب عدم التواصل","Opted out"],
    other:["رد للمراجعة","Needs review"],automatic:["رد آلي","Auto-reply"]
  };
  function mailboxPanel(){
    const summaries=Object.entries(services.messages||{}).filter(([,m])=>m.verdict);
    return `<section class="stack inboxInfo"><div class="row"><h3>Gmail</h3>${services.mail?`<bdi>${esc(services.mail)}</bdi>`:""}</div>
      ${services.mail?`<p>${t("نفحص سلاسل العروض المرسلة كل خمس دقائق أثناء فتح التطبيق. التصنيف آلي ويحتاج مراجعة. لا تُرسل ردود آلية.","Sent offer threads are checked every five minutes while the app is open. Review automatic labels. No automatic replies.")}</p>
      <div class="flex">${btn("sync",t("مراجعة الردود","Check replies"),"","outline")}${btn("disconnect",t("فصل Gmail","Disconnect Gmail"),"","link")}</div>`
      :services.google?`<p>${t("اربط بريد حسابك نفسه. تطلب Google صلاحية القراءة والإرسال. يفحص الوكيل محادثات عروضك فقط ويخزّن التصنيف ووقت الرد دون نصه. كل إرسال يحتاج موافقة مستقلة.","Use the same email as your account. Google will request read and send access. We inspect only your offer threads and retain reply labels and timestamps without reply bodies. Each send requires approval.")}</p>${btn("google",t("ربط Gmail","Connect Gmail"),"","primary")}`
      :`<small>${services.unavailable?t("تعذّر تحميل حالة الربط.","Connection status unavailable."):t("ربط Gmail الشخصي وتصنيف الردود بانتظار إعداد Google من إدارة الموقع.","Personal Gmail connections and reply labels await Google setup by the site operator.")}</small>`}
      ${summaries.map(([id,s])=>{
        const o=data.offers.find(v=>v.id===id);
        if(!o)return "";
        return item(o.company,esc(o.domain_name)+" · "+t(...verdictLabels[s.verdict]),btn("lead",t("مراجعة العميل","Review lead"),o.lead_id,"link"));
      }).join("")}</section>`;
  }
  function subscriberControl(o,lead){
    const log=services.messages?.[o.id];
    if(log)return `<p>${log.sent?t("مرسل عبر Gmail","Sent via Gmail"):t("الإرسال غير مؤكّد. راجع Gmail ولا تعِد الإرسال.","Delivery unconfirmed. Check Gmail. Do not resend.")} ${log.verdict?t(...verdictLabels[log.verdict]):""}</p>`;
    if(!services.mail || delivery.sender || delivery.unavailable || o.status!=="draft" || !lead?.contact_email || !eligible(lead))return "";
    if(data.offers.some(other=>other.lead_id===lead.id && services.messages?.[other.id]?.verdict))return `<small>${t("توقفت المتابعة بسبب وصول رد.","Follow-up paused after a reply.")}</small>`;
    return btn("mailReview",t("مراجعة الإرسال من Gmail","Review Gmail send"),o.id,"outline");
  }
  async function checkReplies(manual=false){
    if(!services.mail || syncBusy || !user)return;
    syncBusy=true; lastSync=Date.now();
    const uid=user.id;
    try{
      const report=await commerce("sync");
      if(user?.id!==uid)return;
      if(report.changed || manual){
        if(manual)await refresh();
        else {
          const fresh=await commerce("state");
          if(user?.id!==uid)return;
          services=fresh;
          message(t("وصل رد جديد. حدّث حالة العروض لمراجعته.","New reply. Refresh offer status to review."));
        }
      }
      if(manual)message(t("محادثات مفحوصة","Threads checked")+" "+report.checked+" · "+t("ردود جديدة","New replies")+" "+report.changed+" · "+t("تعذّر","Failed")+" "+report.failed,!!report.failed);
    }finally{syncBusy=false;}
  }
  function autoCheck(){
    if(!busy && !document.hidden && Date.now()-lastSync>=300000)checkReplies().catch(()=>{});
  }
  setInterval(autoCheck,60000);
  document.addEventListener("visibilitychange",autoCheck);
  const oauthKey="bx-gmail-oauth";
  const url64=array=>btoa(String.fromCharCode(...array)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  async function beginGoogle(){
    if(location.origin!=="https://brainixy.com")fail(t("افتح brainixy.com للربط.","Open brainixy.com to connect Gmail."));
    const state=url64(crypto.getRandomValues(new Uint8Array(32)));
    const verifier=url64(crypto.getRandomValues(new Uint8Array(48)));
    const challenge=url64(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
    sessionStorage.setItem(oauthKey,JSON.stringify({uid:user.id,state,verifier,until:Date.now()+600000}));
    const params=new URLSearchParams({client_id:services.google,redirect_uri:location.origin+"/",response_type:"code",
      scope:"https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send",
      state,code_challenge:challenge,code_challenge_method:"S256",access_type:"offline",prompt:"consent",login_hint:user.email});
    location.assign("https://accounts.google.com/o/oauth2/v2/auth?"+params);
  }
  async function finishConnect(){
    if(!oauthReturn)return;
    const pending=JSON.parse(sessionStorage.getItem(oauthKey)||"null");
    sessionStorage.removeItem(oauthKey);
    page="offers";
    if(!pending || pending.uid!==user.id || pending.until<Date.now() || pending.state!==oauthReturn.get("state") || !oauthReturn.get("code"))return false;
    await commerce("connect",{code:oauthReturn.get("code"),verifier:pending.verifier});
    return true;
  }
  const paid = () => hasPaidAccess(access);
  const allowed = (name) => paid() || (!!name && access?.free_domain === name);
  function planSummary() {
    if (!access)
      return `<div class="row planSummary">${t("تعذّر تحميل الخطة.", "Could not load your plan.")}${btn("refreshPlan", t("إعادة المحاولة", "Retry"), "", "link")}</div>`;
    const description = paid()
      ? t("تسويق غير محدود للدومينات حتى ", "Unlimited domain marketing until ") +
        esc(new Date(access.ends_at).toLocaleDateString(t("ar", "en"), { dateStyle: "medium" }))
      : access.free_domain
        ? t("دومينك المجاني ", "Your free domain ") + `<bdi dir="ltr">${esc(access.free_domain)}</bdi>`
        : t("تسويق أول دومين تضيفه مجاني.", "Marketing is free for the first domain you add.");
    return `<div class="row planSummary"><div>${description}</div>${btn("plans", t("عرض الخطط", "View plans"), "", "link", "arrow")}</div>`;
  }
  function pricing() {
    const plans = [
      ["free", t("مجانية", "Free"), 0, t("بدون اشتراك", "No subscription"),
        t("تسويق أول دومين تضيفه", "Market your first domain")],
      ["monthly", t("شهرية", "Monthly"), 45, t("لشهر واحد", "For one month"),
        t("تسويق عدد غير محدود من الدومينات", "Market unlimited domains")],
      ["quarterly", t("ثلاثة أشهر", "Three months"), 100, t("للأشهر الثلاثة معًا", "For all three months"),
        t("تسويق عدد غير محدود من الدومينات", "Market unlimited domains")],
    ];
    const current = access && (paid() ? access.plan : "free");
    return `<div id="pricing" class="pricing${user ? "" : " wrap"}">
      <h2 id="plansTitle">${t("خطط تسويق الدومينات", "Domain marketing plans")}</h2>
      <div class="priceCards">${plans.map(([key,title,price,period,benefit]) =>
        `<article class="priceCard ${key}">
          <div class="row"><h3>${title}</h3>${key === "quarterly" ? `<span class="saving">${t("وفّر 35 دولارًا", "Save $35")}</span>` : ""}</div>
          <div><strong dir="ltr">$${price}</strong> <small>${period}</small></div>
          <p>${benefit}</p>
          ${key === current ? `<b class="currentPlan">${t("خطتك الحالية", "Current plan")}</b>`
            : key !== "free" ? subscribeButton(key)
            : !user ? btn("mode", t("ابدأ مجانًا", "Start for free"), "signup", "primary") : ""}
        </article>`).join("")}</div>
      ${services.paypal?`<p>${t("يتجدد الاشتراك تلقائيًا كل شهر أو كل ثلاثة أشهر. لإيقاف التجديد استخدم إعدادات الدفعات التلقائية في PayPal. يبدأ التفعيل بعد تأكيد التحصيل.","Renews automatically every month or three months. Cancel renewal in PayPal Automatic Payments. Access begins after confirmed payment.")} ${link("https://www.paypal.com/myaccount/autopay/",t("إدارة الاشتراكات","Manage subscriptions"))}</p>`:""}
      <p>${t("الأسعار بالدولار الأمريكي. يمكنك حفظ أي عدد من الدومينات. يبقى التسويق المجاني مرتبطًا بأول دومين حتى بعد أرشفته.", "Prices in USD. Save as many domains as you like. Free marketing stays with the first domain even if you archive it.")}</p>
      <p>${t("لكل حساب ١٢ بحثًا يوميًا في جميع الخطط. الإرسال التلقائي يتطلب حساب Gmail مرتبطًا وموافقة منفصلة لكل رسالة.", "All plans allow 12 searches per account per day. Automatic sending requires a linked Gmail account and approval of each message.")}</p>
    </div>`;
  }
  function showPlans() {
    const dialog = document.createElement("dialog");
    dialog.className = "planDialog";
    dialog.setAttribute("aria-labelledby", "plansTitle");
    dialog.innerHTML = `<form method="dialog"><button class="link" type="button" data-action="closePlans">${t("إغلاق", "Close")} ×</button></form>${pricing()}`;
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  }
  const publicEmail = "farahjamos445@gmail.com";
  const emailLink = () =>
    `<a class="contactAddress" href="mailto:${publicEmail}">${icon("offers")}<bdi dir="ltr">${publicEmail}</bdi></a>`;
  const policyTitles = () => ({
    terms: t("شروط الاستخدام", "Terms of use"),
    privacy: t("سياسة الخصوصية", "Privacy policy"),
    refunds: t("سياسة الاسترجاع", "Refund policy"),
  });
  function publicFooter() {
    const quick = [
      ["top", t("الرئيسية", "Home")],
      ["tools", t("أدوات مجانية", "Free tools")],
      ["pricing", t("الأسعار", "Pricing")],
      ["faq", t("الأسئلة الشائعة", "FAQ")],
    ];
    return `<footer class="siteFooter"><div class="wrap footerGrid">
      ${btn("jump", brand, "top", "logo footerLogo")}
      <nav class="footerGroup quickLinks" aria-labelledby="quickTitle">
        <h3 id="quickTitle">${t("روابط سريعة", "Quick links")}</h3>
        <div><a class="marketLink" href="/market.html">${t("سوق الدومينات","Marketplace")}</a>${quick.map(([id, text]) => btn("jump", text, id, "link")).join("")}</div>
      </nav>
      <nav class="footerGroup legalLinks" aria-labelledby="legalTitle">
        <h3 id="legalTitle">${t("قانوني", "Legal")}</h3>
        <div>${Object.entries(policyTitles()).map(([id, text]) => id==="privacy"?`<a class="marketLink" href="/privacy.html">${text}</a>`:btn("policy", text, id, "link")).join("")}</div>
      </nav>
      <div class="footerTools">
        <button type="button" class="langSwitch" dir="ltr" data-action="language"
          aria-label="${t("Switch to English", "التبديل إلى العربية")}">
          <span lang="en">EN</span><span lang="ar">عربي</span>
        </button>
        <button type="button" class="backTop" data-action="jump" data-id="top"
          aria-label="${t("العودة للأعلى", "Back to top")}">${icon("arrow")}</button>
      </div>
      <div class="footerBase">
        <div class="footerContact"><h3>${t("تواصل معنا", "Contact us")}</h3>${emailLink()}</div>
        <small dir="ltr">© ${new Date().getFullYear()} Brainixy</small>
      </div>
    </div></footer>`;
  }
  function showPolicy(id) {
    const titles = policyTitles();
    if (!Object.hasOwn(titles, id)) return;
    const paragraphs = {
      terms: [
        t("استخدم Brainixy لتسويق الدومينات التي تملكها أو لديك تفويض بتسويقها. ترشيح شركة لا يعني أنها مهتمة بالشراء أو أنها وافقت على المراسلة.",
          "Use Brainixy to market domains you own or are authorized to represent. A suggestion does not establish a company's interest in buying or permission to contact it."),
        t("راجع بيانات المستلم ونص العرض، والتزم بقوانين المراسلات واحترم طلبات عدم التواصل. في الحساب المرتبط بـ Gmail، تحتاج كل رسالة وكل متابعة إلى موافقة منفصلة.",
          "Check each address and draft, follow applicable communication laws and honor requests to stop contact. A linked Gmail account requires separate approval for each message and follow-up."),
        t("تسويق أول دومين مجاني. للاطلاع على الأسعار وحدود البحث، راجع قسم الخطط.",
          "Marketing your first domain is free. See Pricing for plan details and search limits."),
      ],
      privacy: [
        t("عند نشر إعلان، يظهر اسم الدومين ورابط الشراء للعامة. نتحقق من سجل TXT عبر Google DNS. فحص إشارات ويكيبيديا يرسل الاسم إلى ويكيبيديا. يتولى PayPal الدفع عند تفعيله.","When publishing, the domain and purchase URL are public. We verify TXT through Google DNS. Optional link checks send the domain to Wikipedia. PayPal handles payments when enabled."),
        t("ربط Gmail اختياري. نحتفظ برمز وصول متجدد مشفّر ونقرأ محادثات العروض المرسلة لتصنيف الردود. نحفظ المعرّفات والتصنيف ووقت الرد دون نصه. لا تُستخدم الرسائل لتدريب النماذج أو الإعلان. يمكنك فصل الحساب من مركز التواصل وطلب حذف البيانات بالبريد.","Gmail is optional. We encrypt the refresh token and inspect sent offer threads for reply classification. We store IDs, labels and timestamps without reply bodies. Messages are never used for model training or advertising. Disconnect in Outreach and contact us to request deletion."),
        t("نستخدم Supabase لتسجيل الدخول وحفظ بيانات حسابك ودوميناتك والعملاء والعروض والمتابعات. تُرسل رسائل تأكيد الحساب عبر Resend. يتذكّر المتصفح اللغة والمظهر على جهازك، وتُحفظ بيانات جلستك في علامة التبويب.",
          "We use Supabase for sign-in and storage of account details, domains, leads, drafts and follow-ups. Resend delivers confirmation emails. Your browser saves language and theme preferences and keeps session data in the current tab."),
        t("فحص تسجيل الدومين الاختياري يرسل الاسم إلى Verisign. عند موافقتك على البحث، يراجع الوكيل مصادر عامة ومواقع الشركات ويفحص نطاقات البريد عبر خدمات DNS. عند اختيار Gemini، يتلقى القطاع واللغة والنتائج العامة لترتيبها. قد تستخدم Google هذه البيانات لتحسين خدماتها.",
          "An optional registration check sends the chosen name to Verisign. With your consent, the agent searches public sources and company sites and checks email domains through DNS services. If you choose Gemini, it receives the sector, language and public results for ranking. Google may use this data to improve its services."),
        t("يعالج مساعد الإرسال العروض المعتمدة ويرسلها عبر Gmail للحساب المرتبط. للاستفسار عن بياناتك أو طلب تصحيحها أو حذفها، تواصل معنا عبر البريد أدناه.",
          "The delivery assistant processes approved messages and sends them through the linked Gmail account. To ask about your data or request a correction or deletion, contact us below."),
      ],
      refunds: [
        services.paypal?t("تتجدّد الاشتراكات عبر PayPal حتى الإلغاء. لإيقاف الدفعات القادمة ألغِ التفويض في PayPal. للاستفسار عن استرجاع دفعة تواصل معنا.","Subscriptions renew through PayPal until cancelled there. Contact us for refund requests."):t("الدفع الإلكتروني غير متاح حاليًا في Brainixy. لا تُحصّل المنصة رسوم اشتراك في الوقت الحالي.",
          "Checkout is currently unavailable. Brainixy is not collecting subscription payments at this time."),
        t("إذا ظهر في كشف حسابك خصم باسم Brainixy، تواصل معنا واذكر تاريخ العملية ومبلغها. لا ترسل كلمة المرور أو رقم البطاقة أو رمز التحقق.",
          "If a charge appears under the Brainixy name, email us with the transaction date and amount. Never include your password, card number or verification code."),
      ],
    };
    const dialog = document.createElement("dialog");
    dialog.className = "policyDialog";
    dialog.setAttribute("aria-labelledby", "policyTitle");
    dialog.innerHTML = `<div class="row"><h2 id="policyTitle">${titles[id]}</h2>
      ${btn("closePolicy", t("إغلاق", "Close") + " ×", "", "link")}</div>
      ${paragraphs[id].map((text) => `<p>${esc(text)}</p>`).join("")}
      ${emailLink()}`;
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  }
  let labTab = "inspect", inspected = null, lookup = {}, ideas = [], ideaRound = 0, seed = "", suffix = "com";
  function checkRegistration(name) {
    const state = lookup[name];
    if (state === "registered") return `<span class="registered">${t("مسجّل", "Registered")}</span>`;
    if (state === "absent") return `<span class="matchEvidence">${t("لا سجلّ · تأكّد لدى المسجّل", "No record · confirm with registrar")}</span>`;
    return btn("rdap", state ? t("تعذّر الفحص · أعد المحاولة","Unavailable · retry") : t("فحص التسجيل","Check registration"),name,"outline");
  }
  function reportPanel(r) {
    return `<div class="labReport stack">
      <div class="row"><strong dir="ltr">${esc(r.name)}</strong><span class="badge">${t("وضوح الاسم", "Clarity")} <bdi>${r.checks}/3</bdi></span></div>
      <div class="flex signals"><span>${r.stem.length} ${t("حرفًا قبل النقطة","characters before the dot")}</span>
      <span>${r.digits?t("يتضمن أرقامًا","Contains numbers"):t("بلا أرقام","No digits")}</span>
      <span>${r.dash?t("يتضمن شرطة","Contains hyphen"):t("بلا شرطات","No hyphens")}</span></div>
      <p>${r.sector ? t("قطاع مقترح للمشترين · ","Suggested buyer sector · ") + esc(t(sectors[r.sector],r.sector)) : t("جرّب تحديد القطاع يدويًا عند البحث عن مشترين.","Select a sector manually when searching for buyers.")}</p>
      ${estimate(r)}
      <div class="flex">${r.registry ? checkRegistration(r.name) : ""}${btn("labIdeas", t("اقترح بدائل","Suggest alternatives"),r.stem,"link")}</div>
    </div>`;
  }
  function labContent() {
    const inspect = labTab === "inspect";
    const sample = nameReport("SolarNest.com", sectors);
    return `<div class="labGrid"><div class="stack">
      <div class="flex labTabs">${["inspect","generate"].map((tab,i) => btn("labTab", i?t("مولّد الأسماء","Name generator"):t("تحليل الدومين","Domain analysis"),tab,tab===labTab?"primary":"outline")).join("")}</div>
      ${inspect ? `<form class="stack" id="inspect">${input("domain",t("اكتب اسم الدومين","Enter a domain"), inspected?.name || "", "text", 'required autocomplete="off" autocapitalize="none" placeholder="SolarNest.com" maxlength="253"')}${submit(t("حلّل الاسم","Analyze name"))}</form>
        <small>${t("نقطة لكل ميزة من ثلاث، طول لا يتجاوز ١٠ أحرف قبل النقطة، وغياب الأرقام، وغياب الشرطات. المؤشر لا يقدّر سعر البيع.","One point each for ten characters or fewer before the dot, no numbers and no hyphens. This checklist does not estimate a sale price.")}</small>`
      : `<form class="stack" id="generate"><div class="flex">${input("seed",t("كلمة إنجليزية","English keyword"),seed,"text",'required autocomplete="off" maxlength="30" placeholder="solar"')}${choose("ext",t("الامتداد","Extension"),[["com",".com"],["net",".net"]],suffix)}</div>${submit(ideas.length?t("بدائل أخرى","More ideas"):t("ولّد أسماء","Generate names"))}</form>
      <small>${t("نضيف مقاطع إلى كلمتك لتوليد اقتراحات. تحقّق من التسجيل والعلامة التجارية قبل الشراء.","We combine your keyword with short prefixes and suffixes. Check registration and trademarks before buying.")}</small>`}
      <small>${t("التحليل والتوليد على جهازك. عند الضغط على فحص التسجيل فقط نرسل الاسم المختار إلى سجل Verisign لامتدادي ‎.com و‎.net. غياب السجل لا يضمن إمكانية الشراء.","Analysis and generation run on your device. Only a registration check sends the selected .com or .net name to Verisign. A missing record does not guarantee availability.")}</small>
    </div><div class="labOutput" aria-live="polite">
      ${inspect ? (!inspected ? `<small>${t("مثال توضيحي","Example")}</small>`:"")+reportPanel(inspected || sample)
      : `<small>${ideas.length ? t("اقتراحاتك","Your ideas") : t("أمثلة لكلمة solar","Examples for solar")}</small>${(ideas.length?ideas:generateNames("solar","com").slice(0,3)).map(n=>`<div class="row idea"><bdi>${esc(n)}</bdi>${checkRegistration(n)}</div>`).join("")}`}
    </div></div>`;
  }
  function lab() {
    return `<div id="tools" class="${user?"":"wrap "}lab">
      <div class="flex labTitle"><i>${icon("research")}</i><h2>${t("أدوات الدومينات المجانية","Free domain tools")}</h2></div>
      <div id="labContent">${labContent()}</div></div>`;
  }
  function showLab() {
    root.querySelector("#labContent").innerHTML = labContent();
  }
  function landing() {
    const features = [
      [
        "domains",
        t("إدارة الدومينات", "Domain portfolio"),
        t(
          "تابع حالة كل دومين وفرص بيعه.",
          "See the status and leads for each domain.",
        ),
      ],
      [
        "target",
        t("اكتشاف المشترين", "Buyer discovery"),
        t(
          "اعثر على شركات تناسب مجالك.",
          "Find companies that match your sector.",
        ),
      ],
      [
        "offers",
        t("عروض مخصّصة", "Tailored offers"),
        t("جهّز رسالة تناسب كل شركة.", "Draft a personal pitch for each lead."),
      ],
      [
        "chart",
        t("تتبّع المفاوضات", "Deal tracking"),
        t(
          "نظّم الردود ومواعيد المتابعة.",
          "Keep track of replies and follow-ups.",
        ),
      ],
    ];
    const steps = [
      [
        t("أضف دومينك", "Add your domain"),
        t(
          "ابدأ بالاسم فقط. يمكنك إضافة رابط الشراء وتحديث حالة الدومين لاحقًا.",
          "Start with a domain name. You can add a purchase link and update availability later.",
        ),
        "domains",
        "SolarNest.example",
        label("available"),
      ],
      [
        t("ابحث عن مشترين", "Find potential buyers"),
        t(
          "اختر القطاع مع الوكيل، ثم راجع مصادر الترشيحات واحفظ الشركات المناسبة.",
          "Choose a sector with your agent. Check the sources and save promising companies.",
        ),
        "research",
        "Helio Studio",
        t("الطاقة الشمسية", "Solar energy"),
      ],
      [
        t("راجع عرضك", "Review your offer"),
        t(
          "عدّل المسودة، وانسخها عند الموافقة عليها، وحدّد موعدًا للمتابعة.",
          "Edit the draft, copy it when approved and schedule your next follow-up.",
        ),
        "offers",
        t(
          "فرصة امتلاك SolarNest.example",
          "Domain opportunity · SolarNest.example",
        ),
        label("draft"),
      ],
    ];
    const faqs = [
      [
        t("كيف يختار الوكيل الشركات؟", "How does the agent find buyers?"),
        t(
          "يبحث بالقطاع في ويكيبيديا وسجل GLEIF، ويراجع مواقع الشركات بحثًا عن بريد أعمال منشور. يمكنك اختيار Gemini لترتيب النتائج، أو ترتيبها محليًا بكلمات الدومين. الترشيح لا يعني أن الشركة طلبت الشراء.",
          "It searches Wikipedia and GLEIF by sector and checks company sites for public business addresses. Choose Gemini ranking or local keyword matching. A suggestion does not indicate buying interest.",
        ),
      ],
      [
        t("هل تُرسل الرسائل تلقائيًا؟", "Are messages sent automatically?"),
        t(
          "تبدأ العروض كمسودات. في الحساب المرتبط بـ Gmail، يحتاج كل عرض وكل متابعة إلى موافقة منفصلة على النص وعنوان المستلم قبل الإرسال التلقائي.",
          "Offers start as drafts. For the Gmail-linked account, each offer and follow-up requires separate approval of the recipient and text before automatic sending.",
        ),
      ],
      [
        t("ما الذي يطّلع عليه Gemini؟", "What does Gemini see?"),
        t(
          "عند تفعيله، يحصل على القطاع واللغة والنتائج العامة. لا نرسل اسم الدومين أو نص المحادثة أو بيانات العملاء المحفوظة.",
          "When enabled, it receives the sector, language and public results. Your domain, chat text and saved customer records are excluded.",
        ),
      ],
      [
        t("كم مرة أستطيع البحث؟", "How often can I search?"),
        t(
          "لكل حساب ١٢ عملية بحث يوميًا. تُحسب كل دفعة بحثًا واحدًا. عند تعذّر استخدام Gemini، يعرض الوكيل نتائج المصادر العامة بترتيب محلي.",
          "Each account has 12 searches per day. Each batch uses one search. If Gemini is unavailable, the agent ranks public results locally.",
        ),
      ],
    ];
    const step = steps[tour];
    return `<div class="public" id="top">${publicHeader()}
      <main><div class="stage"><div class="wrap pitch">
       <div class="copy"><span class="eyebrow">${icon("research")}${t("وكيل تسويق مدعوم بـ Gemini", "Marketing agent powered by Gemini")}</span>
       <h1>${t("سوّق دوميناتك", "Market domains")}<br><em>${t("بالذكاء الاصطناعي", "with AI")}</em></h1>
       <p>${t("اكتشف المشترين المحتملين، وجهّز عروضًا مخصّصة، وتابع مفاوضاتك من مكان واحد.", "Discover potential buyers, craft personalized offers and track every negotiation in one place.")}</p>
       <div class="flex heroActions">${btn("mode", t("ابدأ مجانًا", "Start for free") + icon("arrow"), "signup", "primary")}${btn("jump", t("جرّب أدوات الدومينات", "Try domain tools"), "tools", "outline", "research")}</div>
       <a class="marketLink" href="/market.html">${t("تصفّح سوق الدومينات","Explore the domain market")} ↗</a> ${btn("jump", t("تسويق أول دومين مجاني · عرض الخطط", "Market your first domain free · View plans"), "pricing", "link pricingJump")}
       </div>${globe()}</div></div>
       <div class="wrap features" id="features">${features.map(([ico, title, txt], i) => `<article class="feature tone${i}"><i>${icon(ico)}</i><div><h3>${title}</h3><p>${txt}</p></div></article>`).join("")}</div>
       ${lab()}
       <div class="wrap how" id="how"><div><h2>${t("كيف يعمل Brainixy؟", "How Brainixy works")}</h2>
       <div class="steps">${steps.map(([title, desc], i) => `<button data-action="tour" data-id="${i}" aria-pressed="${tour === i}"><span>0${i + 1}</span><span>${title}${tour === i ? `<small>${desc}</small>` : ""}</span></button>`).join("")}</div></div>
       <div class="example"><div class="sample"><div class="row"><b>${icon(step[2])}${step[0]}</b><small>${t("مثال توضيحي", "Example")}</small></div>
       <div class="row"><bdi>${step[3]}</bdi><span class="badge">${step[4]}</span></div>
       <p>${tour === 0 ? t("إدارة الدومينات ومتابعة حالتها من لوحة واحدة.", "Manage your domains and availability in one dashboard.") : tour === 1 ? t("قد يناسب الاسم صفحة لحلول الطاقة الشمسية المنزلية.", "The name could fit a landing page for residential solar.") : t("مرحبًا فريق Helio Studio، هل يناسبكم مناقشة نقل ملكية الدومين؟", "Hello Helio Studio, would you be open to discussing a domain transfer?")}</p>
       ${tour === 2 ? btn("mode", t("ابدأ مجانًا", "Start for free"), "signup", "primary") : btn("tour", t("التالي", "Next") + icon("arrow"), tour + 1, "primary")}</div></div></div>
       ${pricing()}
       <div class="wrap faq" id="faq"><h2>${t("الأسئلة الشائعة", "Frequently asked questions")}</h2>${faqs.map(([q, a]) => `<details><summary>${q}${icon("add")}</summary><p>${a}</p></details>`).join("")}</div></main>
       ${publicFooter()}</div>`;
  }

  const btn = (action, txt, id = "", cls = "", ico = "") =>
    `<button type="button" data-action="${action}" data-id="${esc(id)}" class="${cls}">${ico ? icon(ico) : ""}${txt}</button>`;

  const submit = (txt) =>
    `<button class="primary">${txt || t("حفظ", "Save")}</button>`;
  const input = (name, title, value = "", type = "text", attrs = "") =>
    `<label>${title}<input name="${name}" type="${type}" value="${esc(value)}" dir="auto" ${attrs}></label>`;
  const choose = (name, title, options, val = "") =>
    `<label>${title}<select name="${name}" required>${options.map(([v, s]) => `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>`;
  const status = (opts, val) =>
    choose(
      "status",
      t("الحالة", "Status"),
      opts.map((x) => [x, label(x)]),
      val,
    );
  const badge = (s) => `<span class="badge">${label(s)}</span>`;
  const empty = (k, txt) => `<div class="empty">${icon(k)}${txt}</div>`;
  const link = (url, title) =>
    safeUrl(url)
      ? `<a rel="noopener noreferrer" target="_blank" href="${esc(safeUrl(url))}">${esc(title)} ↗</a>`
      : "";
  const item = (name, info, right) =>
    `<div class="row item"><div><b><bdi>${esc(name)}</bdi></b><small>${info}</small></div>${right}</div>`;
  const filtered = (s) =>
    `<div class="stack">${input("filter", t("بحث", "Search"), "", "search", 'class="filter"')} ${s}<p class="noResults" role="status" ${s ? "hidden" : ""}>${t("لا توجد سجلات لعرضها.", "No records to show.")}</p></div>`;
  function message(txt, bad = false) {
    clearTimeout(timer);
    toast.textContent = txt;
    toast.hidden = false;
    toast.className = bad ? "error" : "";
    timer = setTimeout(() => (toast.hidden = true), 6500);
  }
  function fail(txt) {
    throw { ui: txt };
  }
  let authEmail = "",
    confirmationState = expiredLink ? "expired" : "ready",
    cooldownTimer;
  const cooldownKey = "brainixy-confirm-after";
  function startCooldown() {
    sessionStorage.setItem(cooldownKey, String(Date.now() + 60000));
  }
  function updateCooldown() {
    clearTimeout(cooldownTimer);
    const button = root.querySelector(
      mode === "signup"
        ? "#auth button.primary"
        : "#confirmEmail button.primary, #forgot button.primary",
    );
    if (!button) return;
    const seconds = cooldownSeconds(
      Number(sessionStorage.getItem(cooldownKey)),
    );
    button.disabled = busy || seconds > 0;
    if (mode === "signup")
      button.textContent = seconds
        ? t("إعادة المحاولة بعد " + seconds + " ث", "Retry in " + seconds + "s")
        : label("signup");
    else
      button.textContent = seconds
        ? t("إعادة الإرسال بعد " + seconds + " ث", "Resend in " + seconds + "s")
        : mode === "forgot" ? t("أرسل رابط الاستعادة","Send reset link")
        : t("إعادة إرسال رابط التأكيد", "Resend confirmation link");
    if (seconds) cooldownTimer = setTimeout(updateCooldown, 1000);
  }
  const authEmailField = () =>
    input(
      "email",
      t("البريد الإلكتروني", "Email address"),
      authEmail,
      "email",
      'required maxlength="254" autocomplete="email" placeholder="name@company.com"',
    );
  const authAlert = '<div class="authNotice" role="alert" hidden></div>';
  function confirmation() {
    const instructions = {
      expired: t(
        "انتهت صلاحية الرابط أو استُخدم من قبل. جرّب تسجيل الدخول أو اطلب رابطًا جديدًا.",
        "This link expired or was already used. Sign in or request a fresh link.",
      ),
      ready: t(
        "اكتب البريد الذي سجّلت به لطلب رابط تأكيد جديد.",
        "Enter your signup email to request a fresh confirmation link.",
      ),
      pending: t(
        "افتح رابط التأكيد في بريدك لإكمال التسجيل. تفقّد مجلد الرسائل غير المرغوب فيها أيضًا.",
        "Open the confirmation link in your email to finish signing up. Check your spam folder too.",
      ),
      requested: t(
        "إذا كان الحساب بانتظار التأكيد، راجع بريدك وافتح أحدث رابط فقط.",
        "If your account is pending confirmation, check your email and use only the newest link.",
      ),
    };
    return `<div class="public auth">${publicHeader()}<main class="wrap columns">
      <section class="login stack">${btn("landing", t("الرئيسية", "Home"), "", "link", "back")}
      <div class="mailIcon">${icon("offers")}</div>
      <div role="status"><h1>${confirmationState === "pending" || confirmationState === "requested" ? t("راجع بريدك الإلكتروني", "Check your email") : label("confirm")}</h1><p>${instructions[confirmationState]}</p></div>
      <form id="confirmEmail" class="stack">${authEmailField()}${authAlert}${submit(t("إعادة إرسال رابط التأكيد", "Resend confirmation link"))}</form>
      <div class="row">${btn("mode", label("login"), "login", "link")}${btn("mode", label("signup"), "signup", "link")}</div>
      </section>${globe()}</main>${publicFooter()}</div>`;
  }
  function recovery() {
    const updating = mode === "recover";
    const attrs = 'required minlength="8" maxlength="128" autocomplete="new-password"';
    return `<div class="public auth">${updating ? "" : publicHeader()}<main class="wrap columns">
      <section class="login stack"><h1>${label(mode)}</h1>
      ${updating ? `<p>${t("اختر كلمة مرور من ٨ أحرف على الأقل لهذا الحساب","Choose at least 8 characters for this account")} <bdi>${esc(authEmail)}</bdi></p>
        <form id="recover" class="stack">
        ${input("password", label("recover"), "", "password", attrs)}
        ${input("repeat", t("تأكيد كلمة المرور","Confirm new password"), "", "password",attrs)}
        ${authAlert}${submit(t("حفظ كلمة المرور","Save password"))}</form>
        ${btn("exit",t("إلغاء وتسجيل الخروج","Cancel and sign out"),"","link")}`
      : `<p role="status">${recoveryRequested ? t("إذا كان البريد مسجلًا، سيصلك رابط الاستعادة. افتحه لتعيين كلمة مرور جديدة.","If this address is registered, check your inbox for a password reset link.") : t("أدخل بريد حسابك لتصلك تعليمات الاستعادة.","Enter your account email to receive a reset link.")}</p>
        <form id="forgot" class="stack">${authEmailField()}${authAlert}${submit(t("أرسل رابط الاستعادة","Send reset link"))}</form>
        ${btn("mode",label("login"),"login","link")}`}
      </section>${globe()}</main>${updating ? "" : publicFooter()}</div>`;
  }
  function login() {
    if (mode === "forgot" || mode === "recover") return recovery();
    if (mode === "confirm") return confirmation();
    const signup = mode === "signup";
    return `<div class="public auth">${publicHeader()}<main class="wrap columns">
    <section class="login stack">${btn("landing", t("الرئيسية", "Home"), "", "link", "back")}
    <div><h1>${signup ? t("أنشئ حسابك", "Create your account") : t("مرحبًا بعودتك", "Welcome back")}</h1><p>${signup ? t("أكّد بريدك الإلكتروني للبدء.", "Confirm your email address to get started.") : t("سجّل الدخول لإدارة محفظة الدومينات.", "Sign in to manage your domain portfolio.")}</p></div>
 <div class="tabs">${["login", "signup"].map((k) => btn("mode", label(k), k, mode === k ? "on" : "")).join("")}</div>
 <form id="auth" class="stack">${authEmailField()}${input("password", signup ? t("كلمة المرور · ٨ أحرف على الأقل", "Password · 8 characters minimum") : t("كلمة المرور", "Password"), "", "password", signup ? 'required minlength="8" autocomplete="new-password"' : 'required autocomplete="current-password"')}${authAlert}${submit(label(mode))}${signup ? "" : btn("mode", t("نسيت كلمة المرور؟","Forgot password?"), "forgot", "link") + btn("mode", t("ما وصلك رابط التأكيد؟", "Missing your confirmation email?"), "confirm", "link")}<small>${t("تنتهي جلستك عند إغلاق علامة التبويب.", "Your session ends when you close this tab.")}</small></form></section>${globe()}</main>${publicFooter()}</div>`;
  }

  function active() {
    return data.domains.filter((d) =>
      allowed(d.name) && ["available", "reserved"].includes(d.status),
    );
  }
  function eligible(l) {
    return (
      !["won", "lost", "blocked"].includes(l.status) &&
      active().some((d) => d.name === l.domain_name)
    );
  }
  function today() {
    return localDateKey(new Date());
  }
  function scheduled() {
    return data.leads
      .filter((l) => l.follow_up && eligible(l))
      .sort((a, b) => a.follow_up.localeCompare(b.follow_up));
  }
  function dueList(rows) {
    return (
      rows
        .map((l) =>
          item(
            l.company,
            esc(l.domain_name),
            btn(
              "lead",
              esc(l.follow_up),
              l.id,
              l.follow_up <= today() ? "badge warn" : "badge",
            ),
          ),
        )
        .join("") ||
      empty("due", t("لا توجد متابعات مجدولة", "No follow-ups scheduled"))
    );
  }
  let metric = "leads",
    period = 7,
    offerTab = "all";
  function chart() {
    const series = activitySeries(data[metric], period);
    const total = series.reduce((a, b) => a + b.count, 0);
    const max = Math.max(2, ...series.map((x) => x.count)),
      peak = Math.ceil(max / 2) * 2;
    const positions = series.map(({ count }, i) => [
      20 + (i * 600) / (period - 1),
      165 - (140 * count) / peak,
    ]);
    const points = positions.map((p) => p.join(",")).join(" ");
    return `<section class="activity stack"><div class="row"><h3>${t("نشاط المحفظة", "Portfolio activity")}</h3>
    <select aria-label="${t("الفترة", "Period")}" id="period">${[7, 30].map((n) => `<option value="${n}" ${period === n ? "selected" : ""}>${t("آخر " + n + " أيام", "Last " + n + " days")}</option>`).join("")}</select></div>
    <div class="flex miniTabs">${["leads", "offers", "domains", "negotiations"].map((k) => btn("metric", label(k), k, k === metric ? "on" : "")).join("")}</div>
    <div><strong class="big">${total}</strong> <small>${t("إجمالي الإضافات خلال الفترة", "Total added during this period")}</small></div>
    <div class="graph" dir="ltr"><svg viewBox="0 0 640 180" role="img" aria-label="${label(metric)} · ${total}">
    <defs><linearGradient id="fill" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity=".02"/></linearGradient></defs>
    ${[0, 1, 2].map((i) => `<path d="M20 ${165 - i * 70}h600" stroke="var(--line)" stroke-dasharray="4 4"/><text x="0" y="${169 - i * 70}" fill="var(--muted)" font-size="15">${(peak * i) / 2}</text>`).join("")}
    <polygon points="20,165 ${points} 620,165" fill="url(#fill)"/><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
    ${positions.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="5" stroke="currentColor" stroke-width="3" fill="var(--card)"><title>${series[i].date} · ${series[i].count}</title></circle>`).join("")}</svg>
    <div class="row">${series
      .filter(
        (_, i) =>
          i === period - 1 ||
          (i % Math.ceil(period / 5) === 0 && i < period - 3),
      )
      .map((d) => `<small>${d.date.slice(5).replace("-", "/")}</small>`)
      .join("")}</div></div></section>`;
  }
  function pipeline() {
    const states = [
      "new",
      "contacted",
      "negotiating",
      "won",
      "lost",
      "blocked",
    ];
    return `<section class="stack"><h3>${t("مراحل التواصل", "Buyer pipeline")}</h3>${states
      .map((s, i) => {
        const count = data.leads.filter((l) => l.status === s).length;
        return `<div class="bar tone${i % 4}"><div class="row"><span>${label(s)}</span><strong>${count}</strong></div><progress max="${Math.max(1, data.leads.length)}" value="${count}" aria-label="${label(s)}"></progress></div>`;
      })
      .join("")}</section>`;
  }
  function home() {
    const first = !active().length;
    return `<div class="hero row"><div><h1>${first ? t("ابدأ بمحفظة الدومينات", "Build your portfolio") : t("من هو المشتري المناسب؟", "Who could buy your domain?")}</h1><p>${first ? t("أضف دومينًا ليبدأ الوكيل بمساعدتك في البحث عن مشترين.", "Add a domain to start researching prospective buyers.") : t("اختر دومينًا ودع الوكيل يقترح شركات مناسبة من المصادر العامة.", "Pick a domain to find relevant companies from public sources.")}</p>${btn("go", first ? t("إضافة دومين", "Add domain") : t("تحدّث مع الوكيل", "Chat with the agent"), first ? "domains" : "research", "primary", first ? "add" : "research")}</div><img src="globe.webp" alt=""></div>
    ${planSummary()}
    <div class="stats">${["domains", "leads", "offers", "due"].map((k, i) => `<button class="tone${i}" data-action="go" data-id="${k}"><i>${icon(k)}</i><span>${k === "due" ? t("متابعات مستحقة", "Due now") : label(k)}<strong>${k === "due" ? scheduled().filter((l) => l.follow_up <= today()).length : data[k].length}</strong></span></button>`).join("")}</div>
    <div class="columns charts">${chart()}${pipeline()}</div>
    <div class="columns"><section><div class="row"><h3>${t("أحدث الدومينات", "Latest domains")}</h3>${btn("go", t("عرض الكل", "View all"), "domains", "link")}</div>${
      data.domains
        .slice(0, 5)
        .map((d) => item(d.name, "", badge(d.status)))
        .join("") ||
      empty("domains", t("لم تضف أي دومين بعد", "No domains yet"))
    }</section><section><div class="row"><h3>${t("جدول المتابعة", "Follow-up schedule")}</h3>${btn("go", t("عرض الكل", "View all"), "due", "link")}</div>${dueList(scheduled().slice(0, 5))}</section></div>`;
  }

  const domainSelect = (selected) =>
    choose(
      "domain_name",
      t("الدومين", "Domain"),
      active().map((d) => [d.name, d.name]),
      selected,
    );
  const needDomain = () =>
    data.domains.length && !active().length
      ? `<section class="stack">${planSummary()}<p>${t("اختر دومينًا متاحًا ضمن خطتك من المحفظة.", "Choose an available domain covered by your plan.")}</p>${btn("go", label("domains"), "domains")}</section>`
      : `<section>${empty("domains", t("أضف دومينًا متاحًا أولًا", "Add an available domain first"))}${btn("go", label("domains"), "domains")}</section>`;
  function domainCard(d, i) {
    const contacts = data.leads.filter(l => l.domain_name === d.name);
    const messages = data.offers.filter(o => o.domain_name === d.name);
    const leads = contacts.length, offers = messages.length;
    const reached = new Set(messages.filter(o => o.status === "recorded").map(o => o.lead_id));
    const progress = [
      [t("بريد محفوظ", "Email saved"), contacts.filter(l=>l.contact_email).length],
      [t("تواصل مسجّل", "Contact logged"), reached.size],
      [t("قيد التفاوض", "Negotiating"), contacts.filter(l=>l.status==="negotiating").length],
      [t("صفقات ناجحة", "Won"), contacts.filter(l=>l.status==="won").length],
    ];
    return `<section class="domainCard tone${i % 4} stack" data-search="${esc(d.name)}">
      <div class="row"><i>${icon("domains")}</i>${badge(d.status)}</div>
      <h3 dir="ltr">${esc(d.name)}</h3>
      <div class="row">${["leads", "offers"].map((k, n) => btn("related", label(k) + " <strong>" + (n ? offers : leads) + "</strong>", k + "|" + d.name, "link")).join("")}</div>
      <div class="domainProgress">${progress.map(([name,n])=>`<span>${name}<strong>${n}</strong></span>`).join("")}</div>
      ${link(d.purchase_url, t("رابط الشراء", "Purchase URL"))}
      ${publication(d)}
      ${d.status === "available" && allowed(d.name) ? `<details class="saleTools"><summary>${t("صفحة بيع مستقلة","Standalone sales page")}</summary>
        ${safeUrl(d.purchase_url)?.startsWith("https://") ? `<small>${t("ملف HTML يتضمن الدومين ورابط الشراء. تأكّد أن الرابط عام قبل نشر الملف بنفسك. لن ننشره تلقائيًا.","The HTML file includes your name listing and purchase URL. Verify the link is public before hosting the file yourself.")}</small>
        <div class="flex">${btn("saleAr","تنزيل بالعربية",d.id)}${btn("saleEn","Download in English",d.id)}</div>`
        : `<small>${t("أضف رابط شراء عامًا يبدأ بـ https:// من تعديل لتتمكن من تنزيل الصفحة.","Edit the domain and add a public HTTPS purchase URL to enable page downloads.")}</small>`}</details>` : ""}
      ${["available", "reserved"].includes(d.status) ? !allowed(d.name) ? btn("plans", t("تسويق هذا الدومين يتطلب اشتراكًا", "Subscription needed to market this domain"), "", "outline") : btn("market", t("سوّق الدومين", "Market domain"), d.name, "outline", "research") : ""}
      <details><summary>${t("تعديل", "Edit")}</summary><form class="stack" data-domain="${d.id}">${status(["available", "reserved", "sold", "archived"], d.status)}${purchase(d)}${submit()}</form></details>
    </section>`;
  }
  const purchase = (d) =>
    input(
      "purchase_url",
      t("رابط الشراء الاختياري", "Optional purchase URL"),
      d?.purchase_url,
      "url",
      'maxlength="500"',
    );
  function domains() {
    return `${planSummary()}<a class="marketLink" href="/market.html" target="_blank" rel="noopener">${t("زيارة سوق الدومينات","Visit the marketplace")} ↗</a><section class="stack"><h3>${t("إضافة دومين", "Add domain")}</h3>${!paid() ? `<small>${access?.free_domain ? t("يمكنك حفظ دومينات أخرى. تسويقها يحتاج اشتراكًا. راجع الخطط المتاحة.", "You can save more domains. Marketing them requires a subscription. Check the available plans.") : t("تأكّد من الاسم، فالتسويق المجاني يبقى مع أول دومين حتى بعد أرشفته.", "Check the spelling. Free marketing stays with your first domain even after archival.")}</small>` : ""}<form id="domain" class="inlineFields">${input("name", t("اسم الدومين", "Domain name"), "", "text", 'required maxlength="253" placeholder="example.com"')}${purchase()}${submit(t("إضافة", "Add"))}</form></section>
    <details class="portfolioLab"><summary>${t("تحليل الدومين وتوليد أسماء","Analyze and generate domain names")}</summary>${lab()}</details>
    ${data.domains.length ? filtered('<div class="portfolio">' + data.domains.map(domainCard).join("") + "</div>") : empty("domains", t("ستجد دوميناتك هنا بعد إضافتها", "Add a domain to see it here"))}`;
  }
  let selectedDomain = "",
    selectedSector = "",
    market = "",
    chat = [],
    consent = false,
    useAI = false;
  function pickDomain(name) {
    selectedDomain = name;
    market = "";
    selectedSector = detectSector(name, sectors);
    chat = [];
    results = null;
  }
  function contactInfo(r) {
    const c = r.contact;
    if (c?.state === "mx" && c.email)
      return `<span class="foundContact"><bdi dir="ltr">${esc(c.email)}</bdi>
        <span>${t("منشور على موقع الشركة · سجل MX موجود", "Published on company website · MX found")}</span>
        ${link(c.source, t("صفحة البريد", "Email source"))}</span>`;
    const detail = c?.state === "invalid"
      ? t("لم نجد سجل MX صالحًا", "No usable MX record")
      : c?.state === "missing"
        ? t("لم نعثر على بريد أعمال منشور", "No published business address found")
        : t("تعذّر التحقق من بريد الشركة", "Could not verify a business address");
    return `<span class="contactNote">${detail} ${link(c?.website, t("موقع الشركة", "Website"))}</span>`;
  }
  function matchedLead(r) {
    const key = (name) => name.toLowerCase().replace(/\s/g, "");
    return data.leads.find((l) =>
      key(l.company) === key(r.company) ||
      (r.contact?.email && l.contact_email?.toLowerCase() === r.contact.email));
  }
  function contactFields(r) {
    return {
      company: r.company,
      contact_email: r.contact?.state === "mx" ? r.contact.email : null,
      website: cleanUrl(r.contact?.website),
      source_url: cleanUrl(r.contact?.source || r.url),
      fit: r.fit,
    };
  }
  function newDrafts() {
    if (!delivery.enabled || !results) return [];
    const fresh = [];
    for (const r of results.items) {
      if (r.contact?.state !== "mx" || !r.contact.email || matchedLead(r)) continue;
      const fields = contactFields(r);
      const draft = offer({ name: results.domain }, fields, "en");
      if (hasPrice(draft, results.domain) || draft.length > 3000) continue;
      fresh.push({ ...fields, draft });
    }
    return fresh;
  }
  function researchTools() {
    const drafts = newDrafts();
    const count = results.items.filter((r) => r.contact?.email).length;
    const filter = count && count < results.items.length
      ? btn("filterContacts", results.onlyEmail
        ? t("كل الشركات", "All companies") + " (" + results.items.length + ")"
        : t("مع بريد فقط", "With email only") + " (" + count + ")") : "";
    const prepare = drafts.length
      ? btn("prepareDrafts", t("جهّز العروض الجديدة", "Prepare new drafts") + " (" + drafts.length + ")", "", "primary") : "";
    const review = delivery.enabled && !prepare && reviewable(results.domain).length
      ? btn("reviewGroup", t("مراجعة الإرسال التلقائي", "Review automatic sending"), results.domain, "outline") : "";
    const { batches, current } = results;
    const tabs = batches.map((rows, i) => btn("batch", t("دفعة ", "Batch ") + (i+1) + " · " + rows.items.length, i, current === i ? "primary" : "")).join("");
    const next = batches.at(-1).hasMore && batches.length < 4
      ? btn("moreCompanies",t("ابحث عن المزيد · بحث واحد","Find more · 1 search"),"","outline","add") : "";
    const unsaved = results.items.filter(r => !matchedLead(r)).length;
    const hideSaved = unsaved < results.items.length
      ? btn("filterFresh", results.onlyNew ? t("إظهار المحفوظة","Include saved") : t("غير المحفوظة فقط","Unsaved only") + " (" + unsaved + ")") : "";
    return `<div class="stack researchTools"><div class="flex">${tabs}${next}</div>
      <small>${t("الترشيحات الفريدة في البحث الحالي","Unique candidates in this search")} · ${batches.reduce((n, b) => n + b.items.length, 0)}
      ${t(" · التجهيز يخص الدفعة المعروضة فقط"," · Drafts apply to this batch only")}</small>
      <div class="flex">${filter}${hideSaved}${prepare}${review}</div></div>`;
  }
  function reviewable(domain) {
    if (!delivery.enabled) return [];
    const list = [];
    for (const o of data.offers) {
      if ((domain && o.domain_name !== domain) || o.status !== "draft" ||
          o.kind !== "initial" || delivery.items?.[o.id]) continue;
      const lead = data.leads.find((l) => l.id === o.lead_id);
      if (!lead?.contact_email || lead.status !== "new" || !eligible(lead)) continue;
      if (!o.draft.includes(o.domain_name) || hasPrice(o.draft, o.domain_name) ||
          !/^(Subject|الموضوع): [^\r\n]{1,180}\n\n\S/u.test(o.draft)) continue;
      list.push({ o, lead });
    }
    return list;
  }
  function showGroup(domain) {
    const rows = reviewable(domain);
    if (!rows.length) return message(t("لا عروض جاهزة للمراجعة", "No drafts ready for review"));
    if (rows.some(({o}) => {
      const field = document.getElementById("offer-" + o.id)?.querySelector("textarea");
      return field && field.value !== o.draft;
    })) fail(t("احفظ تعديلات المسودات أولًا.", "Save your draft edits first."));
    const dialog = document.createElement("dialog");
    dialog.className = "mailReview groupReview";
    dialog.setAttribute("aria-labelledby","groupTitle");
    dialog.innerHTML = `<div class="stack">
      <div class="row"><h3 id="groupTitle">${t("مراجعة الإرسال التلقائي", "Review automatic sending")}</h3>
        ${btn("closeDelivery",t("إغلاق", "Close"),"","link")}</div>
      <small>${t("من", "From")} <bdi>${esc(delivery.sender)}</bdi></small>
      <p>${t("راجع كل رسالة وتأكد من عدم مراسلة الشركة سابقًا. سيُفحص نطاق كل بريد محدد قبل إدراجه في قائمة Gmail. تُفحص القائمة كل ساعة، حتى ١٠ رسائل في كل تشغيل. المتابعات تحتاج موافقة مستقلة.",
        "Check every message and previous correspondence. Each selected domain is checked for mail routing before queuing. Gmail sends up to ten approved messages per hourly run. Follow-ups require separate approval.")}</p>
      ${rows.map(({o,lead},i)=>`<article class="reviewEntry">
        <strong><bdi>${esc(o.company)}</bdi></strong>
        <div><bdi dir="ltr">${esc(lead.contact_email)}</bdi> ${link(lead.source_url,t("المصدر","Source"))}</div>
        <div class="delivery preview" dir="auto">${esc(o.draft)}</div>
        <label class="check"><input type="checkbox" name="approveRow" value="${i}" autocomplete="off">
          ${t("أوافق على هذا النص والعنوان ولديّ إذن بمراسلة هذا المستلم.", "I approve this exact message and address and have permission to contact this recipient.")}</label>
        </article>`).join("")}
      <div class="groupActions">
        <small role="status"></small>
        ${btn("approveGroup",t("إرسال المحدد تلقائيًا","Queue selected messages"),"","primary","send")}
      </div></div>`;
    const status = dialog.querySelector('[role="status"]');
    const selected = () => Array.from(dialog.querySelectorAll('[name="approveRow"]:checked'));
    const update = () => {
      const n = selected().length;
      status.textContent = t("الموافقات", "Approved") + " " + n + " / " + rows.length;
      dialog.querySelector('[data-action="approveGroup"]').hidden = !n;
    };
    dialog.addEventListener("change",update);
    update();
    dialog.addEventListener("cancel",(e) => { if (busy) e.preventDefault(); });
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    dialog.queueSelected = async () => {
      const picks = selected().map((box) => rows[Number(box.value)]);
      if (!picks.length || !delivery.enabled) return;
      dialog.querySelectorAll("input").forEach((box) => box.disabled = true);
      const checks = [];
      let queued = 0, uncertain = false;
      status.textContent = t("جارٍ فحص البريد…", "Checking mail routing…");
      for (let i = 0; i < picks.length; i += 4) {
        const group = picks.slice(i,i+4);
        const ok = await Promise.allSettled(group.map(({lead}) => verifyRecipient(lead)));
        checks.push(...group.filter((_,j) => ok[j].status === "fulfilled"));
      }
      for (const {o,lead} of checks) {
        status.textContent = t("جارٍ تسجيل الموافقات…", "Queuing approvals…");
        try {
          const {data: approved,error} = await db.rpc("outreach", {
            op:"approve",target:o.id,address:lead.contact_email,content:o.draft,
          });
          if (error || approved !== true) { uncertain = true; break; }
          queued++;
        } catch { uncertain = true; break; }
      }
      dialog.close();
      await refresh();
      message(t("في قائمة الإرسال: ", "Queued: ") + queued + " / " + picks.length +
        (queued < picks.length ? t(" · راجع حالة العروض الأخرى قبل أي تواصل.", " · Check the remaining statuses before contacting anyone.") : ""),
        uncertain || queued < picks.length);
    };
    root.append(dialog);
    dialog.showModal();
  }
  function resultCard(r, i) {
    const email = r.contact?.state === "mx" && r.contact.email;
    if (results.onlyEmail && !email) return "";
    const existing = matchedLead(r);
    if (existing && results.onlyNew) return "";
    const words = matchingWords(r, results.domain);
    const evidence = words.length
      ? t("كلمات مشتركة مع الاسم أو الوصف أو الاستخدام المقترح", "Shared with the name, description or suggested use") + " · " + words.join(" · ")
      : t("ترشيح بالقطاع فقط", "Sector suggestion only");
    const draft = existing && data.offers.find((o) =>
      o.lead_id === existing.id && o.status === "draft" && existing.domain_name === results.domain);
    const action = draft
      ? btn("viewOffer", t("عرض المسودة", "View draft"), draft.id)
      : existing
        ? btn("lead", t("محفوظ", "Saved"), existing.id)
        : btn("addLead", email ? t("حفظ مع البريد", "Save with email") : t("حفظ دون بريد", "Save without email"), i);
    return item(r.company, esc(r.detail) + " · " + link(r.url, r.source) +
      '<br><span class="matchEvidence">' + esc(evidence) + "</span><br>" + esc(r.fit) + contactInfo(r), action);
  }
  function research() {
    if (!active().length) return needDomain();
    if (!active().some((d) => d.name === selectedDomain))
      pickDomain(active()[0].name);

    const intro = t(
      "أهلًا! أقدر أبحث عن مشترين محتملين أو أراجع معك عروض هذا الدومين.",
      "Hi! I can research prospective buyers or review offers for this domain.",
    );
    return `<section class="stack agent"><div class="row"><h3 class="flex"><i>${icon("research")}</i>${t("وكيل Brainixy", "Brainixy agent")}</h3>${btn("clearChat", t("محادثة جديدة", "New chat"), "", "link", "add")}</div>
    <form id="research" class="stack">
    <div class="fields">${domainSelect(selectedDomain)}${choose("term", t("القطاع", "Sector"), [["", t("اختر قطاعًا", "Choose a sector")], ...Object.entries(sectors).map(([en, ar]) => [en, t(ar, en)])], selectedSector).replace(" required", "")}</div>
    <div class="fields">${choose("market", t("السوق المستهدف", "Target market"), [["", t("كل الأسواق", "All markets")], ...Object.entries(markets).map(([code,[en,ar]]) => [code,t(ar,en)])],market).replace(" required","")}
    <small class="marketHint">${t("السوق يوجّه البحث. تحقّق من موقع الشركة في المصدر. كل دفعة تضم حتى ٣٠ ترشيحًا، وبحد أقصى ٤ دفعات حسب التوفّر.", "Market guides the search. Confirm location at the source. Up to four batches of 30 candidates, subject to availability.")}</small></div>
    <div role="log" class="thread">
    <div class="reply">${intro} <bdi>${esc(selectedDomain)}</bdi>
    <div>${t("اختر القطاع من القائمة أو اذكره في رسالتك.", "Select a sector or mention it in your message.")}</div></div>
    ${chat.map((entry) => `<p class="${entry.role}" dir="auto">${esc(entry.text)}</p>`).join("")}
    ${
      results
        ? `<div class="matches"><b>${esc(results.domain)} · ${esc(t(sectors[results.term], results.term))}</b><div class="subtle">${results.engine === "gemini" ? t("ترتيب بمساعدة Gemini · البريد المنشور أولًا", "Gemini-assisted ranking · public contacts first") : t("ترتيب محلي حسب كلمات الدومين، بدون Gemini", "Locally ranked by domain keywords, without Gemini")}</div>
    <small>${t("سجل MX يبيّن أن النطاق مهيّأ للبريد. راجع المصدر، فالفحص لا يثبت وجود الصندوق أو اهتمام الشركة.", "MX shows mail routing for a domain. Check the source. The mailbox and buying interest remain unconfirmed.")}</small>
    ${researchTools()}
    ${results.items.map(resultCard).join("") || empty("research", t("لا توجد نتائج مطابقة. غيّر الفلتر أو القطاع.", "No matches. Change the filter or sector."))}</div>`
        : ""
    }
    </div>
    <div class="flex prompts">${[t("سوّق لي هذا الدومين", "Market this domain"), t("اقترح قطاعًا", "Suggest a sector"), t("ملخص الدومين", "Domain summary"), t("جهّز عرضًا", "Prepare a draft")].map((x) => btn("prompt", x, x)).join("")}</div>
    <label class="check"><input type="checkbox" name="consent" ${consent ? "checked" : ""}>${t("أوافق على البحث بالقطاع والسوق في المصادر العامة ومواقع الشركات وفحص سجلات البريد.", "Search public sources by sector and market, check company sites and verify mail routing.")}</label>
    <label class="check"><input type="checkbox" name="ai" ${useAI ? "checked" : ""}>${t("استخدم Gemini لترتيب النتائج العامة. قد تستخدم Google المدخلات لتحسين خدماتها.", "Rank public results with Gemini. Google may use inputs to improve its services.")}</label>
    <div class="composer"><input name="prompt" autocomplete="off" maxlength="350" dir="auto" aria-label="${t("رسالتك", "Message")}" placeholder="${t("مثال، ابحث عن شركات الطاقة الشمسية", "Try finding solar energy companies")}"><button class="primary" aria-label="${t("إرسال للوكيل", "Ask agent")}">${icon("send")}</button></div>
    <small>${t("١٢ عملية بحث يوميًا. نص المحادثة واسم الدومين لا يُرسلان، وتختفي المحادثة عند تغيير الدومين أو تحديث الصفحة.", "12 searches daily. Your message and domain stay local. Switching domains or reloading clears chat.")}</small>
    </form></section>`;
  }
  function respond(text) {
    chat.push({ role: "reply", text });
    chat = chat.slice(-12);
    render();
    Array.from(root.querySelectorAll(".thread .reply"))
      .at(-1)
      ?.scrollIntoView({ block: "nearest" });
  }
  async function askAgent(f) {
    const prompt = f.more ? t("ابحث عن شركات إضافية","Find more companies") : f.prompt || t("سوّق لي هذا الدومين", "Market this domain");
    const request = prompt
      .toLowerCase()
      .replace(/[\u064B-\u065F]/g, "")
      .replace(/[أإآ]/g, "ا");
    const named = request.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,63}\b/)?.[0];
    if (
      named &&
      named !== selectedDomain &&
      active().some((d) => d.name === named)
    )
      pickDomain(named);
    chat.push({ role: "question", text: prompt });
    if (named && named !== selectedDomain)
      return respond(
        t(
          "أضف الدومين كمُتاح في المحفظة أولًا.",
          "Add the domain to your active portfolio first.",
        ),
      );
    if (!allowed(selectedDomain)) return showPlans();
    const name = selectedDomain,
      domainLeads = data.leads.filter((l) => l.domain_name === name);
    const sector = detectSector(name, sectors);
    if (/اقترح|suggest/.test(request)) {
      if (!sector)
        return respond(
          t(
            "لم أجد تطابقًا واضحًا مع اسم الدومين. اختر القطاع الأقرب لاستخدامه من القائمة.",
            "No clear match in the name. Choose the closest use case from the sector menu.",
          ),
        );
      if (selectedSector !== sector) results = null;
      selectedSector = sector;
      return respond(
        t(
          "من كلمات الدومين أقترح قطاع " +
            sectors[sector] +
            ". اختر «سوّق لي هذا الدومين» للبحث.",
          "Based on the name, try " +
            sector +
            ". Select Market this domain to search.",
        ),
      );
    }
    if (/ملخص|حالة|احصا|summary|status|follow.up|متابع/.test(request)) {
      const count = scheduled().filter((l) => l.domain_name === name).length;
      return respond(
        [
          name,
          label("leads") + " " + domainLeads.length,
          label("offers") +
            " " +
            data.offers.filter((o) => o.domain_name === name).length,
          label("due") + " " + count,
        ].join(" · "),
      );
    }
    if (/عرض|مسود|رسالة|draft|pitch|offer/.test(request)) {
      const available = domainLeads.filter(eligible);
      const match =
        available.find((l) =>
          prompt.toLowerCase().includes(l.company.toLowerCase()),
        ) || (available.length === 1 ? available[0] : null);
      if (!match)
        return respond(
          available.length
            ? t(
                "اكتب «جهّز عرضًا» مع اسم الشركة من عملائك المحفوظين.",
                "Type Prepare a draft with a saved company name.",
              )
            : t(
                "أضف عميلًا متاحًا للتواصل أولًا من نتائج البحث أو صفحة العملاء.",
                "First add an eligible lead from your results or the Leads page.",
              ),
        );
      const old = data.offers.filter((o) => o.lead_id === match.id);
      const kind = match.status === "new" ? "initial" : "follow";
      const existing =
        old.find((o) => o.status === "draft") ||
        old.find((o) => o.kind === kind);
      if (existing)
        return respond(
          existing.status === "recorded"
            ? t(
                "تم تسجيل التواصل مسبقًا. راجع سجل العروض.",
                "Contact already logged. See the offer history.",
              )
            : existing.draft,
        );
      const draft = offer({ name }, match, writingLanguage(), kind === "follow");
      validateDraft(draft, name);
      await save("offers", { ...association(match), draft, kind });
      return respond(
        t(
          "حفظت هذه المسودة للمراجعة في العروض. لم تُرسل.",
          "Saved for review in Offers. Nothing was sent.",
        ) +
          "\n\n" +
          draft,
      );
    }
    const mentioned = detectSector(
      named ? request.replace(named, "") : request,
      sectors,
    );
    if (mentioned && mentioned !== selectedSector) {
      selectedSector = mentioned;
      results = null;
    }
    if (
      !mentioned &&
      !/سوق|ابحث|بحث|شركات|مشتر|عملاء|تسويق|ايميل|بريد|email|contact|market|search|buyer|lead|find|research/.test(
        request,
      )
    )
      return respond(
        t(
          "أقدر أبحث بقطاع، ألخّص سجلات الدومين، أو أجهّز مسودة لعميل محفوظ. جرّب أحد الاقتراحات.",
          "I can search by sector, summarize your records or draft for a saved lead. Try a suggested prompt.",
        ),
      );
    if (!selectedSector)
      return respond(
        t(
          "لأي قطاع تريد تسويق الدومين؟ اختر من القائمة أو اكتب مثلًا «الطاقة الشمسية».",
          "Which sector should I search? Select one or type Solar energy.",
        ),
      );
    if (!consent)
      return respond(
        t(
          "فعّل الموافقة على البحث بالمصادر العامة ثم أعد طلب التسويق.",
          "Enable public source search and ask me to market the domain again.",
        ),
      );
    const term = selectedSector;
    const previous = f.more && results?.domain === name && results.term === term && results.market === market ? results.batches : [];
    const batch = previous.length;
    if (batch >= 4 || (f.more && !batch)) return;
    if (!batch) results = null;
    root.querySelector(".matches")?.remove();
    const thread = root.querySelector(".thread");
    thread.setAttribute("aria-busy", "true");
    thread.insertAdjacentHTML(
      "beforeend",
      '<p class="reply">' +
        t(
          "أبحث عن الشركات وبريدها المنشور وأفحص سجلات MX…",
          "Checking company sites and mail routing…",
        ) +
        "</p>",
    );
    try {
      thread.lastElementChild.scrollIntoView({ block: "nearest" });
      const { data: answer, error } = await db.functions.invoke("prospects", {
        body: { term, batch, market, lang: writingLanguage(), consent: true, ai: useAI, contacts: true,
          domainId: data.domains.find((d) => d.name === name)?.id },
      });
      if (error?.context?.status === 403) {
        await refresh();
        return showPlans();
      }
      if (error)
        return respond(
          error.context?.status === 429
            ? t("بلغت الحد اليومي للبحث", "Daily research limit reached")
            : t(
                "تعذّر البحث. أعد تسجيل الدخول أو جرّب لاحقًا.",
                "Research unavailable. Sign in again or retry later.",
              ),
        );
      if (answer.batch !== undefined && answer.batch !== batch) throw Error("batch");
      answer.items = freshBatch(previous.flatMap(b => b.items), rankLocal(answer.items, name));
      // Keep specific uses from the directory or AI. Improve generic fallback
      // copy locally with a possible use indicated by the domain itself.
      const uses = [
        ["wallet", "a digital wallet demo", "عرض لمحفظة رقمية"],
        ["link", "a guide to sharing links with customers", "دليل لمشاركة الروابط مع العملاء"],
        ["shop", "a storefront for a new collection", "متجر لمجموعة جديدة"],
        ["learn", "a learning hub for new customers", "مركز تعلّم للعملاء الجدد"],
        ["cloud", "a showcase of cloud services", "صفحة تعرض الخدمات السحابية"],
        ["pay", "a guide to digital payments", "دليل للمدفوعات الرقمية"],
        ["solar", "a solar project showcase", "صفحة لمشاريع الطاقة الشمسية"],
      ];
      for (const r of answer.items) {
        const ar = writingLanguage() === "ar";
        const fallback = r.fit?.startsWith("The name could be used for a dedicated ") ||
          r.fit?.startsWith("قد يصلح الاسم لصفحة مخصصة لمجال ");
        if (!fallback) continue;
        const idea = uses.find(([keyword]) => name.split(".")[0].includes(keyword) &&
          (r.company+" "+r.detail+" "+term).toLowerCase().includes(keyword));
        r.fit = ar ? "قد يناسب الاسم " + (idea?.[2] || "صفحة مخصصة لمجال " + sectors[term]) + "."
          : "One possible use for the name is " + (idea?.[1] || "a dedicated " + term + " page") + ".";
      }
      const hasContact = (r) => Number(r.contact?.state === "mx" && !!r.contact.email);
      answer.items.sort((a, b) => hasContact(b) - hasContact(a));
      const count = answer.items.filter(hasContact).length;
      results = { ...answer, batches: [...previous, answer], current: batch, term, market, domain: name };
      respond(
        t(
          "عدد الترشيحات في قطاع " +
            sectors[term] +
            " هو " +
            answer.items.length + ". عدد عناوين الأعمال المنشورة مع سجل MX صالح هو " + count +
            (delivery.enabled
              ? ". جهّز العروض الإنجليزية وراجع كل عنوان ونص قبل الإرسال التلقائي."
              : ". يمكنك حفظ شركة ثم طلب مسودة لها."),
          "I found " +
            answer.items.length +
            " matches for " +
            term + ". Published addresses with MX records: " + count +
            (delivery.enabled
              ? ". Prepare English drafts and approve each message before automatic sending."
              : ". Save a company, then ask for a draft."),
        ),
      );
    } catch {
      respond(
        t("تعذّر الاتصال. حاول مجددًا.", "Connection failed. Please retry."),
      );
    }
  }

  function contacts(l) {
    return (
      input(
        "contact_email",
        t("البريد المهني", "Business email"),
        l?.contact_email,
        "email",
        'maxlength="254"',
      ) +
      input(
        "website",
        t("موقع الشركة", "Company website"),
        l?.website,
        "url",
        'maxlength="500"',
      ) +
      input(
        "fit",
        t(
          delivery.enabled ? "جملة بالإنجليزية توضح ملاءمة الدومين للشركة" : "جملة توضح ملاءمة الدومين للعميل",
          "Personalized sentence about domain fit",
        ),
        l?.fit,
        "text",
        'maxlength="300" required',
      )
    );
  }
  function leadCard(l) {
    const offers = data.offers.filter((x) => x.lead_id === l.id);
    const follow = l.status !== "new";
    const prev =
      offers.find((x) => x.status === "draft") ||
      offers.find((x) => x.kind === (follow ? "follow" : "initial"));
    return `<section data-search="${esc(l.company + " " + l.domain_name + " " + (l.contact_email || ""))}" data-related="${esc(l.domain_name)}" id="lead-${l.id}">
 <div class="row"><h3><bdi>${esc(l.company)}</bdi></h3>${badge(l.status)}</div>
 <p><bdi>${esc(l.domain_name)}</bdi> · <bdi>${esc(l.contact_email)}</bdi> ${link(l.website, t("الموقع", "Website"))} ${link(l.source_url, t("المصدر", "Source"))}</p>
 <p>${esc(l.fit)}</p><p>${l.follow_up ? t("المتابعة", "Follow-up") + " · " + esc(l.follow_up) : ""}</p>
 <div class="flex">${eligible(l) ? (prev ? btn("viewOffer", label(prev.status), prev.id) : btn("createOffer", label(follow ? "follow" : "initial"), l.id, "primary", "offers")) : ""}${btn("note", label("negotiations"), l.id)}</div>
 <details><summary>${t("تعديل وجدولة متابعة", "Edit and schedule follow-up")}</summary><form class="fields" data-lead="${l.id}">${contacts(l)}${input("follow_up", t("تاريخ المتابعة", "Follow-up date"), l.follow_up, "date")}${status(["new", "contacted", "negotiating", "won", "lost", "blocked"], l.status)}${submit()}</form></details></section>`;
  }
  function leads() {
    return (
      (delivery.enabled
        ? `<p>${t("عند إضافة شركة، تُحفظ مسودة بالإنجليزية في العروض. راجع النص والبريد ووافق على الإرسال لكل شركة على حدة.", "Adding a company creates an English draft in Offers. Review and approve each message and recipient separately.")}</p>`
        : "") +
      (active().length
        ? `<section><h2>${t("إضافة عميل", "Add a lead")}</h2><form id="lead" class="fields">${domainSelect()}${input("company", t("الشركة", "Company"), "", "text", 'maxlength="150" required')}${contacts()}${submit(t("إضافة العميل", "Add lead"))}</form></section>`
        : needDomain()) + filtered(data.leads.map(leadCard).join(""))
    );
  }
  function deliveryControls(o, lead, job) {
    if (!delivery.sender) return "";
    if(!job && lead && data.offers.some(v=>v.lead_id===lead.id && services.messages?.[v.id]?.verdict))
      return `<small>${t("وصل رد. راجع العميل قبل أي متابعة.","Reply received. Review the lead before following up.")}</small>`;
    const statuses = {
      queued: t("بانتظار الإرسال", "Queued for sending"),
      sending: t(
        "جارٍ الإرسال. لا تعِد الإرسال يدويًا.",
        "Sending. Do not resend manually.",
      ),
      sent: t("أُرسل عبر Gmail", "Sent via Gmail"),
      expired: t(
        "انتهت الموافقة. ألغِ الحجز قبل المراجعة من جديد.",
        "Approval expired. Cancel before reviewing again.",
      ),
      review: t(
        "الإرسال غير مؤكّد. راجع البريد المُرسل في Gmail قبل أي إجراء. لن نعيد المحاولة تلقائيًا.",
        "Delivery uncertain. Check Gmail Sent before taking action. No automatic retry.",
      ),
    };
    if (job)
      return `<div class="delivery row"><div><b>${statuses[job.state]}</b><small dir="ltr">${esc(job.recipient)}</small></div>${["queued", "expired"].includes(job.state) ? btn("cancelDelivery", t("إلغاء الإرسال", "Cancel sending"), o.id) : ""}</div>`;
    if (!delivery.enabled || o.status !== "draft" || !lead || !eligible(lead))
      return "";
    if (o.kind === "initial" && lead.status !== "new")
      return `<small>${t("سبق التواصل مع هذا العميل. راجع سجله أولًا.", "This lead was already contacted. Review their record.")}</small>`;
    if (!lead.contact_email)
      return btn(
        "lead",
        t("أضف بريد الشركة في سجل العميل", "Add the company email to the lead"),
        lead.id,
        "link",
      );
    return `<div class="delivery row"><bdi dir="ltr">${esc(lead.contact_email)}</bdi>${btn("reviewDelivery", t("مراجعة وإرسال", "Review and send"), o.id, "primary", "send")}</div>`;
  }
  async function verifyRecipient(lead) {
      const { data: checked, error } = await db.functions.invoke("prospects", {
        body: { verifyLead: lead.id },
      });
      if (error || !checked || checked.state === "unavailable")
        fail(t("تعذّر فحص البريد الآن. أعد المحاولة لاحقًا.", "Could not check mail routing. Try again later."));
      if (checked.state !== "mx")
        fail(t("تحقق من العنوان. لم نجد سجل MX صالحًا.", "Check the address. No usable MX record found."));
      if (checked.email !== lead.contact_email)
        fail(t("تغيّر البريد. حدّث الصفحة قبل المراجعة.", "Recipient changed. Reload before reviewing."));
  }
  function showDelivery(o, lead) {
    const dialog = document.createElement("dialog");
    dialog.className = "mailReview";
    dialog.setAttribute("aria-labelledby", "reviewTitle");
    dialog.innerHTML = `<div class="stack"><h3 id="reviewTitle">${t("تأكيد الإرسال عبر Gmail", "Confirm Gmail delivery")}</h3>
      <div>${t("من", "From")} <bdi dir="ltr">${esc(delivery.sender)}</bdi><br>
      ${t("إلى", "To")} <bdi>${esc(o.company)}</bdi> · <bdi dir="ltr">${esc(lead.contact_email)}</bdi></div>
      <small>${t("تم فحص سجل MX الآن. راجع عنوان المستلم وسجل مراسلاتك السابقة.", "MX checked just now. Review the recipient and your previous correspondence.")} ${link(lead.source_url, t("المصدر", "Source"))}</small>
      <div class="delivery preview" dir="auto">${esc(o.draft)}</div>
      <small>${t("ستُرسل هذه الرسالة مرة واحدة عند فحص قائمة الانتظار كل ساعة. يمكنك إلغاؤها قبل بدء الإرسال. تنتهي الموافقة بعد ٤٨ ساعة.", "The hourly task will send this message once. Cancel before sending begins. Approval expires in 48 hours.")}</small>
      <label class="check"><input type="checkbox" name="authorized">${t("راجعت النص والعنوان ولديّ إذن بمراسلة هذا المستلم.", "I reviewed the text and address and have permission to contact this recipient.")}</label>
      <div class="flex">${btn("closeDelivery", t("رجوع", "Back"))}${btn("approveDelivery", t("أوافق على الإرسال", "Approve sending"), o.id, "primary")}</div></div>`;
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  }
  function offers() {
    const rows = data.offers.filter(
      (o) => offerTab === "all" || o.status === offerTab,
    );
    return (
      mailboxPanel()+`<section class="stack"><div class="row"><h3>${t("مراجعة العروض", "Review offers")}</h3>${btn("reloadDelivery", t("تحديث الحالة", "Refresh status"), "", "link")}</div><p>${delivery.unavailable ? t("تعذّر تحميل حالة الإرسال. حدّث الحالة قبل التواصل.", "Delivery status unavailable. Refresh before contacting anyone.") : delivery.enabled ? t("بعد موافقتك، يفحص المساعد قائمة الانتظار كل ساعة ويرسل عبر Gmail. كل متابعة تحتاج موافقة جديدة. لا تسجّل تواصلًا يدويًا لعرض بانتظار الإرسال.", "After approval, the assistant checks the queue hourly and sends via Gmail. Approve each follow-up separately. Do not contact queued recipients manually.") : services.mail ? t("احفظ النص ثم راجع كل عرض على حدة قبل الإرسال.","Save the text and review each message before sending.") : t("راجع المسودة وانسخها، ثم سجّل التواصل اليدوي بعد حصوله. الإرسال التلقائي غير مفعّل لهذا الحساب.", "Review and copy a draft, then log external contact. Automatic sending is off for this account.")}</p><div class="flex">${btn("go", label("leads"), "leads")}${offerTab !== "recorded" && reviewable().length > 1 ? btn("reviewGroup", t("مراجعة الإرسال التلقائي", "Review automatic sending"), "", "primary", "send") : ""}</div></section>` +
      `<div class="miniTabs flex">${["all", "draft", "recorded"].map((k) => btn("offerTab", k === "all" ? t("الكل", "All") : label(k), k, k === offerTab ? "on" : "")).join("")}</div>` +
      filtered(
        rows
          .map((o) => {
            const lead = data.leads.find((l) => l.id === o.lead_id);
            const job = delivery.items?.[o.id];
            const disabled =
              job || services.messages?.[o.id] ||
              delivery.unavailable ||
              o.status === "recorded" ||
              !lead ||
              !eligible(lead);
            return `<section data-search="${esc(o.company + " " + o.domain_name)}" data-related="${esc(o.domain_name)}" id="offer-${o.id}"><div class="row"><h3>${esc(o.company)} · ${label(o.kind)}</h3>${badge(o.status)}</div><p>${esc(o.domain_name)} ${esc(o.recorded_at?.slice(0, 10))}</p><form class="stack" data-offer="${o.id}"><textarea aria-label="${label("draft")}" class="draft" name="draft" dir="auto" maxlength="3000" required ${disabled ? "readonly" : ""}>${esc(o.draft)}</textarea>
 ${disabled ? "" : `<div class="flex">${submit()}${btn("copy", t("نسخ", "Copy"), o.id)}${btn("record", t("تسجيل تواصل سابق", "Log external contact"), o.id)}</div>`}</form>${deliveryControls(o, lead, job)}${subscriberControl(o,lead)}</section>`;
          })
          .join(""),
      )
    );
  }
  function negotiations() {
    return (
      (data.leads.length
        ? `<section><h2>${t("تسجيل مفاوضة", "Log a negotiation")}</h2><form id="negotiation" class="fields">${choose(
            "lead_id",
            label("leads"),
            data.leads.map((l) => [l.id, l.company + " · " + l.domain_name]),
            focusId,
          )}${status(["open", "won", "lost"], "open")}<label class="full">${t("ملاحظات", "Notes")}<textarea name="notes" dir="auto" required maxlength="3000"></textarea></label>${submit()}</form></section>`
        : `<section>${btn("go", label("leads"), "leads")}</section>`) +
      filtered(
        data.negotiations
          .map(
            (n) =>
              `<section data-search="${esc(n.company + " " + n.domain_name)}"><div class="row"><h3>${esc(n.company)}</h3>${badge(n.status)}</div><small>${esc(n.domain_name)} · ${esc(n.created_at.slice(0, 10))}</small><p dir="auto">${esc(n.notes)}</p><details><summary>${t("تعديل", "Edit")}</summary><form class="stack" data-note="${n.id}">${status(["open", "won", "lost"], n.status)}<textarea name="notes" required dir="auto" maxlength="3000" aria-label="${label("negotiations")}">${esc(n.notes)}</textarea>${submit()}</form></details></section>`,
          )
          .join(""),
      )
    );
  }
  const views = {
    home,
    domains,
    research,
    leads,
    offers,
    negotiations,
    due: () =>
      `<section><h2>${label("due")}</h2><p>${t("حدّد موعدًا من سجل العميل. اضغط على التاريخ لفتح السجل.", "Schedule from a lead record. Select the date to open it.")}</p>${dueList(scheduled())}</section>`,
  };
  function center() {
    return `<div class="miniTabs flex centerNav">${["offers", "due", "negotiations"].map((k) => btn("go", label(k), k, k === page ? "on" : "", k)).join("")}</div>`;
  }
  function render() {
    document.documentElement.dir = t("rtl", "ltr");
    document.documentElement.lang = lang;
    document.title =
      "Brainixy · " +
      (user
        ? label(page)
        : mode === "landing"
          ? t("تسويق الدومينات", "Domain marketing")
          : label(mode));
    if (!user) {
      root.innerHTML = mode === "landing" ? landing() : login();
      return;
    }
    const inCenter = ["offers", "due", "negotiations"].includes(page);
    const nav = (k) => btn("go", label(k), k, k === page ? "on" : "", k);
    root.innerHTML = `<div class="layout"><aside>${btn("go", brand, "home", "logo")}<nav>${Object.keys(views).map(nav).join("")}</nav>
    <div class="account"><small>${esc(user.email)}</small></div>${btn("exit", t("تسجيل الخروج", "Sign out"), "", "", "logout")}</aside>
    <main><header class="row"><h2>${inCenter ? t("مركز التواصل", "Outreach center") : label(page)}</h2><div class="flex controls">${page === "home" ? btn("export", t("تصدير", "Export"), "", "export", "download") : ""}${themeButton()}${language()}${btn("exit", "", "", "mobileExit", "logout").replace("<button ", '<button aria-label="' + t("خروج", "Sign out") + '" ')}</div></header>
    <div class="stack content">${inCenter ? center() : ""}${views[page]()}</div>
    </main><nav class="bottom">${["home", "domains", "research", "leads", "offers"].map((k) => btn("go", k === "home" ? t("الرئيسية", "Home") : k === "research" ? t("الوكيل", "Agent") : k === "offers" ? t("التواصل", "Outreach") : label(k), k, k === page || (k === "offers" && inCenter) ? "on" : "", k)).join("")}</nav></div>`;
    if (focusId)
      document
        .getElementById((page === "leads" ? "lead-" : "offer-") + focusId)
        ?.scrollIntoView({ block: "center" });
  }

  function go(target, id = "") {
    page = target;
    focusId = id;
    render();
    window.scrollTo(0, id ? window.scrollY : 0);
  }
  async function query(q) {
    const { error, data } = await q;
    if (error) throw error;
    return data;
  }
  async function refresh() {
    const uid = user?.id,
      next = blank();
    await Promise.all(
      Object.keys(next).map(async (k) => {
        for (let from = 0; ;) {
          const rows = await query(
            db
              .from(k)
              .select("*")
              .eq("user_id", uid)
              .order("created_at", { ascending: false })
              .order("id")
              .range(from, from + 499),
          );
          next[k].push(...rows);
          if (rows.length < 500) break;
          from += rows.length;
        }
      }),
    );
    const [mailbox, plan, extras] = await Promise.all([
      db.rpc("outreach", { op: "list" }),
      db.rpc("marketing_access"),
      commerce("state").catch(()=>({unavailable:true})),
    ]);
    if (uid === user?.id) {
      services=extras;
      setTimeout(autoCheck,1000);
      access = plan.error ? null : plan.data;
      delivery = mailbox.error ? { unavailable: true } : mailbox.data || {};
      data = next;
      render();
    }
  }
  async function save(table, fields, id) {
    const q = db.from(table);
    const row = await query(
      (id ? q.update(fields).eq("id", id) : q.insert(fields)).select().single(),
    );
    await refresh();
    message(t("تم الحفظ", "Saved"));
    return row;
  }
  function validateDraft(s, domain) {
    if (!s.trim() || hasPrice(s, domain))
      fail(
        t(
          "اكتب عرضًا بلا أسعار أو مبالغ أو أرقام منفصلة. راجع جملة الملاءمة.",
          "Remove prices, amounts and standalone numbers. Check the fit sentence.",
        ),
      );
  }
  const association = (l) => ({
    lead_id: l.id,
    company: l.company,
    domain_name: l.domain_name,
  });
  async function addLead(fields) {
    const lead = await save("leads", fields);
    if (!delivery.enabled || !eligible(lead) || lead.status !== "new") return;
    // A draft is independent of authorization. Only the review dialog queues it.
    try {
      const draft = offer({ name: lead.domain_name }, lead, writingLanguage());
      validateDraft(draft, lead.domain_name);
      await save("offers", { ...association(lead), draft, kind: "initial" });
      message(
        /\p{Script=Arabic}/u.test(lead.fit || "")
          ? t("حُفظ العرض بالإنجليزية دون الجملة العربية. خصّصه قبل الموافقة.", "English draft saved without the Arabic sentence. Personalize it before approval.")
          : t("حُفظ عرض بالإنجليزية للمراجعة. لم يُرسل.", "English draft saved for review. Nothing was sent."),
      );
    } catch {
      message(t("حُفظ العميل. تحقّق من المسودة في العروض وراجع بيانات العميل.", "Lead saved. Check Offers for a draft and review the lead details."), true);
    }
  }
  function cleanUrl(url) {
    if (!url) return null;
    if (!safeUrl(url))
      fail(
        t("أدخل رابط HTTP أو HTTPS صحيحًا", "Enter a valid HTTP or HTTPS URL"),
      );
    return safeUrl(url);
  }
  async function handleForm(form) {
    const f = Object.fromEntries(new FormData(form));
    for (const k in f) if (typeof f[k] === "string" && !["password","repeat"].includes(k)) f[k] = f[k].trim();
    if (form.id === "forgot" && mode === "forgot") {
      if (cooldownSeconds(Number(sessionStorage.getItem(cooldownKey)))) return;
      authEmail = f.email;
      await query(db.auth.resetPasswordForEmail(authEmail,{redirectTo:location.origin + "/"}));
      startCooldown();
      recoveryRequested = true;
      render();
      return;
    }
    if (form.id === "recover" && mode === "recover" && recoveryUser) {
      if (f.password !== f.repeat) fail(t("كلمتا المرور غير متطابقتين.","Passwords do not match."));
      const verified = (await query(db.auth.getUser())).user;
      if (verified.id !== recoveryUser) fail(t("تغيّر الحساب. اطلب رابطًا جديدًا.","Account changed. Request a fresh link."));
      await query(db.auth.updateUser({password:f.password}));
      form.reset();
      await query(db.auth.signOut({scope:"local"}));
      reset();
      mode = "login";
      render();
      message(t("تم الحفظ. سجّل الدخول بكلمة المرور الجديدة.","Password saved. Sign in with your new password."));
      return;
    }
    const a = form.dataset;
    if(form.id==="ahrefsReport"){
      const file=f.report;
      if(!file || file.size>5000000) fail(t("اختر ملفًا حتى ٥ ميغابايت.","Use a file up to 5 MB."));
      const bytes=new Uint8Array(await file.arrayBuffer());
      const text=new TextDecoder(bytes[0]===255 && bytes[1]===254?"utf-16le":"utf-8").decode(bytes);
      const result=ahrefsReport(text,(inspected||{name:"solarnest.com"}).name);
      form.querySelector("p").textContent=result.rating!==null ? t("حسب الملف","From file")+" · DR "+result.rating+"/100"
        :result.pages ? t("صفحات مُحيلة","Referring pages")+" "+result.pages+" · "+t("نطاقات","Domains")+" "+result.domains
        :t("لم نجد بيانات مطابقة للاسم. استخدم تقريرًا بعناوين إنجليزية.","No matching rows. Use a report with English columns.");
      return;
    }
    if(form.id==="comps"){
      const r=priceBand(inspected,f.sales);
      form.querySelector("p").textContent=r
        ? t("الوسيط ","Median ")+"$"+r.mid+t(" · نطاق النصف الأوسط "," · Middle 50% ")+"$"+r.low+" – $"+r.high
        : t("أدخل ثلاثة أسعار موجبة على الأقل، دون فواصل آلاف.","Enter at least three positive sale prices without thousands separators.");
      return;
    }
    if (form.id === "inspect") {
      const report = nameReport(f.domain, sectors);
      if (!report) fail(t("اكتب دومينًا صحيحًا مثل solarnest.com","Enter a valid domain like solarnest.com"));
      inspected = report;
      showLab();
      return;
    }
    if (form.id === "generate") {
      const next = ideas.length && seed === f.seed && suffix === f.ext ? (ideaRound+1)%3 : 0;
      const list = generateNames(f.seed, f.ext, next);
      if (!list.length) fail(t("اكتب كلمة إنجليزية من حرفين إلى ٣٠ حرفًا.","Use a keyword of 2 to 30 English letters."));
      seed = f.seed;
      suffix = f.ext;
      ideas = list;
      ideaRound = next;
      showLab();
      return;
    }
    if (form.id === "confirmEmail") {
      if (cooldownSeconds(Number(sessionStorage.getItem(cooldownKey)))) return;
      authEmail = f.email;
      await query(
        db.auth.resend({
          type: "signup",
          email: authEmail,
          options: { emailRedirectTo: location.origin + "/" },
        }),
      );
      startCooldown();
      confirmationState = "requested";
      render();
      return;
    }
    if (form.id === "auth") {
      const signup = mode === "signup";
      if (
        signup &&
        cooldownSeconds(Number(sessionStorage.getItem(cooldownKey)))
      )
        return;
      authEmail = f.email;
      const auth = await query(
        signup
          ? db.auth.signUp({
              ...f,
              options: { emailRedirectTo: location.origin + "/" },
            })
          : db.auth.signInWithPassword(f),
      );
      if (!auth.session) {
        mode = "confirm";
        confirmationState = "pending";
        startCooldown();
        form.reset();
        render();
        window.scrollTo(0, 0);
        return;
      }
      authEmail = "";
      user = auth.user;
      form.reset();
      return refresh();
    }
    if (form.id === "domain" || a.domain) {
      if (!a.domain) {
        f.name = f.name.toLowerCase();
        if (!domainPattern.test(f.name))
          fail(
            t(
              "أدخل دومينًا صحيحًا مثل example.com",
              "Enter a valid domain like example.com",
            ),
          );
      }
      f.purchase_url = cleanUrl(f.purchase_url);
      return save("domains", f, a.domain);
    }
    if (form.id === "lead" || a.lead) {
      if (!f.fit || (!a.lead && !f.company))
        fail(t("أكمل الحقول المطلوبة", "Complete the required fields"));
      f.website = cleanUrl(f.website);
      f.contact_email = f.contact_email.toLowerCase() || null;
      if (a.lead) f.follow_up = f.follow_up || null;
      return a.lead ? save("leads", f, a.lead) : addLead(f);
    }
    if (form.id === "negotiation" || a.note) {
      if (!a.note)
        Object.assign(
          f,
          association(data.leads.find((l) => l.id === f.lead_id)),
        );
      return save("negotiations", f, a.note);
    }
    if (a.offer) {
      validateDraft(
        f.draft,
        data.offers.find((o) => o.id === a.offer).domain_name,
      );
      return save("offers", f, a.offer);
    }
    if (form.id === "research") return askAgent(f);
  }
  function reset() {
    recoveryUser = "";
    recoveryRequested = false;
    authEmail = "";
    services={};lastSync=0;
    inspected = null;
    lookup = {};
    ideas = [];
    seed = "";
    chat = [];
    selectedSector = "";
    selectedDomain = "";
    consent = false;
    useAI = false;
    offerTab = "all";
    user = null;
    data = blank();
    access = null;
    delivery = {};
    results = null;
    focusId = "";
    page = "home";
    mode = "landing";
    render();
  }
  async function action(b) {
    const { action: k, id } = b.dataset;
    if(k==="wikiLinks"){
      const box=b.closest("details").querySelector('div[role="status"]');
      box.textContent=t("جارٍ الفحص…","Checking…");
      const report=await referenceSample(id);
      box.innerHTML=`<small>${report.failed===4?t("تعذّر الفحص","Check unavailable"):t("صفحات تشير للدومين","Referring pages")+" · "+report.items.length+(report.failed?t(" · عيّنة جزئية"," · Partial result"):"")}</small>`+
        report.items.map(row=>link(row.source,row.title)).join("");
      return;
    }
    if(k==="challenge"){
      const r=await commerce(k,{id});
      b.parentNode.innerHTML=`<p>${t("أضف سجل DNS من نوع TXT عند مزوّد الدومين ثم ارجع للتحقق. لا تحذف أي سجلات أخرى.","Add this TXT record at your DNS provider, then verify. Keep existing records.")}</p>
        <b>${t("الاسم","Name")}</b><code dir="ltr">${esc(r.host)}</code>
        <b>${t("القيمة","Value")}</b><code dir="ltr">${esc(r.value)}</code>
        <small>${t("رابط الشراء الذي سيظهر للعامة","Public purchase link")}</small><bdi>${esc(r.url)}</bdi>
        ${btn("publish",t("تحقّق وانشر في السوق","Verify and publish"),id,"primary")}`;
      return;
    }
    if(k==="publish" || k==="unpublish"){
      const box=b.closest(".marketBox");
      const fields=k==="publish"?{value:box.querySelectorAll("code")[1].textContent,url:box.querySelector("bdi").textContent}:{};
      await commerce(k,{id,...fields});
      await refresh();
      message(k==="publish"?t("نُشرت صفحة الدومين.","Listing published."):t("تم سحب الإعلان.","Listing withdrawn."));
      return;
    }
    if(k==="google")return beginGoogle();
    if(k==="sync")return checkReplies(true);
    if(k==="disconnect"){
      if(!confirm(t("فصل Gmail وإيقاف فحص الردود لهذا الحساب؟","Disconnect Gmail and stop monitoring this account?")))return;
      const result=await commerce("disconnect");
      await refresh();
      message(result.revoked?t("تم فصل Gmail.","Gmail disconnected."):t("حذفنا الربط محليًا. ألغِ صلاحيات التطبيق من حساب Google أيضًا.","Connection removed. Also revoke access in Google settings."));
      return;
    }
    if(k==="subscribe"){
      const {url}=await commerce("checkout",{plan:id});
      if(new URL(url).origin!=="https://www.paypal.com")throw Error();
      location.assign(url);return;
    }
    if(k==="closeMail")return b.closest("dialog").close();
    if(k==="mailReview"){
      const o=data.offers.find(v=>v.id===id);
      const lead=data.leads.find(l=>l.id===o.lead_id);
      if(document.querySelector("#offer-"+id+" textarea").value!==o.draft)fail(t("احفظ تعديلاتك أولًا.","Save changes first."));
      validateDraft(o.draft,o.domain_name);
      const dialog=document.createElement("dialog");
      dialog.className="planDialog";
      dialog.innerHTML=`<div class="stack"><h3>${t("مراجعة رسالة واحدة","Review one email")}</h3>
      <bdi>${esc(services.mail)} → ${esc(lead.contact_email)}</bdi><pre dir="auto">${esc(o.draft)}</pre>
      <label class="check"><input type="checkbox" required>${t("أوافق على إرسال هذا النص لهذا المستلم فقط.","I approve this exact message to this recipient only.")}</label>
      <div class="flex">${btn("mailSend",t("إرسال الآن","Send now"),id,"primary")}${btn("closeMail",t("إلغاء","Cancel"))}</div></div>`;
      dialog.snapshot={id,domain:o.domain_name,draft:o.draft,address:lead.contact_email,approved:true};
      root.append(dialog);
      dialog.addEventListener("close",()=>dialog.remove(),{once:true});
      dialog.showModal();return;
    }
    if(k==="mailSend"){
      const dialog=b.closest("dialog");
      if(!dialog.querySelector("input").reportValidity())return;
      const payload=dialog.snapshot;
      dialog.close();
      let ok=false;
      try{ok=(await commerce("deliver",payload)).sent===true;}catch{}
      await refresh();
      message(ok?t("أكّد Gmail الإرسال.","Gmail confirmed delivery."):t("لم يتأكد الإرسال. راجع مجلد المرسلة ولا تكرّر المحاولة.","Unconfirmed. Check Sent and do not retry."),!ok);
      return;
    }
    if (k === "saleAr" || k === "saleEn") {
      const domain = active().find(d => d.id === id);
      const language = k === "saleAr" ? "ar" : "en";
      const html = domain && salePage(domain,language);
      if (!html) fail(t("تحقّق من الدومين ورابط الشراء.","Check the domain and purchase URL."));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([html],{type:"text/html;charset=utf-8"}));
      a.download = domain.name + "-" + language + ".html";
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      return;
    }
    if (k === "labTab" || k === "labIdeas") {
      labTab = k === "labIdeas" ? "generate" : id;
      if (k === "labIdeas") {
        seed = id.replace(/[^a-z]/g,"").slice(0,30);
        suffix = inspected?.name.endsWith(".net") ? "net" : "com";
        ideaRound = 0;
        ideas = generateNames(seed, suffix);
      }
      showLab();
      return;
    }
    if (k === "rdap") {
      b.textContent = t("جارٍ الفحص…","Checking…");
      lookup[id] = await registration(id);
      b.outerHTML = checkRegistration(id);
      return;
    }
    if (k === "policy") return showPolicy(id);
    if (k === "closePolicy") return b.closest("dialog").close();
    if (k === "plans") return showPlans();
    if (k === "closePlans") return b.closest("dialog").close();
    if (k === "refreshPlan") return refresh();
    if (k === "theme") {
      const html = document.documentElement;
      html.dataset.theme = html.dataset.theme === "dark" ? "light" : "dark";
      localStorage.setItem("brainixy-theme", html.dataset.theme);
      b.outerHTML = themeButton();
      return;
    }
    if (k === "landing" || k === "jump") {
      authEmail = "";
      if (mode !== "landing") {
        mode = "landing";
        render();
      }
      document.getElementById(id || "top").scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
      return;
    }
    if (k === "tour") {
      tour = Number(id);
      render();
      if (matchMedia("(max-width:720px)").matches)
        root.querySelector(".example").scrollIntoView({ block: "nearest" });
      return;
    }
    if (k === "offerTab") {
      offerTab = id;
      focusId = "";
      render();
    }
    if (k === "metric") {
      metric = id;
      render();
    }
    if (k === "related") {
      const [target, domain] = id.split("|");
      offerTab = "all";
      go(target);
      const filter = root.querySelector(".filter");
      filter.value = domain;
      filterRows(domain, true);
      filter.scrollIntoView({ block: "center" });
    }
    if (k === "market") {
      pickDomain(id);
      go("research");
    }
    if (k === "clearChat") {
      pickDomain(selectedDomain);
      render();
    }
    if (k === "prompt") {
      return askAgent({ prompt: id });
    }
    if (k === "language") {
      const fromFooter = !!b.closest("footer");
      // Both languages use the same form order and option values.
      const fields = "input:not([type=password]):not([type=file]), textarea, select";
      const previous = Array.from(root.querySelectorAll(fields));
      const expanded = Array.from(
        root.querySelectorAll("details"),
        (el) => el.open,
      );
      lang = t("en", "ar");
      localStorage.setItem("brainixy-lang", lang);
      render();
      root.querySelectorAll(fields).forEach((el, i) => {
        const old = previous[i];
        if (!old || el.name !== old.name || el.type !== old.type) return;
        if (el.type === "checkbox") el.checked = old.checked;
        else el.value = old.value;
        if (el.name === "filter" && el.value) filterRows(el.value);
      });
      root
        .querySelectorAll("details")
        .forEach((el, i) => (el.open = !!expanded[i]));
      if (fromFooter) {
        const toggle = root.querySelector(".langSwitch");
        toggle.focus({ preventScroll: true });
        root.querySelector("footer").scrollIntoView({ block: "end" });
      }
    }
    if (k === "go") go(id);
    if (k === "mode") {
      authEmail = root.querySelector(".login [name=email]")?.value.trim() || "";
      confirmationState = "ready";
      recoveryRequested = false;
      mode = id;
      render();
      window.scrollTo(0, 0);
    }
    if (k === "exit") {
      await query(db.auth.signOut({ scope: "local" }));
      reset();
    }
    if (k === "lead") go("leads", id);
    if (k === "note") go("negotiations", id);
    if (k === "viewOffer") {
      offerTab = "all";
      go("offers", id);
    }
    if (k === "moreCompanies" && results) {
      if (!consent) fail(t("فعّل الموافقة على البحث أولًا.", "Enable public research first."));
      return askAgent({more:true});
    }
    if (["batch","filterFresh","filterContacts"].includes(k) && results) {
      if (k === "batch") {
        Object.assign(results, results.batches[Number(id)], {current:Number(id), onlyEmail:false, onlyNew:false});
      } else if (k === "filterFresh") results.onlyNew = !results.onlyNew;
      else results.onlyEmail = !results.onlyEmail;
      render();
      root.querySelector(".researchTools")?.scrollIntoView({block:"nearest"});
      return;
    }
    if (k === "prepareDrafts" && delivery.enabled) {
      const prospects = newDrafts();
      if (!prospects.length) return;
      const portfolio_name = results.domain;
      await query(db.rpc("prepare_contact_drafts", { portfolio_name, prospects }));
      await refresh();
      offerTab = "draft";
      go("offers");
      return showGroup(portfolio_name);
    }
    if (k === "reviewGroup") return showGroup(id);
    if (k === "approveGroup") return b.closest("dialog").queueSelected();
    if (k === "addLead") {
      const r = results.items[Number(id)];
      await addLead({
        domain_name: results.domain,
        ...contactFields(r),
      });
    }
    if (k === "createOffer") {
      const l = data.leads.find((x) => x.id === id),
        follow = l.status !== "new";
      const draft = offer({ name: l.domain_name }, l, writingLanguage(), follow);
      validateDraft(draft, l.domain_name);
      const row = await save("offers", {
        ...association(l),
        kind: follow ? "follow" : "initial",
        draft,
      });
      offerTab = "all";
      go("offers", row.id);
    }
    if (k === "reloadDelivery") return refresh();
    if (k === "closeDelivery") return b.closest("dialog").close();
    if (k === "reviewDelivery") {
      const o = data.offers.find((x) => x.id === id);
      const draft = document
        .getElementById("offer-" + id)
        .querySelector("textarea").value;
      if (draft !== o.draft)
        fail(
          t(
            "احفظ تعديلاتك أولًا ثم راجع العرض.",
            "Save changes before reviewing the offer.",
          ),
        );
      validateDraft(draft, o.domain_name);
      if (
        !/^(Subject|الموضوع): [^\r\n]{1,180}\n\n\S/u.test(draft) ||
        !draft.includes(o.domain_name)
      )
        fail(
          t(
            "ابدأ بسطر «الموضوع: عنوان الرسالة» واترك سطرًا فارغًا قبل النص. تأكد من وجود اسم الدومين.",
            "Start with “Subject: Your title”, a blank line and your message. Include the domain name.",
          ),
        );
      const lead = data.leads.find((x) => x.id === o.lead_id);
      message(t("جارٍ التحقق من نطاق البريد…", "Checking mail routing…"));
      await verifyRecipient(lead);
      toast.hidden = true;
      return showDelivery(o, lead);
    }
    if (k === "approveDelivery" || k === "cancelDelivery") {
      const args = { op: "cancel", target: id };
      if (k === "approveDelivery") {
        const dialog = b.closest("dialog"),
          box = dialog.querySelector("input");
        if (!box.checked) {
          box.required = true;
          box.reportValidity();
          return;
        }
        const o = data.offers.find((x) => x.id === id);
        args.op = "approve";
        args.content = o.draft;
        args.address = data.leads.find((x) => x.id === o.lead_id).contact_email;
        dialog.close();
      }
      const { error } = await db.rpc("outreach", args);
      focusId = id;
      await refresh();
      if (error) {
        if (["BX001", "BX002", "BX403", "23505", "42501"].includes(error.code))
          throw error;
        fail(
          t(
            "تعذّر تأكيد العملية. حدّث الحالة قبل أي محاولة أخرى.",
            "Could not verify the action. Refresh status before trying again.",
          ),
        );
      }
      message(
        args.op === "cancel"
          ? t("أُلغي الإرسال", "Sending cancelled")
          : t("بانتظار الإرسال عبر Gmail", "Queued for Gmail delivery"),
      );
      return;
    }
    if (k === "copy" || k === "record") {
      const draft = b.form.elements.draft.value.trim();
      validateDraft(draft, data.offers.find((o) => o.id === id).domain_name);
      if (k === "copy") {
        await navigator.clipboard.writeText(draft);
        message(t("نُسخت المسودة", "Draft copied"));
      } else if (
        confirm(
          t(
            "هل تم التواصل خارج المنصة؟ سيُقفل العرض دون إرسال أي رسالة.",
            "Already contacted outside Brainixy? This locks the draft without sending anything.",
          ),
        )
      )
        await save("offers", { draft, status: "recorded" }, id);
    }
    if (k === "export") {
      const link = document.createElement("a");
      link.download = "brainixy-data.json";
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    }
  }
  async function run(fn) {
    if (busy) return;
    busy = true;
    root.setAttribute("aria-busy", "true");
    const researchForm = root.querySelector("#research");
    if (researchForm) researchForm.inert = true;
    toast.hidden = true;
    const notice = root.querySelector(".authNotice");
    if (notice) notice.hidden = true;
    root.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      await fn();
    } catch (e) {
      if (e.code === "email_not_confirmed" && mode === "login") {
        mode = "confirm";
        confirmationState = "pending";
        render();
        return;
      }
      if (e.code === "over_email_send_rate_limit") startCooldown();
      const errors = {
        weak_password: t(
          "اختر كلمة مرور أقوى من ٨ أحرف على الأقل.",
          "Use a stronger password with at least 8 characters.",
        ),
        signup_disabled: t(
          "التسجيل غير متاح حاليًا.",
          "New registrations are currently unavailable.",
        ),
        user_already_exists: t(
          "جرّب تسجيل الدخول إذا كان لديك حساب.",
          "If you have an account, try signing in.",
        ),
        BX403: t("هذه الخطة لا تشمل تسويق الدومين. راجع الخطط في المحفظة.", "This domain is outside your plan. Check plans in your portfolio."),
        BX001: t(
          "تغيّرت حالة الإرسال. راجع الحالة قبل أي تواصل.",
          "Delivery status changed. Check before contacting this recipient.",
        ),
        BX002: t(
          "راجع عنوان المستلم ونص العرض وحالة العميل. تأكد من خلو النص من الأسعار.",
          "Check the recipient, draft and lead status. Remove any pricing.",
        ),
        42501: t(
          "الإرسال غير متاح لهذا الحساب.",
          "Delivery is unavailable for this account.",
        ),
        23505: t(
          "الدومين أو الشركة أو البريد أو العرض مسجّل بالفعل.",
          "Domain, company, email or offer already exists.",
        ),
        email_address_not_authorized: t(
          "خدمة التأكيد الحالية تتيح التسجيل لعناوين فريق المشروع فقط.",
          "Confirmation email is currently restricted to project team members.",
        ),
        email_address_invalid: t(
          "لا تقبل خدمة التسجيل هذا العنوان.",
          "This address is unavailable for registration.",
        ),
        invalid_credentials: t(
          "تحقّق من البريد وكلمة المرور.",
          "Check your email and password.",
        ),
        email_not_confirmed: t(
          "أكّد بريدك الإلكتروني أولًا.",
          "Confirm your email first.",
        ),
        over_email_send_rate_limit: t(
          "بلغت خدمة التأكيد حدّ الإرسال المؤقت. انتظر قبل المحاولة مجددًا، أو سجّل الدخول إذا أكّدت بريدك سابقًا.",
          "The email service reached its temporary limit. Try again later or sign in if you already confirmed your email.",
        ),
        P0001: t(
          "هذا العميل غير متاح للتواصل أو لديه عرض سابق.",
          "Contact restricted or already recorded.",
        ),
      };
      const detail =
        e.ui ||
        errors[e.code] ||
        t(
          "تعذّر إتمام العملية. تحقق من البيانات والاتصال ثم حاول مجددًا.",
          "Operation failed. Check your details and connection, then retry.",
        );
      const alert = root.querySelector(".authNotice");
      if (alert) {
        alert.textContent = detail;
        alert.hidden = false;
        alert.scrollIntoView({ block: "nearest" });
      } else message(detail, true);
    } finally {
      busy = false;
      if (researchForm) researchForm.inert = false;
      root.removeAttribute("aria-busy");
      root.querySelectorAll("button").forEach((b) => (b.disabled = false));
      updateCooldown();
    }
  }
  root.addEventListener("change", (e) => {
    const el = e.target;
    if (el.id === "period") {
      period = Number(el.value);
      render();
    }
    if (el.form?.id !== "research") return;
    if (el.name === "domain_name") {
      pickDomain(el.value);
      render();
    }
    if (el.name === "market") {
      market = el.value;
      results = null;
      root.querySelector(".matches")?.remove();
    }
    if (el.name === "term") {
      selectedSector = el.value;
      if (results && results.term !== selectedSector) {
        results = null;
        root.querySelector(".matches")?.remove();
      }
    }
    if (el.name === "ai") useAI = el.checked;
    if (el.name === "consent") consent = el.checked;
  });
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-action]");
    if (b) run(() => action(b));
  });
  root.addEventListener("submit", (e) => {
    e.preventDefault();
    run(() => handleForm(e.target));
  });
  function filterRows(term, exact = false) {
    const rows = root.querySelectorAll("[data-search]");
    let count = 0;
    for (const el of rows) {
      el.hidden = exact
        ? el.dataset.related !== term
        : !el.dataset.search.toLowerCase().includes(term.toLowerCase().trim());
      if (!el.hidden) count++;
    }
    root.querySelector(".noResults").hidden = count > 0;
  }
  root.addEventListener("input", (e) => {
    if (e.target.name === "filter") filterRows(e.target.value);
  });
  db.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY" && session?.user) {
      recoveryUser = session.user.id;
      authEmail = session.user.email;
      user = null;
      mode = "recover";
      render();
    }
    if (event === "SIGNED_OUT") reset();
  });
  document.documentElement.dataset.theme =
    localStorage.getItem("brainixy-theme") === "light" ? "light" : "dark";
  run(async () => {
    [sectors, markets] = await Promise.all(["sectors", "markets"].map(file =>
      fetch("supabase/functions/prospects/" + file + ".json").then(r => r.json()).catch(() => ({}))));
    const { session } = await query(db.auth.getSession());
    if (!session) {
      services=await commerce("config").catch(()=>({}));
      if (recoveryLink) mode = "forgot";
      render();
      return;
    }
    try {
      const verified = (await query(db.auth.getUser())).user;
      if (recoveryUser) {
        recoveryUser = verified.id;
        authEmail = verified.email;
        mode = "recover";
        render();
        return;
      }
      user = verified;
      const connected=await finishConnect().catch(()=>false);
      await refresh();
      if(oauthReturn)message(connected?t("تم ربط Gmail.","Gmail connected."):t("تعذّر الربط. اختر نفس بريد حسابك وامنح الصلاحيات المطلوبة.","Connection failed. Use your account email and grant the requested permissions."),!connected);
      if(paymentReturn)message(paid()?t("تم تفعيل الاشتراك.","Subscription active."):t("لم يتأكد الدفع بعد. تحقق من PayPal قبل إعادة المحاولة.","Payment not yet confirmed. Check PayPal before trying again."));
    } catch (e) {
      reset();
      throw e;
    }
  });
}
