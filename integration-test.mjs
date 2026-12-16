import assert from "node:assert/strict";
import { gmail, classify, replyOf, mime } from "./supabase/functions/commerce/gmail.mjs";
import { billing, validPlan, paypal } from "./supabase/functions/commerce/paypal.mjs";
import tools from "./tools.js";
const {priceBand,referenceSample}=tools;
assert.deepEqual(priceBand(null,"100 200 300"),{low:150,high:250,mid:200,count:3});
assert.equal(priceBand(null,"1 2 invalid"),null);
assert.equal(priceBand({name:"a.b.com"}),null);
for (const [text,result] of [
  ["I am not interested.","declined"],["غير مهتم","declined"],["كم السعر؟","interested"],
  ["Remove me from your list","stop"],["لا تراسلني مجددًا","stop"],["Out of office","automatic"],
  ["Thanks\nOn Mon, Bob wrote:\nAre you interested?","other"]
])assert.equal(classify(text),result);
const p={approved:true,id:"1",domain:"example.test",address:"buyer@domain.test",draft:"Subject: بيع example.test\n\nأعرض عليكم example.test للبيع."};
const decoded=Buffer.from(mime(p),"base64url").toString();
assert.equal(Buffer.from(decoded.split("\r\n\r\n")[1],"base64").toString(),p.draft.split("\n\n")[1]);
for(const x of [{approved:false},{address:"a@b.com\r\nCc: other@buyer.test"},{address:"a@b.com,b@c.com"},{draft:p.draft+" $500"}])assert.throws(()=>mime({...p,...x}));
const thread={id:"t",messages:[{id:"sent",labelIds:["SENT"],internalDate:1},
  {id:"other",internalDate:2,payload:{headers:[{name:"from",value:"other@domain.test"}]}},
  {id:"reply",internalDate:3,payload:{headers:[{name:"From",value:"Buyer <buyer@domain.test>"}],mimeType:"text/plain",body:{data:btoa("How much?")}}}]};
assert.equal(replyOf(thread,{gmail_id:"sent",recipient:p.address}).verdict,"interested");
assert.equal(replyOf(thread,{gmail_id:"sent",recipient:"a@b.test"}),null);
assert.equal(replyOf(thread,{gmail_id:"another",recipient:p.address}),null);
const env=k=>({BX_GOOGLE_ID:"test",BX_GOOGLE_SECRET:"secret",BX_MAIL_KEY:btoa("a".repeat(32)),
  BX_PAYPAL_MODE:"live",BX_PAYPAL_CLIENT:"agent",BX_PAYPAL_SECRET:"test",BX_PAYPAL_WEBHOOK:"mock",
  BX_PAYPAL_MONTHLY:"P-MONTH",BX_PAYPAL_QUARTERLY:"P-THREE"})[k];
assert.equal(billing(()=>null).enabled,false);
const plan={status:"ACTIVE",billing_cycles:[{tenure_type:"REGULAR",total_cycles:0,frequency:{interval_unit:"MONTH",interval_count:1},pricing_scheme:{fixed_price:{value:"45.00",currency_code:"USD"}}}]};
assert.ok(validPlan(plan,"monthly"));assert.ok(!validPlan(plan,"quarterly"));
const orig=globalThis.fetch;
try{
  const user={email:"seller@domain.test",id:"test"};
  let stored,sendCount=0,locked=false;
  const rpc=async(op,body)=>{
    if(op==="connect"){stored=body;return true}
    if(op==="secret")return stored;
    if(op==="reserve"){if(locked)throw Error();locked=true;return true}
    throw Error(op);
  };
  globalThis.fetch=async(url,opts)=>{
    if(url.includes("oauth2.googleapis.com/token")) return Response.json({refresh_token:"example-token",access_token:"sample",
      scope:"https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly"});
    if(url.endsWith("/profile"))return Response.json({emailAddress:user.email});
    if(url.endsWith("/messages/send")){sendCount++;throw Error("timeout")}
    throw Error("unexpected");
  };
  await gmail("connect",{code:"test",verifier:"sample"},user,rpc,env);
  assert.ok(stored.sealed && !stored.sealed.includes("example-token"));
  const deliver=()=>gmail("deliver",p,user,rpc,env,async()=>"mx");
  assert.deepEqual(await deliver(),{review:true});
  await assert.rejects(deliver);
  assert.equal(sendCount,1);
  const req=new Request("https://example.test/",{headers:{"paypal-cert-url":"https://api.paypal.com/v1/notifications/certs/CERT"}});
  let ok=false,credits=0;
  const hook={event_type:"PAYMENT.SALE.COMPLETED",resource:{id:"SALE-1",state:"completed",billing_agreement_id:"I-TEST",amount:{currency:"USD",total:"45.00"},create_time:new Date().toISOString()}};
  globalThis.fetch=async url=>{
    if(url.endsWith("/token"))return Response.json({access_token:"demo"});
    if(url.endsWith("verify-webhook-signature"))return Response.json({verification_status:ok?"SUCCESS":"FAILURE"});
    if(url.endsWith("/I-TEST"))return Response.json({id:"I-TEST",custom_id:user.id,status:"ACTIVE",plan_id:"P-MONTH"});
    throw Error();
  };
  const event=()=>paypal(req,hook,null,async(op,v)=>{if(op==="settle"){assert.equal(v.cents,4500);credits++}},env);
  await assert.rejects(event);
  ok=true;hook.resource.amount.total="1.00";await assert.rejects(event);
  assert.equal(credits,0);hook.resource.amount.total="45.00";await event();assert.equal(credits,1);
  globalThis.fetch=async()=>Response.json({query:{exturlusage:[
    {pageid:123,title:"Page",url:"https://a.example.test/"},
    {pageid:124,title:"Other",url:"https://notexample.test/"}
  ]}});
  assert.equal((await referenceSample("example.test")).items.length,2);
}finally{globalThis.fetch=orig}
console.log("Valuation, backlinks, reply matching, Gmail single-attempt and PayPal verification tests passed");
assert.deepEqual(tools.ahrefsReport("Domain,DR\nsample.com,18\nother.com,79","sample.com"),{rating:18,pages:0,domains:0});
assert.deepEqual(tools.ahrefsReport("Target URL,Referring page URL,Domain rating\nhttps://sample.com/,https://ref.com/,90","sample.com"),{rating:null,pages:1,domains:1});
