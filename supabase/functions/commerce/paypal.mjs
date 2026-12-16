const ensure=ok=>{if(!ok)throw Error("paypal");};
const valid=s=>typeof s==="string" && /^[A-Z0-9-]{4,100}$/.test(s);
export function billing(env) {
  const live=env("BX_PAYPAL_MODE")==="live";
  const plans={monthly:env("BX_PAYPAL_MONTHLY"),quarterly:env("BX_PAYPAL_QUARTERLY")};
  return {live,plans,enabled:live && !!env("BX_PAYPAL_CLIENT") && !!env("BX_PAYPAL_SECRET") &&
    !!env("BX_PAYPAL_WEBHOOK") && valid(plans.monthly) && valid(plans.quarterly) && plans.monthly!==plans.quarterly};
}
export function validPlan(plan,period) {
  const cycle=plan.billing_cycles?.[0];
  return plan.status==="ACTIVE" && plan.billing_cycles.length===1 && cycle.tenure_type==="REGULAR"
    && cycle.frequency?.interval_unit==="MONTH" && cycle.frequency.interval_count===(period==="monthly"?1:3)
    && cycle.total_cycles===0 && cycle.pricing_scheme?.fixed_price?.currency_code==="USD"
    && Number(cycle.pricing_scheme.fixed_price.value)===(period==="monthly"?45:100)
    && Number(plan.payment_preferences?.setup_fee?.value||0)===0 && Number(plan.taxes?.percentage||0)===0;
}
export async function paypal(req,p,user,rpc,env) {
  const {plans,enabled}=billing(env);
  ensure(enabled);
  const webhook=!user;
  const base="https://api-m.paypal.com";
  const read=async(path,options)=>{
    const res=await fetch(base+path,{...options,redirect:"error",signal:AbortSignal.timeout(10000)});
    ensure(res.ok);return res.json();
  };
  const {access_token}=await read("/v1/oauth2/token",{method:"POST",headers:{
    Authorization:"Basic "+btoa(env("BX_PAYPAL_CLIENT")+":"+env("BX_PAYPAL_SECRET"))},
    body:new URLSearchParams({grant_type:"client_credentials"})});
  const api=(path,body,key)=>read(path,{
    headers:{Authorization:"Bearer "+access_token,"Content-Type":"application/json",...(key?{"PayPal-Request-Id":key}:{})},
    ...(body?{method:"POST",body:JSON.stringify(body)}:{})});
  if(!webhook) {
    const plan=p.plan;
    ensure(Object.hasOwn(plans,plan));
    const current=(await rpc("state")).billing;
    if(current?.phase==="pending" && current.plan===plan) return {url:current.url};
    ensure(!current);
    const plan_id=plans[plan];
    ensure(validPlan(await api("/v1/billing/plans/"+plan_id),plan));
    const sub=await api("/v1/billing/subscriptions",{plan_id,custom_id:user.id,
      application_context:{brand_name:"Brainixy",user_action:"SUBSCRIBE_NOW",shipping_preference:"NO_SHIPPING",
        return_url:"https://brainixy.com/?payment=return",cancel_url:"https://brainixy.com/?payment=cancel"}},
      "bx-"+user.id+"-"+plan+"-"+Math.floor(Date.now()/3600000));
    const url=sub.links?.find(l=>l.rel==="approve")?.href;
    ensure(valid(sub.id) && new URL(url).origin==="https://www.paypal.com");
    await rpc("checkout",{plan,url,id:sub.id});
    return {url};
  }
  const h=k=>req.headers.get("paypal-"+k);
  const signature={transmission_id:h("transmission-id"),transmission_time:h("transmission-time"),
    cert_url:h("cert-url"),auth_algo:h("auth-algo"),transmission_sig:h("transmission-sig"),
    webhook_id:env("BX_PAYPAL_WEBHOOK"),webhook_event:p};
  ensure(/^https:\/\/api(?:-m)?\.paypal\.com\/v1\/notifications\/certs\/[A-Za-z0-9-]+$/.test(signature.cert_url));
  ensure((await api("/v1/notifications/verify-webhook-signature",signature)).verification_status==="SUCCESS");
  const type=p.event_type, r=p.resource;
  if(type==="PAYMENT.SALE.REFUNDED" || type==="PAYMENT.SALE.REVERSED"){
    const sale=r.sale_id || r.links?.find(l=>l.rel==="sale")?.href?.split("/").at(-1) || (type.endsWith("REVERSED")?r.id:null);
    ensure(valid(sale));await rpc("reverse",{sale});return {ok:true};
  }
  if(!type.startsWith("BILLING.SUBSCRIPTION.") && type!=="PAYMENT.SALE.COMPLETED")return {ok:true};
  const id=type==="PAYMENT.SALE.COMPLETED"?r.billing_agreement_id:r.id;
  ensure(valid(id));
  const sub=await api("/v1/billing/subscriptions/"+id);
  const plan=Object.keys(plans).find(key=>plans[key]===sub.plan_id);
  if(!plan) return {ok:true};
  const phase=({ACTIVE:"active",CANCELLED:"cancelled",EXPIRED:"expired",SUSPENDED:"suspended",APPROVAL_PENDING:"pending",APPROVED:"pending"})[sub.status];
  ensure(phase && sub.id===id && sub.custom_id);
  await rpc("phase",{id,plan,phase,owner:sub.custom_id});
  if(type==="PAYMENT.SALE.COMPLETED"){
    ensure(valid(r.id) && r.state==="completed" && r.amount?.currency==="USD" &&
      Number(r.amount.total)===(plan==="monthly"?45:100));
    await rpc("settle",{id,plan,sale:r.id,owner:sub.custom_id,cents:plan==="monthly"?4500:10000,time:r.create_time});
  }
  return {ok:true};
}
