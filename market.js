"use strict";
(() => {
  const $=s=>document.getElementById(s);
  const domain=(new URLSearchParams(location.search).get("domain")||"").toLowerCase();
  let language=localStorage.getItem("brainixy-lang")==="en"?"en":"ar", rows=[], state="loading", more=false, term="";
  const t=(ar,en)=>language==="ar"?ar:en;
  const el=(tag,s)=>{const node=document.createElement(tag);node.textContent=s;return node};
  function listings(){
    const list=$("results");
    list.replaceChildren();
    list.className=domain?"singleMarket":"marketGrid";
    for(const row of rows.filter(r=>r.name.includes(term))) {
      const card=el("article","");
      const heading=el("h2",row.name);
      heading.dir="ltr";
      const action=el("a",domain?t("عرض تفاصيل الشراء","Visit purchase page"):t("عرض الدومين","View domain"));
      action.className="marketButton";
      if (domain){
        const url=new URL(row.url);
        if(url.protocol!=="https:" || url.username || url.password) continue;
        action.href=url.href;
        action.rel="noreferrer";
        card.append(el("p",t("رابط الشراء الخارجي لدى البائع","Seller’s external purchase site")),el("bdi",url.hostname));
      } else {
        action.href="/market.html?domain="+encodeURIComponent(row.name);
        card.append(heading,el("small",t("معروض للبيع","For sale")));
      }
      card.append(action);
      list.append(card);
    }
    if(!list.childElementCount)list.append(el("p",state==="loading"?t("جارٍ التحميل…","Loading…"):state==="error"?t("تعذّر تحميل السوق.","Market unavailable."):domain?t("هذا الإعلان غير متاح حاليًا.","This listing is unavailable."):term?t("لا تطابق ضمن النتائج المحمّلة.","No match in loaded listings."):t("لا توجد إعلانات منشورة بعد. يمكنك إضافة إعلان من محفظتك.","No live listings yet. Publish from your portfolio.")));
  }
  function render(){
    document.documentElement.lang=language;
    document.documentElement.dir=t("rtl","ltr");
    $("lang").textContent=t("English","عربي");
    $("all").textContent=t("كل الدومينات","All domains");
    $("home").textContent=t("العودة إلى Brainixy","Back to Brainixy");
    $("eyebrow").textContent=domain?t("صفحة الدومين","Domain listing"):t("سوق Brainixy","Brainixy Market");
    $("title").textContent=domain?(rows[0]?.name || t("تفاصيل الدومين","Domain details")):t("اختر اسم مشروعك القادم","Find your next domain");
    document.title=$("title").textContent+" · Brainixy";
    $("notice").textContent=t("يتحقق Brainixy من سجل DNS عند النشر. تتم الصفقة خارج المنصة. تأكّد من البائع ووجهة الرابط قبل الدفع.","Brainixy checks DNS control at publication. Purchases take place off-site. Verify the seller and destination before paying.");
    $("tools").replaceChildren();
    if(!domain){
      const field=el("input","");field.type="search";field.value=term;
      field.placeholder=t("ابحث في الأسماء المحمّلة","Filter loaded domains");
      field.setAttribute("aria-label",field.placeholder);
      field.oninput=()=>{term=field.value.toLowerCase().trim();listings()};
      $("tools").append(field);
    }
    $("load").hidden=state==="loading" || (!more && state!=="error");
    $("load").textContent=state==="error"?t("إعادة المحاولة","Retry"):t("المزيد","Load more");
    listings();
  }
  async function load(){
    state="loading";render();
    try{
      const r=await fetch("https://bunjegrhsvctkjdqvooq.supabase.co/functions/v1/commerce",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({op:"catalog",name:domain,after:rows.at(-1)?.name||""}),signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw Error();
      const {items}=await r.json();rows.push(...items);more=!domain && items.length===40;
      state="ready";
    }catch{state="error"}
    render();
  }
  $("lang").onclick=()=>{language=t("en","ar");localStorage.setItem("brainixy-lang",language);render()};
  $("load").onclick=load;
  document.documentElement.dataset.theme=localStorage.getItem("brainixy-theme")==="light"?"light":"dark";
  load();
})();
