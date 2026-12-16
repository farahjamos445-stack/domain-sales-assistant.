const assert = require("node:assert/strict");
const { offer, hasPrice, domainPattern, safeUrl, esc } = require("./app");
const d = { name: "example.com", purchase_url: "https://example.com?price=50" };
const l = { company: "Example Studio", fit: "A memorable home for your work." };
for (const lang of ["ar", "en"])
  for (const follow of [true, false]) {
    const draft = offer(d, l, lang, follow);
    assert.ok(
      draft.includes(d.name) &&
        draft.includes(l.company) &&
        draft.includes(l.fit),
    );
    assert.equal(hasPrice(draft), false);
    assert.ok(!draft.includes(d.purchase_url));
  }
for (const price of [
  "سعر البيع",
  "30",
  "٣٠٠ دولار",
  "USD",
  "$",
  "100€",
  "price",
  "15 دينار",
])
  assert.ok(hasPrice(price));
for (const name of [
  "a",
  "-example.com",
  "x..io",
  "x.1",
  "x-.test",
  "https://x.io",
])
  assert.ok(!domainPattern.test(name));
assert.ok(domainPattern.test("x-y123.co.uk"));
assert.equal(safeUrl("javascript:alert(1)"), null);
assert.equal(safeUrl("https://user:password@example.com"), null);
assert.equal(safeUrl("https://example.com"), "https://example.com/");
assert.equal(esc('<img onerror="bad">'), "&lt;img onerror=&quot;bad&quot;&gt;");
async function research() {
  const { search } = await import("./supabase/functions/prospects/search.mjs");
  const args = { term: "Solar energy", lang: "en" };
  let calls = 0;
  const fetchOriginal = global.fetch;
  global.fetch = async (url, opts) => {
    calls++;
    if (url.includes("wikipedia"))
      return Response.json({
        query: {
          pages: [
            {
              title: "Solar ABC",
              description: "Solar company",
              pageid: 123,
              index: 1,
            },
          ],
        },
      });
    if (url.includes("gleif")) return Response.json({ data: [] });
    assert.ok(url.includes("generativelanguage.googleapis.com"));
    assert.ok(!opts.body.includes(d.name));
    return Response.json({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify([
                  { i: 9, fit: "Bogus" },
                  { i: 0, fit: "Costs $9" },
                  { i: 0, fit: "A page for panels." },
                ]),
              },
            ],
          },
        },
      ],
    });
  };
  try {
    const basic = await search(args);
    assert.equal(calls, 2);
    assert.equal(basic.items.length, 1);
    const fakeKey = "not-a-real-credential-for-tests";
    const normalFetch = global.fetch;
    global.fetch = async (url, opts) => {
      if (opts.method === "POST")
        assert.equal(opts.headers["x-goog-api-key"], fakeKey);
      return normalFetch(url, opts);
    };
    const ai = await search(args, ' GEMINI_API_KEY="' + fakeKey + '" ');
    assert.equal(ai.engine, "gemini");
    assert.equal(ai.items.length, 1);
    assert.equal(ai.items[0].fit, "A page for panels.");
    assert.equal((await search(args, "...1234")).reason, "INCOMPLETE_KEY");
    assert.equal(
      (await search(args, fakeKey + "\nOTHER=abc")).reason,
      "KEY_FORMAT",
    );
    global.fetch = async (url, opts) =>
      opts.method === "POST"
        ? Response.json(
            {
              error: {
                message: fakeKey,
                details: [{ reason: "API_KEY_INVALID" }],
              },
            },
            { status: 400 },
          )
        : normalFetch(url, opts);
    const fallback = await search(args, fakeKey);
    assert.equal(fallback.engine, "unavailable");
    assert.equal(fallback.reason, "API_KEY_INVALID");
    assert.equal(fallback.items.length, 1);
    assert.equal(JSON.stringify(fallback).includes(fakeKey), false);
    // A short ranking must not drop the remaining candidates.
    global.fetch = async (url, opts) => url.includes("wikipedia")
      ? Response.json({query: {pages: Array.from({length: 36}, (_, i) => ({
          title: "Firm " + i, description: "Solar company", pageid: i+1, index: i+1,
        }))}})
      : normalFetch(url, opts);
    const expanded = await search(args, fakeKey);
    assert.equal(expanded.engine, "gemini");
    assert.equal(expanded.items[0].company, "Firm 9");
    assert.equal(expanded.items.length, 30);
    assert.equal(new Set(expanded.items.map(x => x.company)).size, 30);
    assert.equal((await search(args)).items.length, 30);
    global.fetch = async () => {
      throw Error("offline");
    };
    await assert.rejects(search(args));
  } finally {
    global.fetch = fetchOriginal;
  }
}
research()
  .then(() => import("./contact-test.mjs"))
  .then(() => import("./integration-test.mjs"))
  .then(() =>
    console.log(
      "Bilingual drafts, pricing, URLs, escaping and research passed",
    ),
  )
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
assert.equal(hasPrice("Discuss 123.com", "123.com"), false);
const a = { company: "ABC", detail: "Group" },
  b = { company: "Solar Systems", detail: "US" };
