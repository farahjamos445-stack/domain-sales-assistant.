import assert from "node:assert/strict";
import { parseContacts, routable, enrich, checkMX } from "./supabase/functions/prospects/contacts.mjs";
import { search } from "./supabase/functions/prospects/search.mjs";
const site = new URL("https://www.examplebrand.com/");
const contact = (s) => parseContacts(s, site);
assert.equal(contact('<a href="/en/contact-us/">Contact us</a>').next, "https://www.examplebrand.com/en/contact-us/");
assert.equal(contact('<a href="https://other.com/contact">Contact us</a>').next, undefined);
assert.equal(contact('<a href="mailto:Hello%40exampleBrand.com?subject=hello">Mail</a>').email, "hello@examplebrand.com");
assert.equal(contact('sales@examplebrand.com <p>business&#64;examplebrand.com</p>').email, "business@examplebrand.com");
for (const text of [
  '<script>info@examplebrand.com</script>', '<!--info@examplebrand.com-->',
  'amy@examplebrand.com', 'security@examplebrand.com', 'info@similar.com',
  'not-info@examplebrand.com', 'info@examplebrand.com.fake', 'no-reply@examplebrand.com',
  '<input placeholder="info@examplebrand.com"/>', 'support@examplebrand.com',
  '<a href="mailto:hello@examplebrand.com,abc@other.com">Send</a>',
  '<a href="mailto:hello@examplebrand.com%0D%0ABcc:ab@other.com">Send</a>',
]) assert.equal(contact(text).email, null);
for (const ip of ['::1','169.254.169.254','10.0.0.2','192.168.0.1','127.0.0.1','172.20.1.1','fe80::1','::ffff:127.0.0.1','fc00::1','2001:db8::1'])
  assert.equal(routable(ip), false);
assert.equal(routable("8.8.8.8"), true);
assert.equal(routable("2606:4700::1111"), true);
const original = globalThis.fetch;
let visited = [], mx = '10 mail.examplebrand.com.', address = "8.8.8.8", redirect;
try {
  globalThis.fetch = async (input, options) => {
    const u = new URL(input);
    visited.push(u.hostname);
    assert.equal(options.headers.Authorization, undefined);
    if (u.hostname === 'en.wikipedia.org') return Response.json({query:{pages:[{
      title:"Example Brand", pageid:2, pageprops:{wikibase_item:"Q1234"}, description:"Example company", index:1,
    }]}});
    if (u.hostname === 'api.gleif.org') return Response.json({data:[]});
    if (u.hostname === 'www.wikidata.org')
      return Response.json({P856:[{rank:"normal",value:{content:site.href}}]});
    if (u.hostname === "dns.google") {
      const type = u.searchParams.get("type");
      if (type === "MX" && !mx) throw Error("DNS failure");
      const Answer = type === "A" ? [{type:1, data:address}] : type === "MX" ? [{type:15,data:mx}] : [];
      return Response.json({Status:0,Answer});
    }
    if (u.hostname === "cloudflare-dns.com") throw Error("DNS failure");
    assert.equal(u.hostname, site.hostname);
    assert.equal(options.redirect, "manual");
    if (redirect) return Response.redirect(redirect);
    return new Response(u.pathname === "/" ? '<a href="/contact">Contact</a>' : 'info@examplebrand.com',
      {headers:{'Content-Type':'text/html'}});
  };
  const {items} = await search({term:'Solar energy',lang:'en',contacts:true});
  assert.deepEqual(items[0].contact,{email:"info@examplebrand.com",website:site.href,source:site.href+"contact",state:"mx"});
  const sample = () => ({qid:"Q1234"});
  assert.equal((await enrich([sample(),sample()])).length,1);
  mx="0 .";
  assert.equal(await checkMX("examplebrand.com"),"invalid");
  assert.equal((await enrich([sample()]))[0].contact.email,undefined);
  mx=null;
  assert.equal(await checkMX("examplebrand.com"),"unavailable");
  redirect="https://anotherbrand.com/contact";
  assert.equal((await enrich([sample()]))[0].contact.state,"unavailable");
  assert.ok(!visited.includes("anotherbrand.com"));
  visited=[];redirect=null;address="127.0.0.1";
  assert.equal((await enrich([sample()]))[0].contact.state,"unavailable");
  assert.ok(!visited.includes(site.hostname));
} finally { globalThis.fetch=original; }
console.log("Public email extraction, source restrictions, deduplication and MX checks passed");
assert.equal(contact("marketing@examplebrand.com").email,"marketing@examplebrand.com");
const {registration} = (await import("./app.js")).default;
try {
  globalThis.fetch=async url => {
    if (url.includes("wikipedia")) {
      const q = new URL(url).searchParams;
      assert.equal(q.get("gsrlimit"),"240");
      return Response.json({query:{pages:Array.from({length:138},(_,i)=>({
        index:i,pageid:i,title:"Firm "+i,description:"Technology company",
      }))}});
    }
    if (url.includes("gleif")) return Response.json({data:[]});
    throw Error("unexpected provider");
  };
  const pages = [];
  for (let batch=0;batch<4;batch++) {
    const r=await search({term:"Technology",lang:"en",batch});
    assert.equal(r.hasMore,batch<3);
    assert.equal(r.items.length,30);
    pages.push(...r.items.map(i=>i.company));
  }
  assert.equal(new Set(pages).size,120);
  const active = (country, name) => ({id:"A".repeat(20),attributes:{entity:{
    status:"ACTIVE",legalName:{name},legalAddress:{country}
  }}});
  globalThis.fetch=async url=>{
    const q=new URL(url).searchParams;
    if (url.includes("wikipedia")) {
      assert.equal(q.get("gsrsearch"),"Technology company Jordan");
      return Response.json({});
    }
    assert.equal(q.get("filter[entity.legalAddress.country]"),"JO");
    return Response.json({data:[active("JO","Amman"),active("US","Boston")]});
  };
  const regional=await search({term:"Technology",lang:"en",market:"JO",country:"Jordan"});
  assert.deepEqual(regional.items.map(i=>i.company),["Amman"]);
  let calls=0;
  globalThis.fetch=async url=>{
    calls++;
    assert.equal(url,"https://rdap.verisign.com/com/v1/domain/sample.com");
    return Response.json({objectClassName:"domain",ldhName:"SAMPLE.COM"});
  };
  assert.equal(await registration("foo.com?a=1"),"unknown");
  assert.equal(await registration("foo.org"),"unknown");
  assert.equal(await registration("sample.com"),"registered");
  assert.equal(calls,1);
  globalThis.fetch=async()=>new Response(null,{status:404,headers:{"content-type":"application/rdap+json"}});
  assert.equal(await registration("sample.net"),"absent");
  globalThis.fetch=async()=>new Response(null,{status:429});
  assert.equal(await registration("sample.net"),"unknown");
} finally {globalThis.fetch=original;}
console.log("Market filtering, 120 unique results and registration status tests passed");
