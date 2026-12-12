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
    const ai = await search(args, "test");
    assert.equal(ai.engine, "gemini");
    assert.equal(ai.items.length, 1);
    assert.equal(ai.items[0].fit, "A page for panels.");
    global.fetch = async () => {
      throw Error("offline");
    };
    await assert.rejects(search(args));
  } finally {
    global.fetch = fetchOriginal;
  }
}
research()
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
