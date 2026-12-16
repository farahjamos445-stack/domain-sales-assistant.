const enc = new TextEncoder();
const base64 = bytes => btoa(String.fromCharCode(...bytes));
const b64url = bytes => base64(bytes).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const from64 = s => Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0));
const tokenEndpoint = "https://oauth2.googleapis.com/token";
const root = "https://gmail.googleapis.com/gmail/v1/users/me/";
const validId = s => typeof s==="string" && /^[a-zA-Z0-9_-]{1,200}$/.test(s);
const ensure = ok => { if (!ok) throw Error("mail"); };

export function classify(text) {
  const s=text.split(/\n(?:>|On .*wrote:|From:|-----Original Message|في .*كتب)/i)[0]
    .normalize("NFKC").toLowerCase().replace(/[\u064b-\u065f]/g,"").replace(/[أإآ]/g,"ا");
  if (/unsubscribe|remove (me|us)|do not (contact|email|message)|don['’]t (contact|email|message)|stop (emailing|contacting|sending)|^stop\b|لا تراسل|لا تتواصل|الغاء الاشتراك|احذف بريدي/.test(s)) return "stop";
  if (/out of (the )?office|automatic reply|auto.?reply|رد تلقائي/.test(s)) return "automatic";
  if (/not (currently )?interested|no thanks|no thank you|not for us|not looking|غير مهتم|لا نرغب|لا شكرا/.test(s)) return "declined";
  if (/\b(interested|asking price|how much|what.{0,16}price|make an offer|let['’]s discuss|would like to buy)\b|مهتم|كم (السعر|سعر|المطلوب)|بكم|اريد شراء/.test(s)) return "interested";
  return "other";
}
export function validateDraft(p) {
  ensure(p.approved===true && typeof p.address==="string" && p.address.length<=254 &&
    /^[a-z\d_%+-]+(?:\.[a-z\d_%+-]+)*@[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)*\.[a-z]{2,63}$/i.test(p.address)
    && p.address.indexOf("@")<=64 && typeof p.draft==="string" && p.draft.length<=3000);
  const m=p.draft.match(/^(?:Subject|الموضوع): ([^\r\n\x00-\x1f\x7f]{1,180})\n\n(\S[\s\S]*)$/u);
  ensure(m && typeof p.domain==="string" && /^[a-z0-9.-]+\.[a-z]{2,63}$/.test(p.domain) && m[2].includes(p.domain));
  ensure(!/[\p{Sc}\r\u0000]|\b(usd|price|cost|pricing|dollars?|eur|jod|amount|aed|sar|gbp)\b|سعر|ثمن|تكلفة|مبلغ|دولار|دينار|ريال|درهم|يورو|(?:^|[^\p{L}\p{N}])\p{N}+(?![\p{L}\p{N}])/iu.test(p.draft.split(p.domain).join(" ")));
  return m.slice(1);
}
export function mime(p) {
  const [subject,body]=validateDraft(p);
  // Fold encoded words between Unicode characters, never inside one.
  const title=subject.match(/.{1,11}/gu).map(chunk=>"=?UTF-8?B?"+base64(enc.encode(chunk))+"?=").join("\r\n ");
  return b64url(enc.encode(["To: "+p.address,"Subject: "+title,"MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',"Content-Transfer-Encoding: base64","",
    base64(enc.encode(body)).match(/.{1,76}/g).join("\r\n")].join("\r\n")));
}
async function seal(secret,uid,text,decode=false) {
  const key=await crypto.subtle.importKey("raw",from64(secret),"AES-GCM",false,["encrypt","decrypt"]);
  const iv=decode?from64(text.split(".")[0]):crypto.getRandomValues(new Uint8Array(12));
  const opts={name:"AES-GCM",iv,additionalData:enc.encode(uid)};
  if(decode) return new TextDecoder().decode(await crypto.subtle.decrypt(opts,key,from64(text.split(".")[1])));
  return b64url(iv)+"."+b64url(new Uint8Array(await crypto.subtle.encrypt(opts,key,enc.encode(text))));
}
async function request(url,options) {
  const r=await fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(9500)});
  ensure(r.ok);return r.json();
}
function partText(part) {
  if(part.filename || part.body?.attachmentId) return "";
  if(part.mimeType==="text/plain" && part.body?.data && part.body.data.length<120000)
    return new TextDecoder().decode(from64(part.body.data));
  return (part.parts||[]).map(partText).filter(Boolean).join("\n");
}
export function replyOf(thread,row) {
  const source=thread.messages?.find(m=>m.id===row.gmail_id);
  if(!source || !source.labelIds?.includes("SENT")) return null;
  let latest=null;
  for(const m of thread.messages) {
    if(+m.internalDate<=+source.internalDate || +m.internalDate<=Date.parse(row.reply_at||"1970-01-01") ||
      m.labelIds?.some(l=>["SPAM","TRASH","DRAFT","SENT"].includes(l))) continue;
    const header=k=>m.payload?.headers?.find(h=>h.name.toLowerCase()===k)?.value || "";
    const from=header("from").trim().match(/^(?:[^<>]*<)?([^\s<>,]+@[^\s<>,]+)>?$/)?.[1];
    if(from?.toLowerCase()!==row.recipient.toLowerCase()) continue;
    const verdict=/^auto-(?:replied|generated)/i.test(header("auto-submitted"))?"automatic":classify(partText(m.payload));
    if(latest && Date.parse(latest.time)>=+m.internalDate && verdict!=="stop") continue;
    latest={id:row.offer_id,time:new Date(+m.internalDate).toISOString(),thread:thread.id,verdict};
    if(verdict==="stop") break;
  }
  return latest;
}
export async function gmail(op,p,user,rpc,env,checkMX) {
  const client_id=env("BX_GOOGLE_ID"), client_secret=env("BX_GOOGLE_SECRET"), key=env("BX_MAIL_KEY");
  const email=user.email.toLowerCase();
  const token=params=>request(tokenEndpoint,{method:"POST",body:new URLSearchParams({client_id,client_secret,...params})});
  const saved=await rpc("secret");
  if(op==="disconnect") {
    await rpc("disconnect");
    if(saved) {
      try{
        const refresh=await seal(key,user.id,saved.sealed,true);
        const result=await fetch("https://oauth2.googleapis.com/revoke",{method:"POST",body:new URLSearchParams({token:refresh}),signal:AbortSignal.timeout(5000)});
        return {revoked:result.ok};
      }catch{return {revoked:false};}
    }
    return {revoked:true};
  }
  ensure(key && client_id && client_secret);
  if(op!=="connect")ensure(saved?.email===email);
  const auth=op==="connect" ? await token({code:p.code,code_verifier:p.verifier,
    redirect_uri:"https://brainixy.com/",grant_type:"authorization_code"})
    :await token({refresh_token:await seal(key,user.id,saved.sealed,true),grant_type:"refresh_token"});
  const api=(path,data)=>request(root+path,{headers:{Authorization:"Bearer "+auth.access_token,"Content-Type":"application/json"},
    ...(data?{method:"POST",body:JSON.stringify(data)}:{})});
  ensure((await api("profile")).emailAddress.toLowerCase()===email);
  if(op==="connect"){
    ensure(auth.refresh_token && ["gmail.readonly","gmail.send"].every(scope=>auth.scope?.split(" ").includes("https://www.googleapis.com/auth/"+scope)));
    await rpc("connect",{email,sealed:await seal(key,user.id,auth.refresh_token)});
    return {connected:true};
  }
  if(op==="sync"){
    const batch=await rpc("threads");
    let changed=0,failed=0;
    for(const row of batch) {
      try {
        ensure(validId(row.gmail_id));
        const thread=row.thread_id || (await api("messages/"+row.gmail_id+"?format=minimal")).threadId;
        ensure(validId(thread));
        const reply=replyOf(await api("threads/"+thread+"?format=full"),row);
        if(reply) {await rpc("reply",reply);changed++;}
      }catch{failed++;}
    }
    return {changed,failed,checked:batch.length-failed};
  }
  ensure(op==="deliver");
  const raw=mime(p);
  ensure(await checkMX(p.address.split("@")[1].toLowerCase())==="mx");
  await rpc("reserve",{id:p.id,address:p.address,draft:p.draft,domain:p.domain,sender:email});
  // A timeout leaves the unique reservation locked. Never retry Gmail send.
  try{
    const sent=await api("messages/send",{raw});
    ensure(validId(sent.id) && validId(sent.threadId));
    await rpc("receipt",{id:p.id,draft:p.draft,message:sent.id,thread:sent.threadId});
    return {sent:true};
  }catch{return {review:true};}
}
