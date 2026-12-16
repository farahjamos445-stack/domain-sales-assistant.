"use strict";
// Private estimates. These values are never used in outreach or listings.
function priceBand(report, raw="") {
  const numbers=raw.trim().split(/[\s,،]+/).map(Number).filter(n=>Number.isFinite(n)&&n>0&&n<=100000000).sort((a,b)=>a-b);
  if(raw.trim()){
    if(numbers.length<3 || numbers.length!==raw.trim().split(/[\s,،]+/).length) return null;
    const percentile=q=>{
      const p=(numbers.length-1)*q, low=Math.floor(p);
      return Math.round(numbers[low]+(numbers[Math.ceil(p)]-numbers[low])*(p-low));
    };
    return {low:percentile(.25),high:percentile(.75),mid:percentile(.5),count:numbers.length};
  }
  if(report.name.split(".").length!==2 || report.name.startsWith("xn--")) return null;
  // Illustrative retail asking range only, not a sales database.
  const length=report.stem.length;
  const base=length<=4?2000:length<=7?800:length<=10?450:length<=14?200:80;
  const multiplier=report.name.endsWith(".com")?1:report.name.endsWith(".net")?.55:.4;
  const mid=Math.round(base*multiplier*(report.dash?.55:1)*(report.digits?.65:1));
  return {mid,low:Math.round(mid*.5),high:mid*2,count:0};
}
async function referenceSample(name) {
  const rows=new Map();
  const result=await Promise.allSettled(["ar","en"].flatMap(lang=>["http","https"].map(async protocol=>{
    const query=new URLSearchParams({action:"query",list:"exturlusage",euquery:name,euprotocol:protocol,eunamespace:"0",eulimit:"50",format:"json",origin:"*"});
    const res=await fetch("https://"+lang+".wikipedia.org/w/api.php?"+query,{credentials:"omit",signal:AbortSignal.timeout(8000)});
    const data=await res.json();
    if(!res.ok || !Array.isArray(data.query?.exturlusage))throw Error("unavailable");
    for(const row of data.query.exturlusage){
      if(!Number.isSafeInteger(row.pageid))continue;
      let host;
      try{host=new URL(row.url).hostname;}catch{continue}
      if(host!==name && !host.endsWith("."+name))continue;
      rows.set(lang+row.pageid,{source:"https://"+lang+".wikipedia.org/?curid="+row.pageid,title:row.title});
    }
  })));
  return {items:[...rows.values()],failed:result.filter(r=>r.status==="rejected").length};
}
if(typeof module!=="undefined")module.exports={priceBand,referenceSample};

// Imports Ahrefs exports locally. Never treat the referring domain's DR
// in a backlinks report as the target domain's own rating.
function ahrefsReport(input, domain) {
  const lines=input.replace(/^\uFEFF/,"").split(/\r?\n/).filter(l=>l.trim());
  const sep=lines[0]?.includes("\t")?"\t":",";
  const parse=line=>{
    const row=[];let quoted=false,value="";
    for(let i=0;i<line.length;i++){
      if(line[i]==='"'){
        if(quoted && line[i+1]==='"'){value+='"';i++;}
        else quoted=!quoted;
      }else if(line[i]===sep && !quoted){row.push(value.trim());value="";}
      else value+=line[i];
    }
    if(quoted)return [];
    return [...row,value.trim()];
  };
  const keys=parse(lines.shift()||"").map(s=>s.toLowerCase());
  const column=(...labels)=>keys.findIndex(k=>labels.includes(k));
  const from=column("referring page url","source url","referring page");
  const target=column("target url","target","domain","url");
  const score=column("domain rating","dr");
  const hosts=new Set(),urls=new Set();
  let rating=null;
  function host(v){
    try{const u=new URL(v.includes("://")?v:"https://"+v);return /^https?:$/.test(u.protocol)?u.hostname.replace(/^www\./,""):""}catch{return ""}
  }
  for(const line of lines){
    const values=parse(line);
    if(values.length!==keys.length || !values[target] || host(values[target])!==domain.replace(/^www\./,""))continue;
    if(from>=0){
      const name=host(values[from]||"");
      if(name && name!==host(domain)){hosts.add(name);urls.add(values[from]);}
    }else if(!keys.some(k=>k.includes("referring page")||k==="anchor"||k==="anchor text"||k==="link url") &&
      ["domain","target","url"].includes(keys[target]) && /^\d{1,3}(?:\.\d+)?$/.test(values[score]) && +values[score]<=100){
      rating=+values[score];
    }
  }
  return {rating,pages:urls.size,domains:hosts.size};
}
if(typeof module!=="undefined")module.exports.ahrefsReport=ahrefsReport;