assert.equal(require("./app").rankLocal([a, b], "solarhub.com")[0], b);

const { activitySeries, detectSector, draftLanguage } = require("./app");
const sectors = require("./supabase/functions/prospects/sectors.json");
assert.equal(detectSector("payexample.test", sectors), "Payments");
assert.equal(draftLanguage("ar", {}), "ar");
assert.equal(draftLanguage("ar", { enabled: false }), "ar");
for (const ui of ["ar", "en"]) {
  const lang = draftLanguage(ui, { enabled: true });
  assert.equal(lang, "en");
  for (const follow of [false, true]) {
    const draft = offer(d, { ...l, fit: "جملة عربية" }, lang, follow);
    assert.match(draft, /^Subject: [^\r\n]{1,180}\n\nHello Example Studio team,/);
    assert.doesNotMatch(draft, /\p{Script=Arabic}/u);
    assert.ok(draft.split("\n\n").slice(1).join(" ").includes(d.name));
    assert.equal(draft.includes("following up"), follow);
    assert.equal(hasPrice(draft, d.name), false);
  }
}
assert.match(offer(d, { ...l, company: "Test\nTeam" }, "en"), /^Subject: example.com for Test Team\n\n/);
assert.equal(detectSector("fintechmarket.com", sectors), "Fintech");
assert.equal(detectSector("solarhub.com", sectors), "Solar energy");
assert.equal(
  detectSector("ابحث عن شَرِكات الطاقة الشّمسيّة", sectors),
  "Solar energy",
);
assert.equal(detectSector("سوّق لي هذا الدومين", sectors), "");
assert.equal(detectSector("unknown.test", sectors), "");
const now = new Date(2026, 0, 2, 12);
const dated = (day) => ({
  created_at: new Date(2026, 0, day, 0, 1).toISOString(),
});
const series = activitySeries(
  [
    dated(-1),
    dated(0),
    dated(2),
    dated(2),
    dated(3),
    { created_at: "invalid" },
  ],
  3,
  now,
);
assert.deepEqual(series, [
  { date: "2025-12-31", count: 1 },
  { date: "2026-01-01", count: 0 },
  { date: "2026-01-02", count: 2 },
]);
assert.equal(activitySeries([], 30, now).length, 30);
const { cooldownSeconds } = require("./app");
assert.equal(cooldownSeconds(61000, 1000), 60);
assert.equal(cooldownSeconds(1001, 1000), 1);
assert.equal(cooldownSeconds(1000, 1000), 0);
assert.equal(cooldownSeconds(0, 1000), 0);
assert.equal(cooldownSeconds(NaN, 1000), 0);
const { hasPaidAccess } = require("./app");
const expires = "2026-03-31T12:00:00.000Z";
for (const plan of ["monthly","quarterly"]) {
  assert.equal(hasPaidAccess({ plan, ends_at: expires }, Date.parse(expires)-1), true);
  assert.equal(hasPaidAccess({ plan, ends_at: expires }, Date.parse(expires)), false);
  assert.equal(hasPaidAccess({ plan, ends_at: null }), false);
}
assert.equal(hasPaidAccess(null),false);
assert.equal(hasPaidAccess({plan:"free", ends_at:expires},0),false);
const { nameReport, generateNames, matchingWords, freshBatch } = require("./app");
assert.equal(nameReport("PaySila.com",sectors).sector, "Payments");
assert.equal(nameReport("PaySila.com",sectors).checks,3);
assert.equal(nameReport("payment-123.test",sectors).checks,0);
assert.equal(nameReport("a.b.com",sectors).registry,false);
assert.equal(nameReport("a.com?evil",sectors),null);
assert.equal(generateNames("<a>", "com").length,0);
assert.equal(new Set([0,1,2].flatMap(n=>generateNames("solar","net",n))).size,27);
assert.deepEqual(matchingWords({company:"PaySystems",detail:"Payment solutions"},"paysila.com"),["pay"]);
const first = [{company:"Alpha",contact:{email:"biz@a.test"}}];
assert.deepEqual(freshBatch(first,[{company:"al pha"},{company:"B",contact:{email:"BIZ@a.test"}},{company:"Gamma"}]),[{company:"Gamma"}]);
const {salePage} = require("./app");
const listing = {name:"sample.test",status:"available",purchase_url:"https://example.test/view?x=1&y=2",notes:"private_notes"};
for (const language of ["ar","en"]) {
  const html=salePage(listing,language);
  assert.ok(html.includes('lang="'+language+'"'));
  assert.ok(html.includes('href="https://example.test/view?x=1&amp;y=2"'));
  assert.ok(!html.includes("private_notes"));
}
assert.equal(salePage({...listing,purchase_url:"javascript:void(0)"},"ar"),"");
assert.equal(salePage({...listing,status:"sold"},"ar"),"");
