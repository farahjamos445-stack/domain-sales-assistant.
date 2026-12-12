"use strict";
function hasPrice(s, domain) {
  if (domain && domainPattern.test(domain)) s = s.split(domain).join(" ");
  return /[\p{Sc}]|\b(?:usd|jod|eur|aed|sar|gbp|dollars?|price|pricing|cost|euros?|pounds?|amount)\b|سعر|ثمن|تكلفة|مبلغ|دولار|ريال|دينار|يورو|درهم|(?:^|[^\p{L}\p{N}])\p{N}+(?![\p{L}\p{N}])/iu.test(
    s,
  );
}
// Rank locally. Private portfolio names never leave the application for research.
function rankLocal(items, domain) {
  const name = domain.split(".")[0].replaceAll("-", "").toLowerCase();
  const score = (item) =>
    [
      ...new Set(
        (item.company + " " + item.detail).toLowerCase().match(/[a-z]{3,}/g) ||
          [],
      ),
    ]
      .filter(
        (word) =>
          name.includes(word) &&
          !["the", "and", "inc", "ltd", "company", "group", "llc"].includes(
            word,
          ),
      )
      .reduce((n, w) => n + w.length, 0);
  return [...items].sort((a, b) => score(b) - score(a));
}
function offer(d, l, lang, follow = false) {
  const name = d.name,
    company = l.company,
    fit = l.fit || "";
  const copy =
    lang === "ar"
      ? `الموضوع: ${follow ? "متابعة بشأن" : "فرصة امتلاك"} ${name}

فريق ${company} المحترم،

${follow ? "أتابع معكم بخصوص" : "أود أن أعرض عليكم"} الدومين ${name}. ${fit}
هل يناسبكم أن نناقش إمكانية نقل ملكيته إلى ${company}؟

مع التحية،
Brainixy`
      : `Subject: ${follow ? "Following up on" : "Domain opportunity ·"} ${name}

Hello ${company} team,

${follow ? "I’m following up about" : "I’d like to introduce"} ${name}. ${fit}
Would you be open to discussing a transfer of the domain to ${company}?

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
if (typeof module !== "undefined")
  module.exports = { rankLocal, offer, hasPrice, domainPattern, safeUrl, esc };
if (typeof document !== "undefined") {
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
    mode = "login",
    busy = false,
    timer,
    results = null,
    focusId = "",
    sectors = {};
  const blank = () => ({
    domains: [],
    leads: [],
    offers: [],
    negotiations: [],
  });
  let data = blank();
  const t = (ar, en) => (lang === "ar" ? ar : en);
  const words = {
    home: ["نظرة عامة", "Overview"],
    domains: ["الدومينات", "Domains"],
    research: ["وكيل البحث", "Buyer research"],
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
  };
  const label = (k) => (words[k] ? t(...words[k]) : esc(k));
  const paths = {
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
  const brand = '<div class="brand"><img src="mark.svg" alt="">Brainixy</div>';
  const btn = (action, txt, id = "", cls = "", ico = "") =>
    `<button type="button" data-action="${action}" data-id="${esc(id)}" class="${cls}">${ico ? icon(ico) : ""}${txt}</button>`;
  const locale = () => btn("language", t("English", "العربية"));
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
    `<div class="stack">${input("filter", t("بحث", "Search"), "", "search", 'class="filter"')} ${s}</div>`;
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
  function login() {
    const signup = mode === "signup";
    return `<div class="auth"><div class="story">${brand}<img src="orbit.svg" alt=""><div><h1>${t("من اسم دومين إلى فرصة بيع", "Turn domain names into opportunities")}</h1><p>${t("اكتشف شركات مناسبة، وجهّز عروضك، وتابع كل مفاوضة من مكان واحد.", "Find relevant companies, prepare offers and track each conversation in one place.")}</p></div></div>
 <main>${locale()}<div class="login"><h1>${signup ? t("إنشاء حسابك", "Create your account") : t("مرحبًا بعودتك", "Welcome back")}</h1><p>${signup ? t("أكّد بريدك الإلكتروني للبدء.", "Confirm your email address to get started.") : t("سجّل الدخول لإدارة محفظة الدومينات.", "Sign in to manage your domain portfolio.")}</p>
 <div class="tabs">${["login", "signup"].map((k) => btn("mode", label(k), k, mode === k ? "on" : "")).join("")}</div>
 <form id="auth">${input("email", t("البريد الإلكتروني", "Email address"), "", "email", 'required autocomplete="email" placeholder="name@company.com"')}${input("password", signup ? t("كلمة المرور · ٨ أحرف على الأقل", "Password · 8 characters minimum") : t("كلمة المرور", "Password"), "", "password", signup ? 'required minlength="8" autocomplete="new-password"' : 'required autocomplete="current-password"')}${submit(label(mode))}<small>${t("تنتهي جلستك عند إغلاق علامة التبويب.", "Your session ends when you close this tab.")}</small></form></div></main></div>`;
  }
  function active() {
    return data.domains.filter((d) =>
      ["available", "reserved"].includes(d.status),
    );
  }
  function eligible(l) {
    return (
      !["won", "lost", "blocked"].includes(l.status) &&
      active().some((d) => d.name === l.domain_name)
    );
  }
  function today() {
    let now = new Date();
    return new Date(+now - now.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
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
  function home() {
    let first = !active().length;
    return `<div class="hero"><img src="orbit.svg" alt=""><div><h1>${first ? t("ابدأ بمحفظة الدومينات", "Build your portfolio") : t("اكتشف مشترين محتملين", "Find prospective buyers")}</h1><p>${first ? t("أضف دومينًا لبدء البحث عن الشركات المناسبة له.", "Add a domain to start researching potential buyers.") : t("اختر مجالًا وشاهد الشركات المرشحة ومصادرها.", "Select a sector and review companies with their sources.")}</p>${btn("go", first ? t("إضافة دومين", "Add domain") : label("research"), first ? "domains" : "research", "bright", first ? "add" : "research")}</div></div>
 <div class="stats">${["domains", "leads", "offers", "due"].map((k) => `<button data-action="go" data-id="${k}"><span class="row">${k === "due" ? t("المستحقة", "Due now") : label(k)}${icon(k)}</span><strong>${k === "due" ? scheduled().filter((l) => l.follow_up <= today()).length : data[k].length}</strong></button>`).join("")}</div>
 <div class="columns"><section><div class="row"><h3>${t("أحدث الدومينات", "Latest domains")}</h3>${btn("go", t("عرض الكل", "View all"), "domains", "link")}</div>${
   data.domains
     .slice(0, 5)
     .map((d) => item(d.name, "", badge(d.status)))
     .join("") || empty("domains", t("لم تضف أي دومين بعد", "No domains yet"))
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
    `<section>${empty("domains", t("أضف دومينًا متاحًا أولًا", "Add an available domain first"))}${btn("go", label("domains"), "domains")}</section>`;
  function domains() {
    const url = (d) =>
      input(
        "purchase_url",
        t("رابط الشراء الاختياري", "Optional purchase URL"),
        d?.purchase_url,
        "url",
        'maxlength="500"',
      );
    return (
      `<section><h2>${t("إضافة دومين", "Add domain")}</h2><form id="domain" class="fields">${input("name", t("اسم الدومين", "Domain name"), "", "text", 'required maxlength="253" placeholder="example.com"')}${url()}${submit(t("إضافة", "Add"))}</form></section>` +
      filtered(
        data.domains
          .map(
            (d) =>
              `<section data-search="${esc(d.name)}"><div class="row"><h3>${esc(d.name)}</h3>${badge(d.status)}</div>${link(d.purchase_url, t("رابط الشراء", "Purchase URL"))}<details><summary>${t("تعديل", "Edit")}</summary><form class="fields" data-domain="${d.id}">${status(["available", "reserved", "sold", "archived"], d.status)}${url(d)}${submit()}</form></details></section>`,
          )
          .join(""),
      )
    );
  }
  function research() {
    if (!active().length) return needDomain();
    const saved = new Set(
      data.leads.map((l) => l.company.toLowerCase().replace(/\s/g, "")),
    );
    return `<section><h2>${t("البحث عن مشترين", "Research potential buyers")}</h2><p>${t("اختر القطاع الأقرب لاسم الدومين. تحقّق من المصدر قبل إضافة أي شركة. الترشيح لا يعني اهتمامًا بالشراء.", "Choose a sector that matches your domain. Check the source before adding a lead. Results do not imply buying interest.")}</p>
 <form id="research" class="fields">${domainSelect(results?.domain)}${choose(
   "term",
   t("القطاع", "Sector"),
   Object.entries(sectors).map(([en, ar]) => [en, t(ar, en)]),
   results?.term,
 )}
 <label class="check full"><input type="checkbox" name="consent" required>${t("أوافق على البحث باسم القطاع فقط في ويكيبيديا وGLEIF.", "Search Wikipedia and GLEIF using the sector name only.")}</label>
 <label class="check full"><input type="checkbox" name="ai">${t("السماح لـ Gemini بترتيب النتائج العامة عند توفره. قد تستخدم Google المدخلات لتحسين خدماتها.", "Allow Gemini to rank public results when available. Google may use inputs to improve its services.")}</label>
 ${submit(t("بدء البحث", "Find companies"))}<small>${t("١٢ عملية بحث يوميًا لكل حساب. لا تُرسل بيانات عملائك أو اسم الدومين.", "12 searches per account daily. Customer records and domain names stay private.")}</small></form></section>
 ${
   results
     ? `<section><h3>${esc(results.domain)} · ${esc(t(sectors[results.term], results.term))}</h3><small>${results.engine === "gemini" ? t("مرتبة باستخدام Gemini", "Ranked by Gemini") : t("ترتيب محلي حسب كلمات الدومين، بدون Gemini", "Locally ranked by domain keywords, without Gemini")}</small>
 ${results.items.map((r, i) => item(r.company, esc(r.detail) + " · " + link(r.url, r.source) + "<br>" + esc(r.fit), saved.has(r.company.toLowerCase().replace(/\s/g, "")) ? t("محفوظ", "Saved") : btn("addLead", t("إضافة عميل", "Add lead"), i))).join("") || empty("research", t("لم نجد نتائج. جرّب قطاعًا آخر.", "No results. Try another sector."))}</section>`
     : ""
 }`;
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
          "جملة توضح ملاءمة الدومين للعميل",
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
    return `<section data-search="${esc(l.company + " " + l.domain_name + " " + (l.contact_email || ""))}" id="lead-${l.id}">
 <div class="row"><h3><bdi>${esc(l.company)}</bdi></h3>${badge(l.status)}</div>
 <p><bdi>${esc(l.domain_name)}</bdi> · <bdi>${esc(l.contact_email)}</bdi> ${link(l.website, t("الموقع", "Website"))} ${link(l.source_url, t("المصدر", "Source"))}</p>
 <p>${esc(l.fit)}</p><p>${l.follow_up ? t("المتابعة", "Follow-up") + " · " + esc(l.follow_up) : ""}</p>
 <div class="flex">${eligible(l) ? (prev ? btn("viewOffer", label(prev.status), prev.id) : btn("createOffer", label(follow ? "follow" : "initial"), l.id, "primary", "offers")) : ""}${btn("note", label("negotiations"), l.id)}</div>
 <details><summary>${t("تعديل وجدولة متابعة", "Edit and schedule follow-up")}</summary><form class="fields" data-lead="${l.id}">${contacts(l)}${input("follow_up", t("تاريخ المتابعة", "Follow-up date"), l.follow_up, "date")}${status(["new", "contacted", "negotiating", "won", "lost", "blocked"], l.status)}${submit()}</form></details></section>`;
  }
  function leads() {
    return (
      (active().length
        ? `<section><h2>${t("إضافة عميل", "Add a lead")}</h2><form id="lead" class="fields">${domainSelect()}${input("company", t("الشركة", "Company"), "", "text", 'maxlength="150" required')}${contacts()}${submit(t("إضافة العميل", "Add lead"))}</form></section>`
        : needDomain()) + filtered(data.leads.map(leadCard).join(""))
    );
  }
  function offers() {
    return (
      `<section><h3>${t("مسودات للمراجعة فقط", "Drafts for review only")}</h3><p>${t("ابدأ من صفحة العملاء. يمكنك نسخ العرض بعد المراجعة، ثم تسجيل التواصل الخارجي يدويًا. لا يرسل الموقع رسائل.", "Start from Leads. Review and copy an offer, then log any external contact manually. This site sends no messages.")}</p>${btn("go", label("leads"), "leads")}</section>` +
      filtered(
        data.offers
          .map((o) => {
            const lead = data.leads.find((l) => l.id === o.lead_id);
            const disabled =
              o.status === "recorded" || !lead || !eligible(lead);
            return `<section data-search="${esc(o.company + " " + o.domain_name)}" id="offer-${o.id}"><div class="row"><h3>${esc(o.company)} · ${label(o.kind)}</h3>${badge(o.status)}</div><p>${esc(o.domain_name)} ${esc(o.recorded_at?.slice(0, 10))}</p><form class="stack" data-offer="${o.id}"><textarea aria-label="${label("draft")}" class="draft" name="draft" dir="auto" maxlength="3000" required ${disabled ? "readonly" : ""}>${esc(o.draft)}</textarea>
 ${disabled ? "" : `<div class="flex">${submit()}${btn("copy", t("نسخ", "Copy"), o.id)}${btn("record", t("تسجيل تواصل سابق", "Log external contact"), o.id)}</div>`}</form></section>`;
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
  function render() {
    document.documentElement.dir = t("rtl", "ltr");
    document.documentElement.lang = lang;
    root.innerHTML = !user
      ? login()
      : `<div class="layout"><aside>${brand}<nav>${Object.keys(views)
          .map((k) => btn("go", label(k), k, k === page ? "on" : "", k))
          .join("")}</nav>
 <div class="account"><small>${esc(user.email)}</small></div>${btn("exit", t("خروج", "Sign out"), "", "", "logout")}</aside><main>
 <header class="row"><h2>${label(page)}</h2><div class="flex">${page === "home" ? btn("export", t("تصدير", "Export")) : ""}${locale()}</div></header>
 <div class="stack">${views[page]()}</div></main></div>`;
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
    if (uid === user?.id) {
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
    for (const k in f) if (k !== "password") f[k] = f[k].trim();
    const a = form.dataset;
    if (form.id === "auth") {
      const signup = mode === "signup";
      const auth = await query(
        signup
          ? db.auth.signUp({
              ...f,
              options: { emailRedirectTo: location.origin + "/" },
            })
          : db.auth.signInWithPassword(f),
      );
      if (!auth.session) {
        mode = "login";
        render();
        message(
          t(
            "راجع بريدك لتأكيد الحساب ثم سجّل الدخول.",
            "Check your email to confirm your account, then sign in.",
          ),
        );
        return;
      }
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
      return save("leads", f, a.lead);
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
    if (form.id === "research") {
      const { data: answer, error } = await db.functions.invoke("prospects", {
        body: { term: f.term, lang, consent: !!f.consent, ai: !!f.ai },
      });
      if (error)
        fail(
          error.context?.status === 429
            ? t("بلغت الحد اليومي للبحث", "Daily research limit reached")
            : t(
                "تعذّر البحث. أعد تسجيل الدخول أو جرّب لاحقًا.",
                "Research unavailable. Sign in again or retry later.",
              ),
        );
      if (answer.engine !== "gemini") {
        answer.items = rankLocal(answer.items, f.domain_name);
        if (lang === "ar")
          for (const r of answer.items)
            r.fit = "قد يصلح الاسم لصفحة مخصصة لمجال " + sectors[f.term] + ".";
      }
      results = { ...answer, term: f.term, domain: f.domain_name };
      render();
    }
  }
  function reset() {
    user = null;
    data = blank();
    results = null;
    focusId = "";
    page = "home";
    mode = "login";
    render();
  }
  async function action(b) {
    const { action: k, id } = b.dataset;
    if (k === "language") {
      lang = t("en", "ar");
      localStorage.setItem("brainixy-lang", lang);
      render();
    }
    if (k === "go") go(id);
    if (k === "mode") {
      mode = id;
      render();
    }
    if (k === "exit") {
      await query(db.auth.signOut({ scope: "local" }));
      reset();
    }
    if (k === "lead") go("leads", id);
    if (k === "note") go("negotiations", id);
    if (k === "viewOffer") go("offers", id);
    if (k === "addLead") {
      const r = results.items[Number(id)];
      await save("leads", {
        domain_name: results.domain,
        company: r.company,
        source_url: cleanUrl(r.url),
        fit: r.fit,
      });
    }
    if (k === "createOffer") {
      const l = data.leads.find((x) => x.id === id),
        follow = l.status !== "new";
      const draft = offer({ name: l.domain_name }, l, lang, follow);
      validateDraft(draft, l.domain_name);
      const row = await save("offers", {
        ...association(l),
        kind: follow ? "follow" : "initial",
        draft,
      });
      go("offers", row.id);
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
    toast.hidden = true;
    root.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      await fn();
    } catch (e) {
      const errors = {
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
          "تجاوزت حد رسائل التأكيد. حاول لاحقًا.",
          "Confirmation rate limit reached. Try later.",
        ),
        P0001: t(
          "هذا العميل غير متاح للتواصل أو لديه عرض سابق.",
          "Contact restricted or already recorded.",
        ),
      };
      message(
        e.ui ||
          errors[e.code] ||
          t(
            "تعذّر إتمام العملية. تحقق من البيانات والاتصال ثم حاول مجددًا.",
            "Operation failed. Check your details and connection, then retry.",
          ),
        true,
      );
    } finally {
      busy = false;
      root.removeAttribute("aria-busy");
      root.querySelectorAll("button").forEach((b) => (b.disabled = false));
    }
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-action]");
    if (b) run(() => action(b));
  });
  root.addEventListener("submit", (e) => {
    e.preventDefault();
    run(() => handleForm(e.target));
  });
  root.addEventListener("input", (e) => {
    if (e.target.name === "filter")
      root
        .querySelectorAll("[data-search]")
        .forEach(
          (el) =>
            (el.hidden = !el.dataset.search
              .toLowerCase()
              .includes(e.target.value.toLowerCase())),
        );
  });
  db.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") reset();
  });
  run(async () => {
    sectors = await fetch("supabase/functions/prospects/sectors.json")
      .then((r) => r.json())
      .catch(() => ({}));
    const { session } = await query(db.auth.getSession());
    if (!session) {
      render();
      return;
    }
    try {
      user = (await query(db.auth.getUser())).user;
      await refresh();
    } catch (e) {
      reset();
      throw e;
    }
  });
}
