import { gmail } from "./gmail.mjs";
import { billing, paypal } from "./paypal.mjs";
import { checkMX } from "../prospects/contacts.mjs";
const env=(key:string)=>Deno.env.get(key);
const base=env("SUPABASE_URL")!;
const service=env("SUPABASE_SERVICE_ROLE_KEY")!;
const origins=["https://brainixy.com","https://www.brainixy.com","https://brainixy.onrender.com"];
const validName=(v:string)=>typeof v==="string" && v.length<=253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v);
const publicUrl=(value:string)=>{
  const u=new URL(value);
  return u.protocol==="https:" && !u.username && !u.password && !u.port && validName(u.hostname) &&
    !/(^|\.)(localhost|internal|local|test|example|invalid|onion)$/.test(u.hostname);
};
const config=()=>({
  google:env("BX_GOOGLE_SECRET") && env("BX_MAIL_KEY") && env("BX_GOOGLE_ID") || "",
  paypal:billing(env).enabled,
});
Deno.serve(async req=>{
  const origin=req.headers.get("origin");
  if(origin && !origins.includes(origin))return new Response(null,{status:403});
  const headers={"Access-Control-Allow-Origin":origin||origins[0],"Vary":"Origin","Cache-Control":"no-store",
    "Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type"};
  const send=(val:unknown,status=200)=>Response.json(val,{status,headers});
  if(req.method==="OPTIONS")return new Response(null,{headers});
  if(req.method!=="POST")return send({},405);
  const webhook=new URL(req.url).searchParams.get("hook")==="paypal";
  try{
    if(Number(req.headers.get("content-length"))>(webhook?150000:20000)) return send({},413);
    const p=await req.json();
    const op=p.op;
    let account:string|null=null;
    const rpc=async (operation:string,payload={})=>{
      const result=await fetch(base+"/rest/v1/rpc/bx_integration",{method:"POST",headers:{
        apikey:service,authorization:"Bearer "+service,"content-type":"application/json"},
        body:JSON.stringify({op:operation,account,payload}),signal:AbortSignal.timeout(8000)});
      if(!result.ok)throw Error("db");
      return result.json();
    };
    if(webhook){
      if(!req.headers.has("paypal-transmission-sig") || !billing(env).enabled)return send({},403);
      return send(await paypal(req,p,null,rpc,env));
    }
    if(op==="config") return send(config());
    if(op==="catalog"){
      const {name="",after=""}=p;
      if((name!==""&&!validName(name)) || (after!==""&&!validName(after)))return send({},400);
      return send({items:await rpc("catalog",{name,after})});
    }
    const authorization=req.headers.get("authorization")||"";
    if(!/^Bearer \S+$/.test(authorization))return send({},401);
    const auth=await fetch(base+"/auth/v1/user",{headers:{authorization,apikey:env("SUPABASE_ANON_KEY")!}});
    if(!auth.ok)return send({},401);
    const user=await auth.json();
    if(!user.id || !user.email_confirmed_at)return send({},401);
    account=user.id;
    if(op==="state")return send({...await rpc("state"),...config()});
    if(op==="checkout")return send(await paypal(req,p,user,rpc,env));
    if(["connect","disconnect","deliver","sync"].includes(op))return send(await gmail(op,p,user,rpc,env,checkMX));
    if(op==="unpublish")return send(await rpc(op,{id:p.id}));
    if(op==="challenge" || op==="publish"){
      const {name,proof,url}=await rpc("challenge",{id:p.id});
      if(!publicUrl(url)||!validName(name)||name.length>241)return send({reason:"url"},400);
      const host="_brainixy."+name, value="brainixy="+proof;
      if(op==="challenge")return send({host,value,url});
      if(p.value!==value || p.url!==url)return send({reason:"changed"},409);
      const response=await fetch("https://dns.google/resolve?type=TXT&name="+encodeURIComponent(host),
        {signal:AbortSignal.timeout(7000)});
      const records=await response.json();
      if(records.Status!==0 || !records.Answer?.some((a:{type:number;data:string})=>a.type===16 &&
         a.data.replace(/^"|"$/g,"")===value))return send({reason:"dns"},409);
      return send(await rpc("publish",{id:p.id,proof,url}));
    }
    return send({},400);
  }catch{return send({reason:"unavailable"},webhook?503:409);}
});
