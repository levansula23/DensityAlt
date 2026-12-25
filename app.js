"use strict";

const G=9.80665, M=0.0289644, R=8.31447, L=0.0065;
const T0=288.15, P0=101325, RHO0=1.225;
const FT_PER_M=3.28084, PA_PER_INHG=3386.389, MMHG_PER_PA=0.00750062;
const FIO2=0.2095, PH2O=47, RQ=0.8;
const MAX_ALT=65000;
const CABIN_MAX=60000;
const KB=1.380649e-23, N0=P0/(KB*T0);

function isa(h){
  let T,P;
  if(h<=11000){
    T=T0-L*h;
    P=P0*Math.pow(T/T0, G*M/(R*L));
  } else {
    const T11=T0-L*11000;
    const P11=P0*Math.pow(T11/T0, G*M/(R*L));
    T=T11;
    P=P11*Math.exp(-G*M*(h-11000)/(R*T11));
  }
  return {T,P,rho:P*M/(R*T)};
}
function paCO2(altFt){ return Math.max(18, 40 - 0.0015*Math.max(0, altFt-8000)); }
function spo2(pao2){ return pao2<=0?0:100/(1+23400/(pao2*pao2*pao2 + 150*pao2)); }
function pressureToAltFt(P){
  const T11=T0-L*11000, P11=P0*Math.pow(T11/T0, G*M/(R*L));
  return (P>=P11 ? (T0/L)*(1-Math.pow(P/P0, R*L/(G*M))) : 11000+R*T11/(G*M)*Math.log(P11/P))*FT_PER_M;
}
// The blood-oxygen estimate holds to about 30,000 ft. Higher up the alveolar equation runs out and would read 0%,
// so it stops there and is shown as "<20%". pMm is the pressure being breathed (default: standard atmosphere).
const MODEL_MAX_FT=30000;
function bodyO2(altFt, pMm){
  const beyond=altFt>MODEL_MAX_FT, a=Math.min(altFt,MODEL_MAX_FT);
  const p=(beyond || pMm==null) ? isa(a/FT_PER_M).P*MMHG_PER_PA : pMm;
  const pao2=Math.max(0, FIO2*(p-PH2O)-paCO2(a)/RQ), sat=spo2(pao2);
  return { pao2, sat, beyond, satTxt:beyond?'&lt;20':String(Math.round(sat)), pao2Txt:beyond?'&lt;15':String(Math.round(pao2)) };
}

// Time of useful consciousness in seconds: [altitude ft, shortest, longest]. FAA figures for a
// resting person after sudden exposure. Between two rows the real figure lies between them,
// so the range shown runs from the higher row's shortest time to the lower row's longest.
const TUC=[[18000,1200,1800],[22000,300,600],[25000,180,300],[28000,150,180],
           [30000,60,120],[35000,30,60],[40000,15,20],[43000,9,12]];
function tucText(lo,hi){ const m=s=>String(Math.round(s/6)/10);
  if(lo>=60) return m(lo)+'–'+m(hi)+' min';
  if(hi<=60) return lo+'–'+hi+' sec';
  return lo+' sec – '+m(hi)+' min'; }
function tuc(a){ if(a<15000)return null; if(a<TUC[0][0])return '30+ min';
  let i=0; while(i<TUC.length-1 && a>=TUC[i+1][0]) i++;
  const next=TUC[i+1];
  return tucText(next && a>TUC[i][0] ? next[1] : TUC[i][1], TUC[i][2]); }

const LM=[
  {a:0,t:'Sea level',c:'#9fd0ff'},
  {a:5280,t:'Denver',c:'#9fd0ff'},
  {a:12500,t:'FAA crew O₂ (>30 min)',c:'#ffd27a'},
  {a:14000,t:'FAA crew O₂ (continuous)',c:'#ffb84d'},
  {a:18000,t:'½ the atmosphere is below you',c:'#ffb84d'},
  {a:26000,t:'Death zone',c:'#ff7a45'},
  {a:29032,t:'Mt Everest',c:'#ff9d6b'},
  {a:38000,t:'Airliner cruise',c:'#bcd'},
  {a:63000,t:"Armstrong limit — water boils at body temp",c:'#ff4d4d'},
];

let alt=8000;
let lastDA=0, tempUnit='C';
const fmt=n=>Math.round(n).toLocaleString('en-US');
// Tenths, so switching units never changes the answer (13 °C is 55.4 °F, not 55).
const c2f=c=>+(c*9/5+32).toFixed(1), f2c=f=>+((f-32)*5/9).toFixed(1);
const commaInt=s=>{const n=parseFloat(String(s).replace(/,/g,''));return isNaN(n)?0:n;};
const sciHTML=n=>{ if(n<=0)return '0'; const e=Math.floor(Math.log10(n)); return (n/Math.pow(10,e)).toFixed(2)+' × 10<sup>'+e+'</sup>'; };

const $=id=>document.getElementById(id);
let slider,sky,air,curve,pcChart,hpChart,cabinChart,daChart,kChart,xChart;
let skc,ac,cc,pcc,hpc,cbc,dac,kc,xc;

function fit(cv,ctx){const r=cv.getBoundingClientRect();const d=window.devicePixelRatio||1;
  cv.width=r.width*d;cv.height=r.height*d;ctx.setTransform(d,0,0,d,0,0);return {w:r.width,h:r.height};}
let airDim,curveDim,pcDim,hpDim,cabinDim,skyDim,daDim,kDim,xDim;
let cabinXMax=51000;
let dragging=false;
let kTempUnit='C';

function satColor(s){
  if(s>=95)return '#37d67a';
  if(s>=90)return '#9ad637';
  if(s>=85)return '#ffd24d';
  if(s>=80)return '#ffb84d';
  if(s>=70)return '#ff7a45';
  return '#ff4d4d';
}
function feelText(s){
  if(s>=95)return 'Normal — no impairment';
  if(s>=90)return 'Mild — subtle night-vision & reaction loss';
  if(s>=85)return 'Early hypoxia — usually subtle, varies by person';
  if(s>=80)return 'Impaired — euphoria, poor decisions, no warning';
  if(s>=70)return 'Serious hypoxia — vision tunnels, hands fumble';
  if(s>=60)return 'Severe — confusion, near collapse';
  return 'Critical — loss of consciousness imminent';
}

function update(a){
  alt=Math.max(0,Math.min(MAX_ALT,a));
  const h=alt/FT_PER_M;
  const {T,P,rho}=isa(h);
  const pHpa=P/100, pInHg=P/PA_PER_INHG, pMm=P*MMHG_PER_PA, tC=T-273.15;
  const ambPO2=FIO2*pMm;
  const {pao2,sat,satTxt,pao2Txt}=bodyO2(alt,pMm), satR=Math.round(sat);

  $('altFt').textContent=fmt(alt);
  $('altM').textContent=fmt(h)+' m';
  slider.value=alt;

  $('pHpa').textContent=Math.round(pHpa);
  $('pInHg').textContent=pInHg.toFixed(2);
  $('pPct').textContent=Math.round(P/P0*100)+'%';
  $('pBar').style.width=(P/P0*100)+'%';

  $('rho').textContent=rho.toFixed(2);
  $('rhoPct').textContent=Math.round(rho/RHO0*100)+'%';
  $('rhoBar').style.width=(rho/RHO0*100)+'%';

  const numDens=P/(KB*T);
  $('molDensity').innerHTML=sciHTML(numDens);
  $('molPct').textContent=Math.round(numDens/N0*100)+'%';

  $('tC').textContent=Math.round(tC);
  $('tF').textContent=Math.round(tC*9/5+32);
  $('tBar').style.width=Math.max(2,Math.min(100,(tC+60)/75*100))+'%';

  $('po2').textContent=Math.round(ambPO2);
  $('po2Bar').style.width=(ambPO2/(FIO2*760)*100)+'%';

  $('pao2').innerHTML=pao2Txt;
  $('pao2Bar').style.width=Math.min(100,pao2/100*100)+'%';

  const se=$('spo2'); se.innerHTML=satTxt+'<small>%</small>';
  se.style.color=satColor(satR);
  $('feel').textContent=feelText(satR);
  $('feel').style.color=satColor(satR);

  renderFlags(sat);
  drawSky();
  drawCurve(pao2,sat);
}

function renderFlags(sat){
  const f=$('flags'); f.innerHTML='';
  const t=tuc(alt);
  const add=(cls,html)=>{const d=document.createElement('div');d.className='flag '+cls;d.innerHTML=html;f.appendChild(d);};
  if(alt<5000) add('ok','✓ No supplemental oxygen required');
  else if(alt<10000) add('warn','△ Night-vision loss begins — FAA recommends O₂ above 5,000 ft at night');
  else if(alt<=12500) add('warn','△ FAA recommends O₂ above 10,000 ft by day (5,000 ft at night)');
  else if(alt<=14000) add('bad','⚠ FAR 91.211 — crew O₂ required above 12,500 ft cabin altitude for more than 30 min');
  else if(alt<=15000) add('bad','⚠ FAR 91.211 — crew O₂ required continuously above 14,000 ft cabin altitude');
  else add('crit','⛔ FAR 91.211 — all occupants must be provided O₂ above 15,000 ft cabin altitude');
  if(t) add(alt>=25000?'crit':(alt>=18000?'bad':'warn'),'Time of useful consciousness: <span class="tuc">'+t+'</span>');
  if(alt>=26000) add('crit','In the death zone — the body cannot acclimatize');
  if(alt>=63000) add('crit','Above the Armstrong limit — exposed body fluids boil at body temperature');
}

let stars=null;
function drawSky(){
  const w=skyDim.w, h=skyDim.h;
  if(!stars){ stars=[]; for(let i=0;i<90;i++) stars.push({x:Math.random()*w,y:Math.random()*h*0.72,r:Math.random()*1.3+0.2,a:Math.random()*0.7+0.3}); }

  const pad=14;
  const altToY=al=>h-pad-(al/MAX_ALT)*(h-2*pad);

  const g=skc.createLinearGradient(0,0,0,h);
  g.addColorStop(0,'#01010a'); g.addColorStop(0.18,'#05143a');
  g.addColorStop(0.42,'#0b347e'); g.addColorStop(0.7,'#2f72c7'); g.addColorStop(1,'#7db9ef');
  skc.fillStyle=g; skc.fillRect(0,0,w,h);

  for(const s of stars){ const vis=1-(altToYInv(s.y,h,pad)/MAX_ALT); const op=s.a*Math.max(0,Math.min(1,(s.y/(h*0.6))*-1+1));
    skc.globalAlpha=Math.max(0,1-s.y/(h*0.62))*s.a; skc.fillStyle='#fff';
    skc.beginPath(); skc.arc(s.x,s.y,s.r,0,7); skc.fill(); }
  skc.globalAlpha=1;

  skc.textBaseline='middle'; skc.font='600 9px ui-monospace,Menlo,monospace';
  for(const m of LM){ const y=altToY(m.a); if(y<pad||y>h-pad)continue;
    skc.strokeStyle='rgba(255,255,255,.18)'; skc.lineWidth=1; skc.setLineDash([3,3]);
    skc.beginPath(); skc.moveTo(0,y); skc.lineTo(w,y); skc.stroke(); skc.setLineDash([]);
    skc.fillStyle=m.c; skc.fillText(m.t,7,y-6); }

  const y=altToY(alt);
  skc.save();
  skc.shadowColor='rgba(120,200,255,.9)'; skc.shadowBlur=14;
  skc.fillStyle='#fff'; skc.strokeStyle='#4ea1ff'; skc.lineWidth=2;
  skc.beginPath();
  skc.moveTo(w/2,y-9); skc.lineTo(w/2+8,y+7); skc.lineTo(w/2,y+3); skc.lineTo(w/2-8,y+7); skc.closePath();
  skc.fill(); skc.stroke();
  skc.restore();

  skc.fillStyle='#fff'; skc.font='700 11px ui-monospace,Menlo,monospace'; skc.textBaseline='bottom';
  skc.fillText(fmt(alt)+' ft', w/2-22, y-12);
}
function altToYInv(){return 0;}

let parts=[];
function ensureParts(n){
  while(parts.length<n) parts.push({x:Math.random()*airDim.w,y:Math.random()*airDim.h,
    vx:(Math.random()*2-1)*0.5,vy:(Math.random()*2-1)*0.5});
}
function drawAir(){
  const {w,h}=airDim;
  ac.clearRect(0,0,w,h);
  const rho=isa(alt/FT_PER_M).rho;
  const target=Math.max(4,Math.round(170*rho/RHO0));
  ensureParts(target);
  const active=parts.slice(0,target);
  for(const p of active){
    p.x+=p.vx; p.y+=p.vy;
    if(p.x<2||p.x>w-2)p.vx*=-1; if(p.y<2||p.y>h-2)p.vy*=-1;
    p.x=Math.max(2,Math.min(w-2,p.x)); p.y=Math.max(2,Math.min(h-2,p.y));
  }
  ac.fillStyle='rgba(124,200,255,.85)';
  for(const p of active){ ac.beginPath(); ac.arc(p.x,p.y,2.1,0,7); ac.fill(); }
  requestAnimationFrame(drawAir);
}

function drawCurve(pao2,sat){
  const {w,h}=curveDim; const padL=30,padB=22,padT=10,padR=8;
  cc.clearRect(0,0,w,h);
  const xMax=120;
  const X=v=>padL+(v/xMax)*(w-padL-padR);
  const Y=s=>h-padB-(s/100)*(h-padB-padT);

  cc.strokeStyle='rgba(255,255,255,.08)'; cc.lineWidth=1; cc.font='9px ui-monospace,monospace'; cc.fillStyle='rgba(255,255,255,.45)';
  for(let s=0;s<=100;s+=25){const y=Y(s);cc.beginPath();cc.moveTo(padL,y);cc.lineTo(w-padR,y);cc.stroke();cc.fillText(s+'%',4,y+3);}
  for(let x=0;x<=120;x+=30){const xx=X(x);if(xx<w-98)cc.fillText(x,xx-5,h-8);}

  cc.strokeStyle='#7cf'; cc.lineWidth=2.5; cc.beginPath();
  for(let p=0;p<=xMax;p+=1){const s=spo2(p); const xx=X(p),yy=Y(s); p===0?cc.moveTo(xx,yy):cc.lineTo(xx,yy);}
  cc.stroke();

  const mx=X(Math.min(pao2,xMax)), my=Y(sat);
  cc.strokeStyle='rgba(255,255,255,.25)'; cc.setLineDash([3,3]);
  cc.beginPath();cc.moveTo(mx,h-padB);cc.lineTo(mx,my);cc.lineTo(padL,my);cc.stroke();cc.setLineDash([]);
  cc.fillStyle=cc.shadowColor=satColor(Math.round(sat)); cc.shadowBlur=10;
  cc.beginPath();cc.arc(mx,my,5,0,7);cc.fill(); cc.shadowBlur=0;
  cc.fillStyle='rgba(255,255,255,.6)'; cc.font='9px ui-monospace,monospace';
  cc.fillText('PaO₂ (mmHg)', w-78, h-8);
}

const AIRPORTS={
 KMYF:427,KGAI:539,KSEE:388,KSEZ:4831,KSBA:14,KRNM:1395,KHMT:1515,KOKB:28,KPSP:477,KSGU:2884,KPGA:4317,
 KLAX:128,KSMO:170,KBUR:778,KAVX:1602,KGCN:6609,KSAN:17,L06:-210,
 KJFK:13,KLGA:21,KEWR:18,KORD:680,KMDW:620,KATL:1026,KDEN:5434,KSFO:13,KOAK:9,KSJC:62,KSEA:432,KBOS:19,
 KDFW:606,KDAL:487,KLAS:2183,KPHX:1135,KMIA:9,KFLL:65,KMCO:96,KDCA:14,KIAD:312,KBWI:143,KSLC:4231,KMSP:842,
 KDTW:645,KPHL:36,KCLT:748,KIAH:96,KAUS:542,KPDX:31,KSMF:27,KSAF:6349,KFLG:7015,
 KASE:7838,KTEX:9070,KLXV:9934,KEGE:6547,KJAC:6451,KTRK:5904,KAPA:5885,KBJC:5673,
 EGLL:83,EGKK:203,LFPG:392,LFPO:291,EHAM:-11,EDDF:364,EDDM:1487,LIRF:15,LIMC:768,LEMD:1998,LEBL:14,
 LSZH:1416,LOWW:600,EKCH:17,ESSA:138,LPPT:355,LTFM:325,
 OMDB:62,OTHH:13,OERK:2049,LLBG:135,
 RJTT:21,RJAA:135,RKSI:23,ZBAA:116,ZSPD:13,VHHH:28,RCTP:108,WSSS:22,VTBS:8,WMKK:69,VIDP:778,VABB:40,RPLL:75,WIII:34,
 YSSY:21,YMML:434,NZAA:23,
 CYYZ:569,CYVR:14,CYUL:118,
 MMMX:7297,SBGR:2461,SAEZ:67,SCEL:1555,SKBO:8358,SPJC:113,
 FAOR:5558,HECA:467,DNMM:135,HAAB:7625,
 SLLP:13325,ZUDC:14472,VQPR:7364,SPZO:10860,VNKT:4395,VNLK:9337,
 KSDL:1510,KTUS:2643,KABQ:5355,KBOI:2872,KRNO:4415,KGEG:2385,KBZN:4478,KCOS:6187,KGJT:4861,KSUN:5320,KTVL:6268,KMMH:7135,KBIH:4124,KPRC:5045,
 KSAT:809,KMSY:3,KBNA:599,KSTL:617,KMCI:1027,KCLE:800,KPIT:1203,KCVG:896,KIND:796,KCMH:815,KMKE:728,KSAV:50,KJAX:30,KTPA:27,KDJT:20,KRDU:435,KMEM:341,KOKC:1296,KTUL:678,KOMA:985,KONT:944,KSNA:56,KLGB:60,KVNY:802,KPAO:7,
 PANC:151,PAFA:439,PAJN:25,PHNL:14,PHOG:55,PHTO:38,PHKO:51,
 CYYC:3606,CYEG:2373,CYWG:783,CYOW:374,CYHZ:477,CYQB:244,
 MMUN:22,MMGL:5016,MMMY:1278,SEQM:7910,SKCL:3162,SLVR:1224,SABE:18,SUMU:105,SBGL:28,SBBR:3498,SBSP:2634,SCFA:455,
 EGCC:257,EGPH:112,EGGD:622,EGLC:20,EIDW:243,EINN:47,LFML:70,LFLL:821,LFMN:12,LEMG:52,LEPA:27,GCLP:77,GCTS:209,LGAV:308,LHBP:495,LKPR:1234,EPWA:362,UUEE:622,LTAI:177,LIPZ:7,LIML:353,EBBR:175,ELLX:1234,LSGG:1411,LSZS:5600,LOWI:1907,LFLJ:6583,ENGM:681,ENBR:170,EFHK:180,BIKF:170,BIRK:45,LPMA:191,LCLK:8,LMML:300,LXGB:15,
 OMAA:83,OEJN:48,OKKK:206,OBBI:6,OIIE:3305,HKJK:5330,FACT:151,HEGN:109,
 ZGGG:50,ZGSZ:13,ZUUU:1626,ZSSS:10,ZPPP:6903,VOMM:54,VOBL:3003,VOHS:2030,VECC:20,VTBD:9,VTSP:84,VVNB:39,VVTS:33,WADD:14,RPLC:484,RJBB:17,RJOO:39,RJCC:70,RKPC:118,
 NZQN:1171,NZWN:41,NZCH:123,YBBN:13,YPPH:67,YPAD:20,YBCG:21,NFFN:59,NTAA:5,
 TNCM:14,MDPC:47,TJSJ:10,MKJP:10,MWCR:8,TBPB:169,TFFJ:49,TNCS:123,
 // The weather service lists these three stations' elevations in feet labelled as metres, and has no airport record for them.
 KC24:8680,KU96:4395,KO26:3710
};
// The time limit covers the whole answer, body included, so a stalled download can't hang a lookup.
async function fetchT(url,ms){
  const c=new AbortController(), t=setTimeout(()=>c.abort(),ms);
  try{ const r=await fetch(url,{cache:'no-store',signal:c.signal}); return { ok:r.ok, status:r.status, date:r.headers.get('date'), text:await r.text() }; }
  finally{ clearTimeout(t); }
}

const HOSTED=(location.protocol==='http:'||location.protocol==='https:');
function wxURL(src,ids){ return HOSTED ? '/api/wx?src='+src+'&ids='+encodeURIComponent(ids)
  : 'https://aviationweather.gov/api/data/'+src+'?ids='+encodeURIComponent(ids)+'&format=json'; }
function wxBoxURL(a0,o0,a1,o1){ const b=[a0,o0,a1,o1].map(v=>v.toFixed(2)).join(',');
  return HOSTED ? '/api/wx?src=metar&bbox='+b : 'https://aviationweather.gov/api/data/metar?bbox='+b+'&format=json'; }

const NEAR_NM=25, LAPSE_C_PER_FT=0.00198;
// A station that goes quiet keeps returning its last report, sometimes for days, so check the age of every report.
const METAR_MAX_AGE_S=3*3600;
// Ages use the server's clock when the device's is more than 5 minutes out, so a wrong clock can't reject a current report.
let clockOffMs=0;
function syncClock(date){ const off=Date.now()-Date.parse(date||''); if(!isNaN(off)) clockOffMs=Math.abs(off)>300e3?off:0; }
const nowS=()=>(Date.now()-clockOffMs)/1000;
const obsAgeS=t=>t?Math.max(0,nowS()-t):Infinity;
function ageText(s){ const m=Math.round(s/60), h=Math.floor(m/60);
  return m<60?m+' min':h<10?h+' h '+(m%60)+' min':h<48?h+' h':Math.round(h/24)+' days'; }
function obsText(t){ return 'observed '+new Date(t*1000).toISOString().slice(11,16)+'Z, '+ageText(obsAgeS(t))+' ago'; }
function distNm(a1,o1,a2,o2){ const r=Math.PI/180;
  const h=Math.pow(Math.sin((a2-a1)*r/2),2)+Math.cos(a1*r)*Math.cos(a2*r)*Math.pow(Math.sin((o2-o1)*r/2),2);
  return 2*3440.065*Math.asin(Math.min(1,Math.sqrt(h))); }
function altimFromSurface(hPa,elevM){ return Math.pow(Math.pow(hPa-0.3,0.190284)+8.4228807e-5*elevM,1/0.190284)*0.0295300; }

// null = the call failed, even after a retry; [] = the service answered and has nothing for this request.
async function wxJSON(url){
  for(const ms of [7500,5000]){
    try{ const r=await fetchT(url,ms); syncClock(HOSTED && r.date);
      if(r.status===204 || r.status===400) return [];
      if(r.status===503) return null; // the weather service asked us to slow down
      if(r.ok) return r.text?JSON.parse(r.text):[]; }catch(e){}
  }
  return null;
}

// Nearest current METAR; null if there is none within range, undefined if the feed didn't answer.
async function nearestMetar(lat,lon,skip){
  const dA=NEAR_NM/60, dO=dA/Math.max(0.3,Math.cos(lat*Math.PI/180));
  const d=await wxJSON(wxBoxURL(lat-dA,lon-dO,lat+dA,lon+dO)); if(!Array.isArray(d)) return undefined;
  let best=null;
  for(const m of d){
    if(m.altim==null || m.lat==null || m.lon==null || m.icaoId===skip) continue;
    if(obsAgeS(m.obsTime)>METAR_MAX_AGE_S) continue;
    const nm=distNm(lat,lon,m.lat,m.lon);
    if(nm<=NEAR_NM && (!best || nm<best.nm)) best={ id:m.icaoId, name:m.name?m.name.trim():'', nm, obsTime:m.obsTime,
      elevFt:m.elev!=null?m.elev*FT_PER_M:null, tempC:m.temp!=null?m.temp:null, altInHg:m.altim*0.0295300 };
  }
  return best;
}

async function modelWxAt(lat,lon){
  try{
    const r=await fetchT('https://api.open-meteo.com/v1/forecast?latitude='+lat.toFixed(4)+'&longitude='+lon.toFixed(4)+'&current=temperature_2m,surface_pressure',6000);
    const d=r.ok?JSON.parse(r.text):null, cur=d&&d.current; if(!cur) return null;
    const elevM=d.elevation!=null?d.elevation:null;
    return { elevFt:elevM!=null?elevM*FT_PER_M:null, tempC:cur.temperature_2m!=null?cur.temperature_2m:null,
      altInHg:(cur.surface_pressure!=null && elevM!=null)?altimFromSurface(cur.surface_pressure,elevM):null };
  }catch(e){ return null; }
}

async function nearbyWx(lat,lon,elevFt,tempC,altInHg,skip){
  const [met,mod]=await Promise.all([nearestMetar(lat,lon,skip), modelWxAt(lat,lon)]);
  const from={}, modElev=mod&&mod.elevFt!=null, metElev=met&&met.elevFt!=null;
  if(elevFt==null){
    if(metElev && (met.nm<=2 || !modElev)){ elevFt=AIRPORTS[met.id]!=null?AIRPORTS[met.id]:met.elevFt; from.elevation=met.id; }
    else if(modElev){ elevFt=mod.elevFt; from.elevation='model'; }
  }
  let tempAdjusted=false;
  if(altInHg==null && met){ altInHg=met.altInHg; from.altimeter=met.id; }
  if(tempC==null && met && met.tempC!=null){
    const dh=(elevFt!=null && metElev)?met.elevFt-elevFt:0;
    tempAdjusted=Math.abs(dh)>=500; tempC=met.tempC+(tempAdjusted?dh*LAPSE_C_PER_FT:0); from.temp=met.id; }
  if(altInHg==null && mod && mod.altInHg!=null){ altInHg=mod.altInHg; from.altimeter='model'; }
  if(tempC==null && mod && mod.tempC!=null){ tempC=mod.tempC; from.temp='model'; }
  return { elevFt, tempC, altInHg, met, mod, from, tempAdjusted, feedDown:met===undefined, obsTime:from.altimeter==='model'?nowS():met&&met.obsTime };
}

function wxSourceNote(w){
  const by={};
  ['temp','altimeter'].forEach(k=>{ const s=w.from[k]; if(s) (by[s]=by[s]||[]).push(k); });
  const parts=[];
  for(const s in by){ const f=by[s].join(' &amp; ');
    parts.push(s==='model' ? f+' from a weather model ('+(w.feedDown?'the METAR feed didn’t answer':w.met?'the nearest station reports no temperature':'no current METAR within '+NEAR_NM+' nm')+')'
      : f+' from nearest METAR <strong>'+s+'</strong>'+(w.met.name?' · '+esc(w.met.name):'')+', '+Math.max(1,Math.round(w.met.nm))+' nm away, '+obsText(w.met.obsTime)); }
  let s=parts.length?' '+parts.join('; ').replace(/^./,c=>c.toUpperCase())+'.':'';
  if(w.tempAdjusted) s+=' '+w.met.id+' reports '+Math.round(w.met.tempC)+'°C at '+fmt(w.met.elevFt)+' ft — adjusted to this elevation.';
  if(w.from.altimeter==='model') s+=' Model altimeter is an estimate: pressure altitude typically ±200 ft, more at very high fields.';
  return s;
}

// The weather service only takes ICAO codes; a bare 3-character US identifier (DEN, L35) is the K-prefixed one.
// The server also tries it as an FAA id, so K1V8 finds 1V8 and KANC finds PANC.
function icaoFor(id){ return /^[A-Z0-9]{3}$/.test(id) && AIRPORTS[id]==null ? 'K'+id : id; }
const esc=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const airportCode=el=>el.value.toUpperCase().replace(/[^A-Z0-9]/g,'');
function noDataText(typed,unknown){
  return unknown ? 'We have no airport data for '+typed+'. US airports work by ICAO or FAA ID (KLXV, 1V8); elsewhere, use the 4-letter ICAO code (EGLL). Or enter the values manually.'
    : 'Couldn’t reach live data for '+typed+'. '+(HOSTED?'The weather service isn’t answering right now, so try again in a minute or enter the values manually.':'Live data needs the hosted site. Enter the values manually.');
}

async function wxFetchStation(raw){
  let id=raw, elevFt=AIRPORTS[raw]!=null?AIRPORTS[raw]:null, tempC=null, altInHg=null, name=null, lat=null, lon=null, stnElevFt=null, obsTime=null, oldObs=null;

  const askApt=()=>wxJSON(wxURL('airport',raw));
  let [mets,apts]=await Promise.all([wxJSON(wxURL('metar',raw)), elevFt==null?askApt():null]);
  const m=mets && mets[0];
  if(m){
    id=m.icaoId||raw;
    if(m.name) name=m.name.trim();
    if(m.elev!=null) stnElevFt=m.elev*FT_PER_M;
    if(m.lat!=null){ lat=m.lat; lon=m.lon; }
    if(obsAgeS(m.obsTime)>METAR_MAX_AGE_S) oldObs=m.obsTime;
    else { obsTime=m.obsTime; if(m.temp!=null) tempC=m.temp; if(m.altim!=null) altInHg=m.altim*0.0295300; }
  }

  if(apts==null && lat==null) apts=await askApt();
  const a=apts && apts[0];
  if(a){
    if(!m && a.icaoId) id=a.icaoId;
    if(elevFt==null && a.elev!=null) elevFt=a.elev*FT_PER_M;
    if(!name && a.name) name=a.name.trim();
    if(lat==null && a.lat!=null){ lat=a.lat; lon=a.lon; }
  }

  let elevNote='';
  if(elevFt==null && stnElevFt!=null){ elevFt=stnElevFt; elevNote=' Elevation is the weather station’s, which can differ from the field’s.'; }

  // caution: the numbers aren't this field's own current report, so the status line isn't shown as a plain OK
  let note='', caution=false, seen=obsTime, feedDown=false;
  if(tempC!=null || altInHg!=null) note=' METAR '+obsText(obsTime)+'.';
  if(oldObs){ note=' '+id+'’s own last report is '+ageText(obsAgeS(oldObs))+' old, so it isn’t used.'; caution=true; }
  if((tempC==null || altInHg==null) && lat!=null && lon!=null){
    // if this field's own call failed, let the area search pick its report up
    const w=await nearbyWx(lat,lon,elevFt,tempC,altInHg,mets?(m?id:raw):null);
    tempC=w.tempC; altInHg=w.altInHg; note+=wxSourceNote(w); caution=caution||w.from.altimeter==='model'; seen=obsTime||w.obsTime; feedDown=w.feedDown;
  }
  note+=elevNote;

  return {id,elevFt,tempC,altInHg,name,note,caution,feedDown,obsTime:seen,unknown:!!(mets && apts && !m && !a && elevFt==null)};
}

// ---- Live lookup, shared by the density altitude and pressure altitude calculators ----
// needs: the values without which the result can't be shown. The temperature is optional for pressure altitude.
// set: fills the fields, blanking what a lookup didn't find so nothing is left over from the previous place.
const DA_TOOL={ code:'icao', status:'icaoStatus', go:'icaoBtn', geo:'geoBtn', chips:'.apchip', elev:'elev', inputs:['elev','oat','altim'],
  out:'daOut', label:'Density altitude', needs:['elevation','temp','altimeter'], calc:()=>calcDA(),
  set:(ft,c,a)=>{ $('elev').value=ft==null?'':fmt(ft); $('oat').value=c==null?'':tempUnit==='F'?c2f(c):c; $('altim').value=a==null?'':a.toFixed(2); } };
const PA_TOOL={ code:'pacIcao', status:'pacIcaoStatus', go:'pacBtn', geo:'pacGeo', chips:'.pacchip', elev:'pacElev', inputs:['pacElev','pacSet','pacOat'],
  out:'pacPA', label:'Pressure altitude', needs:['elevation','altimeter'], calc:()=>calcPAC(),
  set:(ft,c,a)=>{ $('pacElev').value=ft==null?'':fmt(ft); $('pacOat').value=c==null?'':pacTempU==='F'?c2f(c):c; $('pacSet').value=a==null?'':pacUnit==='hPa'?Math.round(a/0.0295300):a.toFixed(2); } };
let wxTool=null;
// The newest lookup wins: a slow answer for one airport must not overwrite the next one's.
// wxBusy also stops one tap from looking up twice (the field's blur and the button's click both fire).
let wxTok=0, wxBusy='', geoTok=0;
// Whose numbers are on screen: a code or "your location", or '' for the example and the visitor's own numbers.
let wxAt='';
// The place on screen, so an open page can refresh itself: {ask, place, t: last try, obs: observation time}.
let wxLive=null; const WX_REFRESH_MS=10*60*1000;

// Fade the result while its numbers aren't this place's yet: during a lookup, and after one that came back incomplete.
function wxPending(on){ document.querySelectorAll('.rd-result,.da-out,.da-note,#daChart').forEach(e=>e.classList.toggle('pending',on)); }
function hideExample(){ const e=$('wxEg'); if(e) e.hidden=true; }
// The visitor changed a number: the result is theirs now, so stop refreshing it.
function wxEdited(){ wxLive=null; wxAt=''; hideExample(); wxPending(false); wxTool.calc(); }
function wxStatus(kind,html){ const st=$(wxTool.status); st.className='icao-status '+kind; st.innerHTML=html; }
function wxStart(busy,html){ geoTok++; wxBusy=busy; wxLive=null; wxPending(true); wxStatus('loading','<span class="spin"></span>'+html); return ++wxTok; }

// Fill the fields from a lookup and say what was used. `ask` repeats the same lookup later.
function wxShow(w,at,place,ask,nothing){
  const T=wxTool, v={ elevation:w.elevFt, temp:w.tempC==null?null:Math.round(w.tempC), altimeter:w.altInHg };
  const text={ elevation:Math.round(v.elevation).toLocaleString('en-US')+' ft'+(w.elevFrom||''), temp:v.temp+'°C', altimeter:v.altimeter!=null?v.altimeter.toFixed(2)+'"':'' };
  const got=Object.keys(v).filter(k=>v[k]!=null), missing=Object.keys(v).filter(k=>v[k]==null), lack=missing.some(k=>T.needs.includes(k));
  if(!got.length){ wxStatus('err',nothing+(wxAt?' The numbers below are still for '+esc(wxAt)+'.':'')); return; }
  wxAt=at;
  T.set(v.elevation,v.temp,v.altimeter); hideExample(); T.calc(); wxPending(lack);
  wxStatus(v.elevation==null?'err':missing.length||w.caution?'info':'ok',
    (lack?'':'<strong>'+T.label+' '+$(T.out).textContent+' ft</strong> at ')+place+' — set '+got.map(k=>k+' '+text[k]).join(', ')+'.'+w.note
    +(missing.length?' No live '+missing.join(' &amp; ')+' available here — enter '+(missing.length>1?'them':'it')+' manually.':''));
  wxLive=lack?null:{ ask, at, place, t:Date.now(), obs:w.obsTime };
}

async function lookupAirport(){
  const el=$(wxTool.code), typed=airportCode(el), raw=icaoFor(typed);
  if(raw && raw===wxBusy) return;
  el.dataset.done=typed;
  if(!raw){ wxStatus('',''); return; }
  const tok=wxStart(raw,'Looking up '+typed+' — fetching live elevation, temperature &amp; altimeter…');
  const w=await wxFetchStation(raw);
  if(tok!==wxTok) return;
  wxBusy='';
  if(!w.unknown){
    // show the airport's own code, unless the visitor is already typing something else
    if(airportCode(el)===typed) el.value=el.dataset.done=w.id;
    if(wxTool===DA_TOOL && HOSTED && history.replaceState){ const u=new URL(location.href); u.searchParams.set('icao',w.id); history.replaceState(null,'',u); }
  }
  wxShow(w,w.id,'<strong>'+esc(w.id)+'</strong>'+(w.name?' · '+esc(w.name):''),()=>wxFetchStation(raw),noDataText(typed,w.unknown));
}

function useMyLocation(){
  if(!navigator.geolocation){ wxStatus('err','Geolocation isn’t available in this browser.'); return; }
  // Until there is a position, leave the numbers and any running lookup alone: the visitor may say no.
  const g=++geoTok; wxStatus('loading','<span class="spin"></span>Getting your location…');
  navigator.geolocation.getCurrentPosition(async pos=>{
    if(g!==geoTok) return; // a newer lookup came first
    const tok=wxStart('','Finding the nearest METAR &amp; your elevation…');
    const lat=pos.coords.latitude, lon=pos.coords.longitude;
    const ask=async()=>{ const w=await nearbyWx(lat,lon,null,null,null,null), f=w.from.elevation;
      return { ...w, note:wxSourceNote(w), caution:w.from.altimeter==='model', elevFrom:f && f!=='model'?' ('+f+' field)':'' }; };
    const w=await ask();
    if(tok!==wxTok) return;
    wxShow(w,'your location','your location ('+lat.toFixed(2)+', '+lon.toFixed(2)+')',ask,'Got your location, but couldn’t fetch its data — enter values manually.');
  }, err=>{
    if(g!==geoTok) return;
    wxStatus('err',((err && err.code===1) ? 'Location permission denied — type the values, or look up an airport.' : 'Couldn’t get your location — enter values manually, or look up an airport.')
      +(wxAt?' The numbers below are still for '+esc(wxAt)+'.':''));
  }, {timeout:8000, maximumAge:600000});
}

// Keep an open page current: every 10 minutes while it is visible, and when the visitor comes back to it.
async function wxRefresh(){
  const L=wxLive; if(!L || document.hidden || Date.now()-L.t<WX_REFRESH_MS) return;
  L.t=Date.now();
  const old=obsAgeS(L.obs)>METAR_MAX_AGE_S; if(old) wxPending(true); // back after hours away: don't show the old numbers as current
  const w=await L.ask();
  if(wxLive!==L) return; // a new lookup or an edit came first
  const have={ elevation:w.elevFt, temp:w.tempC, altimeter:w.altInHg };
  // while the METAR feed is down, a recent report still beats a model estimate
  if(wxTool.needs.every(k=>have[k]!=null) && (old || !w.feedDown)) wxShow(w,L.at,L.place,L.ask,'');
  else if(old){ wxStatus('err','These numbers are more than 3 hours old and the weather service isn’t answering. Look the airport up again in a minute.'); }
}

function setupWx(T){
  wxTool=T; const el=$(T.code);
  T.inputs.forEach(id=>$(id).addEventListener('input',wxEdited));
  $(T.go).addEventListener('click',lookupAirport);
  $(T.geo).addEventListener('click',useMyLocation);
  el.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); lookupAirport(); } });
  el.addEventListener('blur',()=>{ const v=airportCode(el); if(v && v!==el.dataset.done) lookupAirport(); });
  $(T.elev).addEventListener('blur',()=>{ const v=$(T.elev).value.trim(); if(v!=='') $(T.elev).value=fmt(commaInt(v)); });
  document.querySelectorAll(T.chips).forEach(c=>c.addEventListener('click',()=>{ el.value=c.dataset.icao; lookupAirport(); }));
  setInterval(wxRefresh,60000); document.addEventListener('visibilitychange',wxRefresh);
}

function useMyAltitude(){
  const btn=$('geoExplore'); if(!btn) return;
  if(!navigator.geolocation){ btn.textContent='no geolocation'; setTimeout(()=>btn.textContent='📍 My elevation',2200); return; }
  const orig='📍 My elevation'; btn.textContent='locating…';
  navigator.geolocation.getCurrentPosition(async pos=>{
    try{
      const r=await fetchT('https://api.open-meteo.com/v1/elevation?latitude='+pos.coords.latitude.toFixed(4)+'&longitude='+pos.coords.longitude.toFixed(4),6000);
      const d=r.ok?JSON.parse(r.text):null, m=(d&&d.elevation&&d.elevation[0]!=null)?d.elevation[0]:null;
      if(m!=null){ update(Math.max(0,Math.round(m*FT_PER_M))); btn.textContent=orig; return; }
    }catch(e){}
    btn.textContent='unavailable'; setTimeout(()=>btn.textContent=orig,2200);
  }, ()=>{ btn.textContent='needs HTTPS / allow location'; setTimeout(()=>btn.textContent=orig,2600); }, {timeout:8000,maximumAge:600000});
}

// Altimeter setting in inHg from what was typed: 29.92, 2992 (as METARs write it) or 1013 hPa. NaN if it can't be one.
function altimInHg(v){ const x=parseFloat(v); return x>=25&&x<=33?x:x>=2500&&x<=3300?x/100:x>=800&&x<=1100?x*0.0295300:NaN; }
const ALTIM_HINT='Check the altimeter setting: it should look like 29.92 inHg or 1013 hPa.';
// The hottest air ever measured near the ground is about 57 °C, so 86 in the °C box means 86 °F.
function tempHint(c,unit){ return c>60||c<-90 ? 'Check the temperature: '+Math.round(unit==='F'?c*9/5+32:c)+' °'+unit+' is outside anything seen near the ground.'+(unit==='C'&&c>60&&c<=140?' If you meant °F, tap the °C button.':'') : ''; }
function calcDA(){
  const noElev=$('elev').value.trim()==='', elev=commaInt($('elev').value);
  let oat=parseFloat($('oat').value);
  if(tempUnit==='F' && !isNaN(oat)) oat=(oat-32)*5/9;
  const altRaw=parseFloat($('altim').value), altim=isNaN(altRaw)?29.92:altimInHg(altRaw);
  const au=$('altimUnit'); if(au) au.textContent=altRaw>=800&&altRaw<=1100?'hPa':'inHg';
  const pa=elev+(29.92-altim)*1000;
  const isaT=15-1.98*(pa/1000);
  $('paOut').textContent=noElev||isNaN(pa)?'—':fmt(pa);
  const hint=isNaN(altim)?ALTIM_HINT:tempHint(oat,tempUnit);
  if(noElev || isNaN(oat) || hint){
    $('isaDev').textContent=$('daOut').textContent='—';
    $('daNote').textContent=hint || 'Enter the '+[noElev?'field elevation':'',isNaN(oat)?'outside air temperature':''].filter(Boolean).join(' and ')+' to get density altitude.';
    drawDA(noElev||isNaN(pa)?null:pa,isaT,null,elev); return;
  }
  const dev=oat-isaT;
  const da=pa+120*dev;
  $('isaDev').textContent=(dev>=0?'+':'')+Math.round(dev);
  $('daOut').textContent=fmt(da);
  const diff=da-elev;
  const sig=Math.pow(1-6.8756e-6*Math.max(0,da),4.2559);
  $('daNote').innerHTML=
    'Your aircraft will perform as if at <strong>'+fmt(da)+' ft</strong> — about <strong>'+fmt(Math.abs(diff))+' ft '+(diff>=0?'higher':'lower')+'</strong> than the field. '
    +(da>0
      ? 'Rule of thumb for a light single, versus a sea-level standard day: takeoff distance up '+(da>8000?'at least':'≈')+' <strong>'+Math.round(da/1000*10)+'%</strong> (about 10% per 1,000 ft'+(da>8000?', and more than that above 8,000 ft':'')+'), landing distance up ≈ <strong>'+Math.round((1/sig-1)*100)+'%</strong>, and a normally-aspirated engine loses ≈ <strong>'+Math.round(da/1000*3)+'%</strong> of its power. Climb rate suffers most. The FAA Koch chart in the <a href="/takeoff-landing-distance">takeoff &amp; landing tool</a> is more conservative.'
      : 'That’s at or below sea-level standard, so no density-altitude penalty today.')
    +(isNaN(altRaw)?' No altimeter setting is entered, so the standard 29.92 is assumed.':'');
  lastDA=da;
  const u=$('useDa'); if(u) u.textContent='↑ use the density altitude from above ('+fmt(da)+' ft)';
  drawDA(pa,isaT,oat,elev);
}
function drawDA(pa,isaT,oatC,elev){
  const w=daDim.w,h=daDim.h,padL=46,padR=14,padT=14,padB=26,tMin=-25,tMax=50;
  dac.clearRect(0,0,w,h); if(pa==null) return;
  const daAt=t=>pa+120*(t-isaT);
  let yMin=Math.min(daAt(tMin),daAt(tMax)), yMax=Math.max(daAt(tMin),daAt(tMax));
  const padY=(yMax-yMin)*0.14||600; yMin-=padY; yMax+=padY;
  const X=t=>padL+((t-tMin)/(tMax-tMin))*(w-padL-padR);
  const Y=v=>h-padB-((v-yMin)/(yMax-yMin))*(h-padT-padB);
  dac.font='9px ui-monospace,Menlo,monospace';dac.textBaseline='alphabetic';
  dac.strokeStyle='rgba(255,255,255,.08)';dac.fillStyle='rgba(255,255,255,.5)';dac.lineWidth=1;
  const yStep=niceStep(yMax-yMin,4);
  for(let v=Math.ceil(yMin/yStep)*yStep; v<=yMax; v+=yStep){ const yy=Y(v); dac.beginPath();dac.moveTo(padL,yy);dac.lineTo(w-padR,yy);dac.stroke(); dac.fillText(fmt(v),4,yy+3); }
  for(let t=tMin;t<=tMax;t+=15){ if(X(t)<w-66) dac.fillText(t+'°',X(t)-7,h-8); }
  dac.fillStyle='rgba(255,255,255,.55)';dac.fillText('OAT °C',w-46,h-8);
  if(elev>=yMin&&elev<=yMax){ const ey=Y(elev); dac.strokeStyle='rgba(124,200,255,.5)';dac.setLineDash([4,3]);dac.beginPath();dac.moveTo(padL,ey);dac.lineTo(w-padR,ey);dac.stroke();dac.setLineDash([]); dac.fillStyle='rgba(124,200,255,.8)';dac.fillText('field elev',padL+4,ey-4); }
  dac.strokeStyle='#ffb84d';dac.lineWidth=2.6;dac.beginPath();dac.moveTo(X(tMin),Y(daAt(tMin)));dac.lineTo(X(tMax),Y(daAt(tMax)));dac.stroke();
  if(oatC==null) return;
  const t=Math.max(tMin,Math.min(tMax,oatC)), da=daAt(oatC), mx=X(t), my=Y(daAt(t));
  dac.strokeStyle='rgba(255,255,255,.25)';dac.setLineDash([3,3]);dac.beginPath();dac.moveTo(mx,h-padB);dac.lineTo(mx,my);dac.lineTo(padL,my);dac.stroke();dac.setLineDash([]);
  dac.fillStyle='#ffb84d';dac.shadowColor='#ffb84d';dac.shadowBlur=10;dac.beginPath();dac.arc(mx,my,5,0,7);dac.fill();dac.shadowBlur=0;
  dac.font='700 11px ui-monospace,Menlo,monospace';dac.fillStyle='#ffd24d';
  const lbl=fmt(da)+' ft',tw=dac.measureText(lbl).width; dac.fillText(lbl,Math.min(mx+8,w-padR-tw),Math.max(padT+10,my-7));
}

const AIRCRAFT={
 c172:{n:'Cessna 172 (unpressurized)',dp:0},
 sr22:{n:'Cirrus SR22 (unpressurized)',dp:0},
 p210:{n:'Cessna P210 Centurion',dp:3.35},
 m350:{n:'Piper M350',dp:5.5},
 pc12:{n:'Pilatus PC-12',dp:5.75},
 tbm:{n:'Daher TBM 960',dp:6.2},
 cj4:{n:'Cessna Citation CJ4',dp:9.0},
 phenom:{n:'Embraer Phenom 300',dp:9.4},
 a320:{n:'Airbus A320',dp:8.3},
 b737:{n:'Boeing 737 NG/MAX',dp:8.35},
 b787:{n:'Boeing 787 Dreamliner',dp:9.4},
 a350:{n:'Airbus A350',dp:9.25},
 g650:{n:'Gulfstream G650',dp:10.7},
 concorde:{n:'Concorde',dp:10.7},
 custom:{n:'Custom ΔP…',dp:null}
};
function initAircraft(){
  const sel=$('acft');
  for(const k in AIRCRAFT){ const o=document.createElement('option'); o.value=k; o.textContent=AIRCRAFT[k].n; sel.appendChild(o); }
  sel.value='b787';
}
function calcCabin(){
  const key=$('acft').value, ac=AIRCRAFT[key];
  const cruise=Math.max(0,Math.min(CABIN_MAX,parseFloat($('cruise').value)||0));
  let dp=ac.dp;
  if(key==='custom'){ $('customDpWrap').style.display=''; dp=Math.max(0,parseFloat($('customDp').value)||0); }
  else $('customDpWrap').style.display='none';
  const Pamb=isa(cruise/FT_PER_M).P;
  let cabinAlt, cabinMm;
  if(dp<=0){ cabinAlt=cruise; cabinMm=Pamb*MMHG_PER_PA; }
  else { const cabinP=Math.min(P0, Pamb+dp*6894.76); cabinAlt=Math.max(0,pressureToAltFt(cabinP)); cabinMm=cabinP*MMHG_PER_PA; }
  const {sat,satTxt}=bodyO2(cabinAlt,cabinMm);
  $('cabinDp').textContent=dp.toFixed(2);
  $('cabinAlt').textContent=fmt(cabinAlt);
  const ce=$('cabinSpo2'); ce.innerHTML=satTxt+'%'; ce.style.color=satColor(Math.round(sat));
  let note;
  if(dp<=0){
    note='This aircraft is <strong>unpressurized</strong> — the cabin <em>is</em> the outside air, so your body is physiologically at the full '+fmt(cruise)+' ft. '
      +(cruise>15000?'FAR 91.211 requires crew oxygen the whole time and oxygen for every occupant above 15,000 ft, and you have limited useful consciousness here.'
        :cruise>14000?'FAR 91.211 requires the crew to use oxygen the entire time above 14,000 ft.'
        :cruise>12500?'FAR 91.211 requires crew oxygen after 30 minutes above 12,500 ft (and continuously above 14,000 ft).'
        :cruise>=10000?'Supplemental oxygen is recommended above 10,000 ft by day (5,000 ft at night).'
        :cruise>=5000?'No oxygen required, though the FAA recommends it above 5,000 ft at night.':'Within the comfortable, no-oxygen range.');
  } else if(Pamb+dp*6894.76>=P0){
    note='At '+fmt(cruise)+' ft this aircraft has enough differential to hold the cabin at <strong>sea level</strong>, using only '+((P0-Pamb)/6894.76).toFixed(1)+' of its '+dp.toFixed(2)+' psi maximum. Real cabins are usually scheduled higher than this.';
  } else {
    note='At '+fmt(cruise)+' ft, holding its '+dp.toFixed(2)+' psi maximum differential keeps the cabin at about <strong>'+fmt(cabinAlt)+' ft</strong> — the lowest it can be at this altitude; real cabins are often scheduled a little higher. Passengers feel like they’re at '+fmt(cabinAlt)+' ft with about <strong>'+satTxt+'% blood oxygen</strong> — '
      +(cabinAlt>12500?'high enough that the FAR 91.211 cabin-altitude oxygen rules apply.'
        :cabinAlt>8000?'above the 8,000 ft cabin that transport-category jets must hold (14 CFR 25.841), which drives the fatigue and headaches of long flights.'
        :'within the 8,000 ft cabin-altitude limit for transport-category airplanes (14 CFR 25.841).');
  }
  $('cabinNote').innerHTML=note;
  drawCabin(dp, cruise);
}
function drawCabin(dp, cruise){
  const w=cabinDim.w,h=cabinDim.h,padL=44,padR=14,padT=16,padB=30;
  cbc.clearRect(0,0,w,h);
  const xMax=Math.min(CABIN_MAX, Math.max(45000, Math.ceil((cruise+3000)/5000)*5000)); cabinXMax=xMax;
  const X=a=>padL+(a/xMax)*(w-padL-padR);
  const Y=a=>h-padB-(Math.max(0,a)/xMax)*(h-padT-padB);
  const cab=a=> dp<=0 ? a : Math.max(0, pressureToAltFt(Math.min(P0, isa(a/FT_PER_M).P + dp*6894.76)));
  cbc.font='9px ui-monospace,Menlo,monospace';cbc.textBaseline='alphabetic';
  cbc.strokeStyle='rgba(255,255,255,.08)';cbc.fillStyle='rgba(255,255,255,.5)';cbc.lineWidth=1;
  for(let v=0;v<=xMax;v+=10000){ const yy=Y(v); cbc.beginPath();cbc.moveTo(padL,yy);cbc.lineTo(w-padR,yy);cbc.stroke(); cbc.fillText((v/1000)+'k',6,yy+3); if(X(v)<w-150) cbc.fillText((v/1000)+'k',X(v)-6,h-8); }
  cbc.fillStyle='rgba(255,255,255,.55)';cbc.fillText('aircraft altitude (ft)',w-130,h-8);
  const pts=[], step=xMax/160; for(let a=0;a<=xMax+1;a+=step) pts.push([a,cab(a)]);

  cbc.fillStyle='rgba(78,161,255,.10)';cbc.beginPath();cbc.moveTo(X(0),Y(0));
  for(const p of pts) cbc.lineTo(X(p[0]),Y(p[0]));
  for(let i=pts.length-1;i>=0;i--) cbc.lineTo(X(pts[i][0]),Y(pts[i][1]));
  cbc.closePath();cbc.fill();

  cbc.strokeStyle='rgba(255,120,90,.65)';cbc.lineWidth=1.5;cbc.setLineDash([5,4]);
  cbc.beginPath();cbc.moveTo(X(0),Y(0));cbc.lineTo(X(xMax),Y(xMax));cbc.stroke();cbc.setLineDash([]);

  cbc.strokeStyle='rgba(255,210,77,.5)';cbc.setLineDash([2,3]);cbc.beginPath();cbc.moveTo(padL,Y(8000));cbc.lineTo(w-padR,Y(8000));cbc.stroke();cbc.setLineDash([]);
  cbc.fillStyle='rgba(255,210,77,.85)';cbc.fillText('8,000 ft cabin',padL+4,Y(8000)-4);

  cbc.strokeStyle='#7cf';cbc.lineWidth=2.6;cbc.beginPath();
  pts.forEach((p,i)=>{const xx=X(p[0]),yy=Y(p[1]);i?cbc.lineTo(xx,yy):cbc.moveTo(xx,yy);});cbc.stroke();

  const cc2=cab(cruise),mx=X(cruise);
  cbc.strokeStyle='rgba(124,200,255,.45)';cbc.setLineDash([4,3]);cbc.lineWidth=1.2;
  cbc.beginPath();cbc.moveTo(mx,padT);cbc.lineTo(mx,h-padB);cbc.stroke();cbc.setLineDash([]);
  cbc.strokeStyle='rgba(255,255,255,.35)';cbc.setLineDash([3,3]);cbc.beginPath();cbc.moveTo(mx,Y(cruise));cbc.lineTo(mx,Y(cc2));cbc.stroke();cbc.setLineDash([]);
  cbc.fillStyle='rgba(255,160,130,.95)';cbc.beginPath();cbc.arc(mx,Y(cruise),4,0,7);cbc.fill();
  cbc.fillStyle='#37d67a';cbc.shadowColor='#37d67a';cbc.shadowBlur=12;cbc.beginPath();cbc.arc(mx,Y(cc2),6.5,0,7);cbc.fill();cbc.shadowBlur=0;
  cbc.strokeStyle='rgba(255,255,255,.9)';cbc.lineWidth=1.5;cbc.beginPath();cbc.arc(mx,Y(cc2),6.5,0,7);cbc.stroke();
  cbc.font='700 11px ui-monospace,Menlo,monospace';
  const aLbl=fmt(cruise)+' ft',aTw=cbc.measureText(aLbl).width;
  cbc.fillStyle='#ffb09a';cbc.fillText(aLbl,Math.min(mx+8,w-padR-aTw),Math.max(padT+9,Y(cruise)-7));
  const cLbl=fmt(cc2)+' ft cabin',cTw=cbc.measureText(cLbl).width;
  cbc.fillStyle='#37d67a';cbc.fillText(cLbl,Math.min(mx+10,w-padR-cTw),Math.min(h-padB-4,Y(cc2)+19));
}

const AIRCRAFT_HP={
 c152:{n:'Cessna 152',hp:110},
 c172e:{n:'Cessna 172E–H (145 hp)',hp:145},
 c172m:{n:'Cessna 172I–M (150 hp)',hp:150},
 c172n:{n:'Cessna 172N',hp:160},
 c172s:{n:'Cessna 172S Skyhawk',hp:180},
 c182:{n:'Cessna 182 Skylane',hp:230},
 t182t:{n:'Cessna T182T (turbo)',hp:235,turbo:true,crit:20000},
 c206:{n:'Cessna 206 Stationair',hp:300},
 pa28w:{n:'Piper PA-28 Warrior',hp:160},
 pa28a:{n:'Piper PA-28 Archer',hp:180},
 arrow:{n:'Piper Arrow',hp:200},
 sr20:{n:'Cirrus SR20 (2017 on)',hp:215},
 sr22:{n:'Cirrus SR22',hp:310},
 sr22t:{n:'Cirrus SR22T (turbo)',hp:315,turbo:true,crit:19000},
 a36:{n:'Beechcraft Bonanza A36',hp:300},
 m20j:{n:'Mooney M20J',hp:200},
 m20k:{n:'Mooney M20K 231 (turbo)',hp:210,turbo:true,crit:15000},
 da40:{n:'Diamond DA40',hp:180},
 tiger:{n:'Grumman Tiger',hp:180},
 custom:{n:'Custom…',hp:null}
};
function densityRatioAtFt(ft){ return isa(ft/FT_PER_M).rho/RHO0; }
function gagg(sigma){ return Math.max(0, Math.min(1, 1.132*sigma - 0.132)); }
function powerFrac(daFt, turbo, critFt){
  if(turbo){
    if(daFt<=critFt) return 1;
    const base=gagg(densityRatioAtFt(critFt));
    return base>0 ? Math.max(0,Math.min(1, gagg(densityRatioAtFt(daFt))/base)) : 0;
  }
  return gagg(densityRatioAtFt(daFt));
}
function initHP(){
  const s=$('hpAcft');
  for(const k in AIRCRAFT_HP){ const o=document.createElement('option'); o.value=k; o.textContent=AIRCRAFT_HP[k].n; s.appendChild(o); }
  s.value='c172s';
}
function calcHP(){
  const key=$('hpAcft').value, a=AIRCRAFT_HP[key];
  let rated=a.hp, turbo=!!a.turbo, crit=a.crit||0;
  if(key==='custom'){ $('hpCustomWrap').style.display=''; rated=Math.max(0,parseFloat($('hpCustom').value)||0); turbo=false; }
  else $('hpCustomWrap').style.display='none';
  const da=Math.max(0,commaInt($('hpDa').value));
  const frac=powerFrac(da, turbo, crit);
  const avail=rated*frac, lost=rated-avail;
  $('hpRated').textContent=Math.round(rated);
  $('hpPct').textContent=Math.round(frac*100)+'%';
  const ae=$('hpAvail'); ae.textContent=Math.round(avail);
  const hpCol = frac>=0.85?'#37d67a':frac>=0.70?'#ffd24d':frac>=0.55?'#ffb84d':'#ff6a45';
  ae.style.color=hpCol; ae.parentElement.style.color=hpCol;
  let note;
  if(turbo && da<=crit){
    note='Turbocharged — the engine holds its full <strong>'+Math.round(rated)+' hp</strong> up to its critical altitude (~'+fmt(crit)+' ft density altitude). At '+fmt(da)+' ft you’re below that, so no power loss yet.';
  } else {
    note='At <strong>'+fmt(da)+' ft</strong> density altitude you have about <strong>'+Math.round(avail)+' hp</strong> — '+Math.round(frac*100)+'% of rated, down <strong>'+Math.round(lost)+' hp</strong>. '
      +(turbo?'You’re above the turbo’s critical altitude, so power now falls with air density.':'Normally-aspirated power falls roughly with air density (Gagg–Farrar).')
      +' Less power means a longer takeoff roll and a sharply reduced climb rate — the figure pilots feel first.';
  }
  $('hpNote').innerHTML=note;
  drawHP(turbo,crit,da);
}
function drawHP(turbo,crit,curDa){
  const w=hpDim.w,h=hpDim.h,padL=42,padR=14,padT=14,padB=28,daMax=30000;
  hpc.clearRect(0,0,w,h);
  const X=da=>padL+(da/daMax)*(w-padL-padR);
  const Y=p=>h-padB-(p/100)*(h-padT-padB);
  hpc.font='9px ui-monospace,Menlo,monospace';hpc.textBaseline='alphabetic';
  hpc.strokeStyle='rgba(255,255,255,.08)';hpc.fillStyle='rgba(255,255,255,.5)';hpc.lineWidth=1;
  for(let p=0;p<=100;p+=25){const yy=Y(p);hpc.beginPath();hpc.moveTo(padL,yy);hpc.lineTo(w-padR,yy);hpc.stroke();hpc.fillText(p+'%',6,yy+3);}
  for(let da=0;da<=daMax;da+=5000){if(X(da)<w-148)hpc.fillText((da/1000)+'k',X(da)-6,h-8);}
  hpc.fillStyle='rgba(255,255,255,.55)';hpc.fillText('density altitude (ft)',w-128,h-8);
  hpc.strokeStyle='#7cf';hpc.lineWidth=2.6;hpc.beginPath();
  for(let da=0;da<=daMax;da+=200){const p=powerFrac(da,turbo,crit)*100,xx=X(da),yy=Y(p);da?hpc.lineTo(xx,yy):hpc.moveTo(xx,yy);}
  hpc.stroke();
  if(turbo&&crit<daMax){const xx=X(crit);hpc.strokeStyle='rgba(255,184,77,.7)';hpc.setLineDash([3,3]);hpc.beginPath();hpc.moveTo(xx,padT);hpc.lineTo(xx,h-padB);hpc.stroke();hpc.setLineDash([]);hpc.fillStyle='rgba(255,184,77,.9)';hpc.fillText('critical alt',xx-8,padT+9);}
  const cda=Math.max(0,Math.min(daMax,curDa)),pp=powerFrac(cda,turbo,crit)*100,mx=X(cda),my=Y(pp);
  hpc.strokeStyle='rgba(255,255,255,.25)';hpc.setLineDash([3,3]);hpc.beginPath();hpc.moveTo(mx,h-padB);hpc.lineTo(mx,my);hpc.stroke();hpc.setLineDash([]);
  hpc.fillStyle='#37d67a';hpc.shadowColor='#37d67a';hpc.shadowBlur=10;hpc.beginPath();hpc.arc(mx,my,5,0,7);hpc.fill();hpc.shadowBlur=0;
}

// One real variant per row, at maximum weight. V-speeds are the handbook's calibrated knots (Vs = clean, power off),
// because they are converted to true airspeed for the chart. C172S: 53/102/126/160 KCAS = 48/105/129/163 KIAS.
const AIRCRAFT_PC={
 c152:{n:'Cessna 152', W:1670, S:160, b:33.4, cd0:0.035, e:0.75, hp:110, vs:48, va:101, vno:108, vne:145},
 c172:{n:'Cessna 172S', W:2550, S:174, b:36.0, cd0:0.033, e:0.75, hp:180, vs:53, va:102, vno:126, vne:160},
 pa28:{n:'Piper PA-28 Archer', W:2550, S:170, b:35.5, cd0:0.035, e:0.74, hp:180, vs:55, va:111, vno:121, vne:148},
 da40:{n:'Diamond DA40', W:2646, S:145, b:39.2, cd0:0.026, e:0.78, hp:180, vs:60, va:112, vno:129, vne:173},
 sr22:{n:'Cirrus SR22', W:3400, S:145, b:38.3, cd0:0.027, e:0.77, hp:310, vs:70, va:135, vno:180, vne:204},
 custom:{n:'Custom…', W:2400, S:170, b:36, cd0:0.033, e:0.75, hp:180, vs:48, va:100, vno:125, vne:160}
};
const LB_N=4.44822, FT2_M2=0.092903, MS_KT=1.94384, HP_W=745.7, N_LBF=0.224809, ETAP=0.80;
let pcView='power', pcVminKt=40, pcVmaxKt=180;

function pcParams(){
  const key=$('pcAcft').value, a=Object.assign({},AIRCRAFT_PC[key]);
  if(key==='custom'){ $('pcCustomWrap').style.display='';
    a.W=Math.max(1,parseFloat($('pcW').value)||2400);
    a.S=Math.max(1,parseFloat($('pcS').value)||170);
    a.b=Math.max(1,parseFloat($('pcB').value)||36);
    a.cd0=Math.max(0.005,parseFloat($('pcCd0').value)||0.033);
    a.e=Math.max(0.4,Math.min(1,parseFloat($('pcE').value)||0.75));
  } else $('pcCustomWrap').style.display='none';
  a.Wn=a.W*LB_N; a.Sm=a.S*FT2_M2; a.AR=a.b*a.b/a.S; a.k=1/(Math.PI*a.AR*a.e);
  return a;
}
function pcPerf(a,V,rho){ const q=0.5*rho*V*V, CL=a.Wn/(q*a.Sm);
  const Dp=q*a.Sm*a.cd0; let Di=q*a.Sm*a.k*CL*CL;
  const Vs=a.vs/MS_KT; if(V<Vs){ const x=(Vs-V)/Vs; Di*=1+6*x*x; }
  const D=Dp+Di;
  return {Dp,Di,D,Pp:Dp*V,Pi:Di*V,Pr:D*V,CL}; }
function pcSpeeds(a,rho){
  const Vmd=Math.sqrt(2*a.Wn/(rho*a.Sm*Math.sqrt(a.cd0/a.k)));
  const Vmp=Math.sqrt(2*a.Wn/(rho*a.Sm*Math.sqrt(3*a.cd0/a.k)));
  return {Vmd,Vmp}; }

function drawPC(a,rho){
  const w=pcDim.w,h=pcDim.h,padL=52,padR=14,padT=34,padB=32;
  pcc.clearRect(0,0,w,h);
  const {Vmd,Vmp}=pcSpeeds(a,rho);
  const power=pcView==='power';
  const xMinKt=Math.max(10, a.vs*0.22), xMaxKt=a.vne*1.03;
  const VminMs=xMinKt/MS_KT, VmaxMs=xMaxKt/MS_KT;
  const conv=v=>power?v.Pr/HP_W:v.D*N_LBF, convI=v=>power?v.Pi/HP_W:v.Di*N_LBF, convP=v=>power?v.Pp/HP_W:v.Dp*N_LBF;
  const PaHp=Math.max(0,parseFloat($('pcHp').value)||0)*ETAP;

  const minVal=power?pcPerf(a,Vmp,rho).Pr/HP_W:pcPerf(a,Vmd,rho).D*N_LBF;
  const yMax=power?Math.max(3.5*minVal,1.25*PaHp,1.6*minVal):3.0*minVal;
  const N=140, pts=[];
  for(let i=0;i<=N;i++){ const V=VminMs+(VmaxMs-VminMs)*i/N, p=pcPerf(a,V,rho);
    pts.push({x:V*MS_KT,t:conv(p),i:convI(p),p:convP(p)}); }
  const X=kt=>padL+((kt-xMinKt)/(xMaxKt-xMinKt))*(w-padL-padR);
  const Y=y=>h-padB-(y/yMax)*(h-padT-padB);

  pcc.fillStyle='rgba(120,130,150,.12)'; pcc.fillRect(X(xMinKt),padT,Math.max(0,X(a.vs)-X(xMinKt)),h-padT-padB);
  if(power){ pcc.fillStyle='rgba(255,106,69,.13)'; pcc.fillRect(X(a.vs),padT,Math.max(0,X(Vmp*MS_KT)-X(a.vs)),h-padT-padB); }
  pcc.font='9px ui-monospace,Menlo,monospace'; pcc.textBaseline='alphabetic';
  pcc.strokeStyle='rgba(255,255,255,.08)'; pcc.fillStyle='rgba(255,255,255,.5)'; pcc.lineWidth=1;
  const yUnit=power?'hp':'lbf', yStep=niceStep(yMax,5);
  for(let y=0;y<=yMax;y+=yStep){ const yy=Y(y); pcc.beginPath();pcc.moveTo(padL,yy);pcc.lineTo(w-padR,yy);pcc.stroke(); pcc.fillText(Math.round(y),6,yy+3); }
  const xStep=niceStep(xMaxKt,7);
  for(let kt=Math.ceil(xMinKt/xStep)*xStep;kt<=xMaxKt;kt+=xStep){ if(X(kt)<w-66) pcc.fillText(Math.round(kt),X(kt)-7,h-8); }
  pcc.fillStyle='rgba(255,255,255,.55)'; pcc.fillText('kt TAS',w-44,h-8); pcc.save();
  pcc.translate(11,padT+34);pcc.rotate(-Math.PI/2);pcc.fillText(yUnit,0,0);pcc.restore();

  const line=(key,color,width,dash)=>{ pcc.save();pcc.beginPath();pcc.rect(padL,padT-4,w-padL-padR,h-padT-padB+6);pcc.clip();
    pcc.strokeStyle=color;pcc.lineWidth=width;pcc.setLineDash(dash?[4,3]:[]);pcc.beginPath();
    pts.forEach((o,idx)=>{const xx=X(o.x),yy=Y(o[key]); idx?pcc.lineTo(xx,yy):pcc.moveTo(xx,yy);}); pcc.stroke();pcc.setLineDash([]);pcc.restore(); };
  line('p','rgba(124,200,255,.5)',1.5,true);
  line('i','rgba(185,163,255,.7)',1.5,true);
  line('t','#7cf',2.6,false);
  if(power && PaHp>0 && PaHp<yMax){ const yy=Y(PaHp); pcc.strokeStyle='rgba(55,214,122,.85)';pcc.lineWidth=1.5;pcc.setLineDash([6,4]);
      pcc.beginPath();pcc.moveTo(padL,yy);pcc.lineTo(w-padR,yy);pcc.stroke();pcc.setLineDash([]);
      pcc.fillStyle='rgba(55,214,122,.9)';pcc.fillText('power available',w-padR-96,yy-4); }

  if(power && PaHp>0){ let vmaxKt=null; for(const o of pts){ if(o.t<=PaHp) vmaxKt=o.x; }
    if(vmaxKt!=null && vmaxKt<xMaxKt*0.995){ const xx=X(vmaxKt),yy=Y(PaHp);
      pcc.fillStyle='#37d67a';pcc.shadowColor='#37d67a';pcc.shadowBlur=8;pcc.beginPath();pcc.arc(xx,yy,4.5,0,7);pcc.fill();pcc.shadowBlur=0;
      pcc.font='700 11px ui-monospace,Menlo,monospace';pcc.fillStyle='rgba(55,214,122,.95)';
      const lbl='max level ≈ '+Math.round(vmaxKt)+' kt',tw=pcc.measureText(lbl).width; pcc.fillText(lbl,Math.min(xx+7,w-tw-4),yy+15); } }
  pcc.fillStyle='rgba(6,9,16,.28)'; pcc.fillRect(X(xMinKt),padT,Math.max(0,X(a.vs)-X(xMinKt)),h-padT-padB);
  pcc.fillStyle='rgba(255,255,255,.5)'; pcc.font='italic 9px ui-monospace,Menlo,monospace'; pcc.fillText('stalled — hypothetical', X(xMinKt)+4, h-padB-6);
  pcc.font='700 12px ui-monospace,Menlo,monospace';
  const vline=(kt,color,label,row)=>{ if(kt<xMinKt||kt>xMaxKt)return; const xx=X(kt); pcc.strokeStyle=color;pcc.setLineDash([2,3]);pcc.lineWidth=1;
    pcc.beginPath();pcc.moveTo(xx,padT);pcc.lineTo(xx,h-padB);pcc.stroke();pcc.setLineDash([]);
    if(label){ pcc.fillStyle=color; const tw=pcc.measureText(label).width; pcc.fillText(label, Math.min(Math.max(xx-tw/2,2), w-tw-2), row===0?14:29); } };
  vline(a.vs,'rgba(255,99,99,.95)','Vs',0);
  if(power) vline(Vmp*MS_KT,'rgba(255,184,77,.95)','',1);
  vline(Vmd*MS_KT,'rgba(55,214,122,.9)','L/Dmax',0);
  vline(a.va,'rgba(124,200,255,.9)','Va',1);
  vline(a.vno,'rgba(255,210,77,.9)','Vno',0);
  vline(a.vne,'rgba(255,99,99,.95)','Vne',1);
  const vkt=Math.max(xMinKt,Math.min(xMaxKt,+$('pcSlider').value)), pp=pcPerf(a,vkt/MS_KT,rho);
  const mx=X(vkt),my=Math.max(padT+2,Math.min(h-padB,Y(conv(pp))));
  pcc.strokeStyle='rgba(255,255,255,.25)';pcc.setLineDash([3,3]);pcc.beginPath();pcc.moveTo(mx,h-padB);pcc.lineTo(mx,my);pcc.stroke();pcc.setLineDash([]);
  pcc.fillStyle=vkt<Vmp*MS_KT?'#ff6a45':'#fff';pcc.shadowColor=pcc.fillStyle;pcc.shadowBlur=10;
  pcc.beginPath();pcc.arc(mx,my,5,0,7);pcc.fill();pcc.shadowBlur=0;
  pcVminKt=xMinKt; pcVmaxKt=xMaxKt;
}
function niceStep(max,target){ const raw=max/target,mag=Math.pow(10,Math.floor(Math.log10(raw))),n=raw/mag;
  const s=n<1.5?1:n<3?2:n<7?5:10; return s*mag; }

function calcPC(){
  const a=pcParams(), da=parseFloat($('pcDa').value)||0, rho=isa(da/FT_PER_M).rho;
  const tasPerIas=Math.sqrt(isa(0).rho/rho); ['vs','va','vno','vne'].forEach(k=>{ a[k]*=tasPerIas; });
  const {Vmd,Vmp}=pcSpeeds(a,rho);
  const xMinKt=Math.max(10, a.vs*0.22);
  const sl=$('pcSlider'); sl.min=Math.round(xMinKt); sl.max=Math.round(a.vno);
  let vkt=parseFloat(sl.value); if(vkt<+sl.min)vkt=+sl.min; if(vkt>+sl.max)vkt=+sl.max; sl.value=vkt;
  $('pcV').textContent=Math.round(vkt);
  const V=vkt/MS_KT, p=pcPerf(a,V,rho), prHp=p.Pr/HP_W;
  const PaHp=Math.max(0,parseFloat($('pcHp').value)||0)*ETAP;
  const excessHp=PaHp-prHp;
  $('pcPr').textContent=Math.round(prHp);
  const re=$('pcExcess');
  if(vkt<a.vs){ re.textContent='—'; re.parentElement.style.color='var(--ink-dim)'; }
  else { re.textContent=(excessHp>=0?'+':'−')+Math.abs(Math.round(excessHp)); re.parentElement.style.color=excessHp>=0?'#37d67a':'#ff6a45'; }
  let note;
  if(vkt<a.vs){ note='<strong>Hypothetical.</strong> The wing stalls when it exceeds its critical angle of attack, whatever the power setting; the Vs shown is a power-off figure, and power can lower it somewhat. Theoretically, if enough thrust were available to "hang the plane on the prop" (not realistic in a trainer), you could sustain flight slower — but the wing stalls first.'; }
  else if(V<Vmp){ note='<strong>Region of reversed command (back side of the power curve).</strong> Flying at very slow speeds requires high angle of attack (AoA, or alpha), so it takes <em>more</em> power to fly <em>slower</em>, nose-high. Inside this region, altitude is controlled with <em>power</em> and airspeed with <em>pitch</em> — which is why being "behind the curve" sneaks up on you on short final.'; }
  else { note='Front side of the power curve. <b>L/Dmax ≈ '+Math.round(Vmd*MS_KT)+' kt TAS</b> in this simplified model is best lift-to-drag (best glide and max range in still air). Your POH’s best-glide speed can be several knots different, so use that one (C172S: 68 KIAS); the <b>minimum-power speed ≈ '+Math.round(Vmp*MS_KT)+' kt</b> gives best endurance; in a real light single, Vx and Vy sit above it — check your POH.';
    if(Vmp*MS_KT-a.vs<2) note+=' <strong>Why no back side shows here:</strong> in this simplified model that speed falls at the clean stall for this airplane. The real one still has a back side, because drag rises faster near the stall than the model assumes.'; }
  if(vkt>=a.vs){ note += excessHp>=0
    ? ' <b>Excess power ≈ '+Math.round(excessHp)+' hp</b> (the green line minus the curve) is the surplus over level-flight power — what climbs or accelerates the airplane. In this simplified model it peaks at the min-power speed; real propellers lose efficiency when slow, so your POH’s Vy is considerably faster (C172S: 74 KIAS).'
    : ' Here power required exceeds power available, so at this setting you’d be <b>descending</b>, not holding altitude.'; }
  $('pcNote').innerHTML=note;
  drawPC(a,rho);
}
function initPC(){ const s=$('pcAcft'); for(const k in AIRCRAFT_PC){const o=document.createElement('option');o.value=k;o.textContent=AIRCRAFT_PC[k].n;s.appendChild(o);} s.value='c172'; }

function pcSyncPower(from){
  const a=pcParams(), da=parseFloat($('pcDa').value)||0, ratedAtAlt=a.hp*gagg(densityRatioAtFt(da));
  if(from==='hp'){ const hp=Math.max(0,parseFloat($('pcHp').value)||0);
    $('pcPow').value = ratedAtAlt>0 ? Math.round(Math.min(100, hp/ratedAtAlt*100)) : 0; }
  else { const pct=Math.max(0,Math.min(100,parseFloat($('pcPow').value)||0));
    $('pcHp').value = Math.round(ratedAtAlt*pct/100); }
}

function skyToAlt(clientY){
  const r=sky.getBoundingClientRect(); const pad=14*(sky.height/r.height);
  const yCanvas=(clientY-r.top)*(sky.height/r.height);
  const frac=1-(yCanvas-pad)/(sky.height-2*pad);
  return Math.max(0,Math.min(MAX_ALT,frac*MAX_ALT));
}

// ---- Koch chart: takeoff / climb derating from pressure altitude + temperature ----
// Density altitude via the standard NWS/Embree relation (matches kochchart.com).
// DA = 145426 * (1 - sigma^0.235), sigma = density ratio.
function kochSigma(paFt, tC){
  return Math.pow((288.16 - paFt*0.0019812)/288.16, 5.2563) / ((273.16 + tC)/288.16);
}
function kochDA(sigma){ return 145426*(1 - Math.pow(Math.max(1e-6,sigma), 0.235)); }
// Takeoff-distance multiplier ~ sigma^-4.0, calibrated to FAA Koch chart reference
// points (+230% at ~9,800 ft DA); conservative (over-estimates) at low DA.
function kochTOpct(sigma, cs){ return (Math.pow(Math.max(1e-6,sigma), -4.0) - 1)*100*(cs?0.867:1); }
// Climb-rate loss: quadratic fit to the FAA Koch chart (within about 1.5 points up to 11,000 ft DA).
function kochClimbLoss(daFt, cs){ const k=Math.min(16,Math.max(0,daFt/1000)); return Math.min(95,(10.24*k-0.2655*k*k)*(cs?7.0/7.5:1)); }

// Landing distance scales ~ 1/density-ratio (ground roll proportional to TAS^2,
// TAS proportional to 1/sqrt(sigma)) -> about +3.5% per 1,000 ft DA.
function kochLDpct(sigma){ return (1/Math.max(1e-6,sigma) - 1)*100; }
function kRoundRect(x,y,w,h,r){ r=Math.min(r,h/2,w/2); kc.beginPath();
  kc.moveTo(x+r,y); kc.arcTo(x+w,y,x+w,y+h,r); kc.arcTo(x+w,y+h,x,y+h,r);
  kc.arcTo(x,y+h,x,y,r); kc.arcTo(x,y,x+w,y,r); kc.closePath(); }
function kPlane(x,y,col){ kc.save(); kc.fillStyle=col; kc.shadowColor=col; kc.shadowBlur=8;
  kc.beginPath(); kc.moveTo(x+9,y); kc.lineTo(x-6,y-6); kc.lineTo(x-2,y); kc.lineTo(x-6,y+6);
  kc.closePath(); kc.fill(); kc.restore(); }

function calcKoch(){
  const pa=commaInt($('kPa').value);
  let oat=parseFloat($('kOat').value);
  if(kTempUnit==='F' && !isNaN(oat)) oat=(oat-32)*5/9;
  const hint=tempHint(oat,kTempUnit);
  if(isNaN(oat) || hint){
    // no temperature, no answer: assuming a standard day would hide the penalty on a hot one
    ['kDa','kToPct','kLdPct','kRocPct','kToOut','kLdOut','kRocOut'].forEach(id=>{ $(id).textContent='—'; });
    $('kNote').textContent=hint || 'Enter the outside air temperature to see the takeoff and landing penalty.';
    kc.clearRect(0,0,kDim.w,kDim.h); return;
  }
  const cs=$('kProp').value==='cs';
  const sigma=kochSigma(pa,oat), da=kochDA(sigma);
  const toPct=kochTOpct(sigma,cs), ldPct=kochLDpct(sigma), climbLoss=kochClimbLoss(da,cs);
  const baseTo=Math.max(0,commaInt($('kTo').value)), baseLd=Math.max(0,commaInt($('kLd').value)), baseRoc=Math.max(0,commaInt($('kRoc').value));
  const daTo=baseTo*(1+toPct/100), daLd=baseLd*(1+ldPct/100);
  $('kDa').textContent=fmt(da);
  const sgn=p=>(Math.round(p)>=0?'+':'−')+Math.abs(Math.round(p))+'%';
  const chg=p=>Math.abs(Math.round(p))+'% '+(Math.round(p)>=0?'longer':'shorter');
  $('kToPct').textContent=sgn(toPct);
  $('kLdPct').textContent=sgn(ldPct);
  $('kRocPct').textContent=(Math.round(climbLoss)?'−':'')+Math.round(climbLoss)+'%';
  $('kToOut').textContent=fmt(daTo);
  $('kLdOut').textContent=fmt(daLd);
  $('kRocOut').textContent=fmt(baseRoc*(1-climbLoss/100));
  const toEl=$('kToPct'); toEl.style.color = toPct>=150?'#ff4d4d':toPct>=70?'#ff6a45':toPct>=30?'#ffb84d':'#37d67a';
  let note='At <strong>'+fmt(pa)+' ft</strong> pressure altitude and <strong>'+Math.round(oat)+'°C</strong>, density altitude is about <strong>'+fmt(da)+' ft</strong>. '
    +'Expect the <strong>takeoff distance (to clear 50 ft) about '+chg(toPct)+'</strong> and the <strong>landing distance about '+chg(ldPct)+'</strong> than a sea-level standard day, with climb rate down about <strong>'+Math.round(climbLoss)+'%</strong>. ';
  if(baseTo>0) note+='A '+fmt(baseTo)+' ft sea-level takeoff becomes roughly <strong>'+fmt(daTo)+' ft</strong>; a '+fmt(baseLd)+' ft landing becomes about <strong>'+fmt(daLd)+' ft</strong>. ';
  note+=(toPct>=100?'That is a serious high/hot penalty — verify against your POH and the runway available.':'Always confirm against your POH and runway available.');
  if(toPct>260 || climbLoss>90) note+=' These conditions are beyond the printed FAA Koch chart, so the figures are extrapolated and may be far off.';
  $('kNote').innerHTML=note;
  drawKoch(toPct,ldPct,baseTo,baseLd,daTo,daLd);
}
function drawKoch(toPct,ldPct,baseTo,baseLd,daTo,daLd){
  const w=kDim.w,h=kDim.h,padL=12,padR=14,padT=8,padB=20;
  kc.clearRect(0,0,w,h);
  const maxD=Math.max(daTo,daLd,baseTo,baseLd,1)*1.06;
  const plotW=w-padL-padR, X=d=>padL+(d/maxD)*plotW;
  const laneH=(h-padT-padB)/2;
  function lane(yTop,label,base,da,pct,col){
    const stripY=yTop+20, stripH=laneH-30, cy=stripY+stripH/2;
    kc.fillStyle='rgba(255,255,255,.05)'; kRoundRect(padL,stripY,plotW,stripH,6); kc.fill();
    kc.strokeStyle='rgba(255,255,255,.20)'; kc.lineWidth=2; kc.setLineDash([11,9]);
    kc.beginPath(); kc.moveTo(padL+8,cy); kc.lineTo(padL+plotW-8,cy); kc.stroke(); kc.setLineDash([]);
    const g=kc.createLinearGradient(padL,0,X(da),0);
    g.addColorStop(0,col+'cc'); g.addColorStop(1,col+'66');
    kc.fillStyle=g; kRoundRect(padL,stripY,Math.max(3,X(da)-padL),stripH,6); kc.fill();
    if(base>0){ const sx=X(base);
      kc.strokeStyle='rgba(255,255,255,.85)'; kc.lineWidth=1.5; kc.setLineDash([4,3]);
      kc.beginPath(); kc.moveTo(sx,stripY-3); kc.lineTo(sx,stripY+stripH+3); kc.stroke(); kc.setLineDash([]);
      kc.fillStyle='rgba(255,255,255,.85)'; kc.font='9px ui-monospace,monospace'; kc.textAlign='center';
      kc.fillText('sea level', sx, stripY+stripH+14); }
    kPlane(Math.min(X(da),w-padR-2), cy, col);
    kc.textAlign='left'; kc.fillStyle='#cdd6e6'; kc.font='700 11px ui-monospace,monospace';
    kc.fillText(label, padL+2, yTop+12);
    kc.fillStyle=col; kc.font='700 13px ui-monospace,monospace';
    kc.fillText(fmt(da)+' ft  ('+(Math.round(pct)>=0?'+':'−')+Math.abs(Math.round(pct))+'%)', padL+72, yTop+12);
  }
  lane(padT, 'TAKEOFF', baseTo, daTo, toPct, '#ff6a45');
  lane(padT+laneH, 'LANDING', baseLd, daLd, ldPct, '#77ccff');
  kc.textAlign='left';
}
function setupKoch(){
  kChart=$('kChart'); if(!kChart) return false;
  kc=kChart.getContext('2d'); kDim=fit(kChart,kc);
  ['kPa','kOat','kProp','kTo','kLd','kRoc'].forEach(id=>$(id).addEventListener('input',calcKoch));
  $('kOatUnit').addEventListener('click',()=>{ const inp=$('kOat'); const v=parseFloat(inp.value);
    if(kTempUnit==='C'){ kTempUnit='F'; if(!isNaN(v)) inp.value=c2f(v); $('kOatUnit').textContent='°F'; }
    else { kTempUnit='C'; if(!isNaN(v)) inp.value=f2c(v); $('kOatUnit').textContent='°C'; }
    calcKoch(); });
  ['kPa','kTo','kLd'].forEach(id=>$(id).addEventListener('blur',()=>{ const v=$(id).value.trim(); if(v!=='') $(id).value=fmt(commaInt(v)); }));
  calcKoch();
  return true;
}

// ---- Crosswind calculator: headwind/tailwind + crosswind components ----
function calcCross(){
  const rwy=((parseFloat($('xRwy').value)||0)%360+360)%360;
  const wdir=((parseFloat($('xWdir').value)||0)%360+360)%360;
  const wspd=Math.max(0,parseFloat($('xWspd').value)||0);
  let ang=wdir-rwy; while(ang>180)ang-=360; while(ang<-180)ang+=360;
  const rad=ang*Math.PI/180;
  const head=wspd*Math.cos(rad), cross=wspd*Math.sin(rad);
  const hR=Math.round(head)+0;
  const he=$('xHead'); he.textContent=(hR>=0?'+':'−')+Math.abs(hR);
  he.style.color = hR>=0?'#37d67a':'#ff5252';
  $('xCross').textContent=Math.abs(Math.round(cross))+' '+(Math.abs(Math.round(cross))===0?'':(cross>=0?'R':'L'));
  $('xAngle').textContent=Math.round(Math.abs(ang))+'°';
  let note='Wind '+String(Math.round(wdir)%360||360).padStart(3,'0')+'° at '+Math.round(wspd)+' kt, '+Math.round(Math.abs(ang))+'° off the nose. '
    +'<strong>'+Math.abs(Math.round(cross))+' kt crosswind from the '+(cross>=0?'right':'left')+'</strong>'
    +' and a <strong>'+Math.abs(Math.round(head))+' kt '+(hR>=0?'headwind':'tailwind')+'</strong>. ';
  if(hR<0) note+='Note the <strong>tailwind component</strong> — check your takeoff/landing distance and consider the reciprocal runway. ';
  else note+='Compare the crosswind against your aircraft’s demonstrated crosswind component and your personal limits.';
  $('xNote').innerHTML=note;
  drawCross(rwy,wdir,wspd,ang,head,cross);
}
function drawCross(rwy,wdir,wspd,ang,head,cross){
  const w=xDim.w,h=xDim.h; xc.clearRect(0,0,w,h);
  const cx=w/2, cy=h/2, R=Math.min(w,h)/2-26;
  xc.save(); xc.translate(cx,cy);
  xc.strokeStyle='rgba(255,255,255,.12)';xc.lineWidth=1;xc.beginPath();xc.arc(0,0,R,0,7);xc.stroke();
  const rwLen=R*1.45, rwW=26;
  xc.fillStyle='rgba(255,255,255,.08)';xc.strokeStyle='rgba(255,255,255,.45)';xc.lineWidth=2;
  xc.fillRect(-rwW/2,-rwLen/2,rwW,rwLen);xc.strokeRect(-rwW/2,-rwLen/2,rwW,rwLen);
  xc.strokeStyle='rgba(255,255,255,.6)';xc.setLineDash([7,9]);xc.lineWidth=1.5;
  xc.beginPath();xc.moveTo(0,-rwLen/2+10);xc.lineTo(0,rwLen/2-10);xc.stroke();xc.setLineDash([]);
  const num=Math.round(rwy/10)||36, recip=((num+18-1)%36)+1;
  xc.fillStyle='#cdd6e6';xc.font='700 14px ui-monospace,Menlo,monospace';xc.textAlign='center';
  xc.fillText((num<10?'0':'')+num, 0, rwLen/2-14);
  xc.fillText((recip<10?'0':'')+recip, 0, -rwLen/2+22);
  const a=ang*Math.PI/180, fx=Math.sin(a)*R, fy=-Math.cos(a)*R;
  xc.strokeStyle='#4ea1ff';xc.fillStyle='#4ea1ff';xc.lineWidth=3.5;
  xc.beginPath();xc.moveTo(fx,fy);xc.lineTo(fx*0.18,fy*0.18);xc.stroke();
  const ah=Math.atan2(fy*0.18-fy, fx*0.18-fx);
  xc.beginPath();xc.moveTo(fx*0.18,fy*0.18);
  xc.lineTo(fx*0.18-12*Math.cos(ah-0.4),fy*0.18-12*Math.sin(ah-0.4));
  xc.lineTo(fx*0.18-12*Math.cos(ah+0.4),fy*0.18-12*Math.sin(ah+0.4));
  xc.closePath();xc.fill();
  xc.fillStyle='#9fd0ff';xc.font='700 12px ui-monospace,Menlo,monospace';
  xc.fillText(Math.round(wspd)+' kt', fx*1.04, fy*1.04+4);
  const scale=R/Math.max(wspd,1)*0.72;
  xc.strokeStyle='#ff6a45';xc.lineWidth=3;xc.setLineDash([4,3]);
  xc.beginPath();xc.moveTo(0,0);xc.lineTo(cross*scale,0);xc.stroke();xc.setLineDash([]);
  xc.strokeStyle=head>=0?'#37d67a':'#ff5252';
  xc.beginPath();xc.moveTo(0,0);xc.lineTo(0,-head*scale);xc.stroke();
  // live magnitude labels at each component-line tip — move/resize with the lines as you drag
  xc.font='700 11px ui-monospace,Menlo,monospace';xc.shadowColor='rgba(0,0,0,.9)';xc.shadowBlur=3;
  if(Math.abs(cross)>=0.5){
    xc.fillStyle='#ff9d6b';xc.textBaseline='alphabetic';xc.textAlign=cross>=0?'left':'right';
    xc.fillText(Math.abs(Math.round(cross))+' kt', cross*scale+(cross>=0?6:-6), -7);
  }
  if(Math.abs(head)>=0.5){
    xc.fillStyle=head>=0?'#37d67a':'#ff5252';xc.textBaseline='middle';xc.textAlign='left';
    xc.fillText(Math.abs(Math.round(head))+' kt', 8, -head*scale);
  }
  xc.restore();
  xc.fillStyle='#ff9d6b';xc.font='700 11px ui-monospace,Menlo,monospace';xc.textAlign='left';
  xc.fillText(Math.abs(Math.round(cross))+' kt xwind'+(Math.round(cross)===0?'':cross>0?' from right':' from left'), 10, h-12);
  xc.fillStyle=head>=0?'#37d67a':'#ff5252';xc.textAlign='right';
  xc.fillText((head>=0?'headwind ':'tailwind ')+Math.abs(Math.round(head))+' kt', w-10, h-12);
}
function setupCross(){
  xChart=$('xChart'); if(!xChart) return false;
  xc=xChart.getContext('2d'); xDim=fit(xChart,xc);
  ['xRwy','xWdir','xWspd'].forEach(id=>$(id).addEventListener('input',calcCross));
  (function(){ let drag=false;
    const toDir=e=>{ const r=xChart.getBoundingClientRect(); const px=e.clientX-r.left-r.width/2, py=e.clientY-r.top-r.height/2;
      let deg=Math.atan2(px,-py)*180/Math.PI; const rwy=((parseFloat($('xRwy').value)||0)); let wd=rwy+deg; wd=((Math.round(wd)%360)+360)%360||360; return wd; };
    const set=e=>{ $('xWdir').value=Math.round(toDir(e)); calcCross(); };
    xChart.addEventListener('pointerdown',e=>{drag=true;xChart.setPointerCapture(e.pointerId);set(e);});
    xChart.addEventListener('pointermove',e=>{if(drag)set(e);});
    xChart.addEventListener('pointerup',()=>drag=false);
  })();
  calcCross();
  return true;
}

function setupExplorer(){
  sky=$('sky'); if(!sky) return false;
  air=$('air'); curve=$('curve');
  skc=sky.getContext('2d'); ac=air.getContext('2d'); cc=curve.getContext('2d');
  airDim=fit(air,ac); curveDim=fit(curve,cc); skyDim=fit(sky,skc);
  slider=$('slider');
  slider.addEventListener('input',e=>update(+e.target.value));
  document.querySelectorAll('.chip[data-alt]').forEach(c=>c.addEventListener('click',()=>update(+c.dataset.alt)));
  $('geoExplore').addEventListener('click',useMyAltitude);
  sky.addEventListener('pointerdown',e=>{dragging=true;sky.setPointerCapture(e.pointerId);update(skyToAlt(e.clientY));});
  sky.addEventListener('pointermove',e=>{if(dragging)update(skyToAlt(e.clientY));});
  sky.addEventListener('pointerup',()=>dragging=false);
  update(500);
  drawAir();
  return true;
}

function setupDA(){
  daChart=$('daChart'); if(!daChart) return false;
  dac=daChart.getContext('2d'); daDim=fit(daChart,dac);
  setupWx(DA_TOOL);
  (function(){ let drag=false;
    const toOAT=e=>{ const r=daChart.getBoundingClientRect(),padL=46,padR=14; let f=(e.clientX-r.left-padL)/(r.width-padL-padR); f=Math.max(0,Math.min(1,f)); return -25+f*75; };
    const set=e=>{ const tC=toOAT(e); $('oat').value=(tempUnit==='F')?Math.round(tC*9/5+32):Math.round(tC); wxEdited(); };
    daChart.addEventListener('pointerdown',e=>{drag=true;daChart.setPointerCapture(e.pointerId);set(e);});
    daChart.addEventListener('pointermove',e=>{if(drag)set(e);});
    daChart.addEventListener('pointerup',()=>drag=false);
  })();
  $('oatUnit').addEventListener('click',()=>{ const inp=$('oat'); const v=parseFloat(inp.value);
    if(tempUnit==='C'){ tempUnit='F'; if(!isNaN(v)) inp.value=c2f(v); $('oatUnit').textContent='°F'; }
    else { tempUnit='C'; if(!isNaN(v)) inp.value=f2c(v); $('oatUnit').textContent='°C'; }
    calcDA(); });
  calcDA();
  const q=(new URLSearchParams(location.search).get('icao')||'').trim().toUpperCase();
  if(/^[A-Z0-9]{3,4}$/.test(q)){ $('icao').value=q; lookupAirport(); }
  return true;
}

function setupCabin(){
  cabinChart=$('cabinChart'); if(!cabinChart) return false;
  cbc=cabinChart.getContext('2d'); cabinDim=fit(cabinChart,cbc);
  initAircraft();
  ['acft','cruise','customDp'].forEach(id=>$(id).addEventListener('input',calcCabin));
  (function(){ let drag=false;
    const toAlt=e=>{ const r=cabinChart.getBoundingClientRect(),padL=44,padR=14; let f=(e.clientX-r.left-padL)/(r.width-padL-padR); f=Math.max(0,Math.min(1,f)); return Math.round(f*cabinXMax/500)*500; };
    const set=e=>{ $('cruise').value=toAlt(e); calcCabin(); };
    cabinChart.addEventListener('pointerdown',e=>{drag=true;cabinChart.setPointerCapture(e.pointerId);set(e);});
    cabinChart.addEventListener('pointermove',e=>{if(drag)set(e);});
    cabinChart.addEventListener('pointerup',()=>drag=false);
  })();
  calcCabin();
  return true;
}

function setupHP(){
  hpChart=$('hpChart'); if(!hpChart) return false;
  hpc=hpChart.getContext('2d'); hpDim=fit(hpChart,hpc);
  initHP();
  ['hpAcft','hpDa','hpCustom'].forEach(id=>$(id).addEventListener('input',calcHP));
  (function(){ let drag=false;
    const toDa=e=>{ const r=hpChart.getBoundingClientRect(),padL=42,padR=14; let f=(e.clientX-r.left-padL)/(r.width-padL-padR); f=Math.max(0,Math.min(1,f)); return Math.round(f*30000/100)*100; };
    const set=e=>{ $('hpDa').value=fmt(toDa(e)); calcHP(); };
    hpChart.addEventListener('pointerdown',e=>{drag=true;hpChart.setPointerCapture(e.pointerId);set(e);});
    hpChart.addEventListener('pointermove',e=>{if(drag)set(e);});
    hpChart.addEventListener('pointerup',()=>drag=false);
  })();
  const ud=$('useDa'); if(ud) ud.addEventListener('click',()=>{ $('hpDa').value=fmt(lastDA); calcHP(); });
  $('hpDa').addEventListener('blur',()=>{ const v=$('hpDa').value.trim(); if(v!=='') $('hpDa').value=fmt(commaInt(v)); });
  calcHP();
  return true;
}

function setupPC(){
  pcChart=$('pcChart'); if(!pcChart) return false;
  pcc=pcChart.getContext('2d'); pcDim=fit(pcChart,pcc);
  initPC();
  pcSyncPower('pct');
  ['pcAcft','pcDa','pcW','pcS','pcB','pcCd0','pcE'].forEach(id=>$(id).addEventListener('input',()=>{ pcSyncPower('pct'); calcPC(); }));
  $('pcPow').addEventListener('input',()=>{ pcSyncPower('pct'); calcPC(); });
  $('pcHp').addEventListener('input',()=>{ pcSyncPower('hp'); calcPC(); });
  $('pcSlider').addEventListener('input',calcPC);
  const upd=$('usePcDa'); if(upd) upd.addEventListener('click',()=>{ $('pcDa').value=Math.round(lastDA); pcSyncPower('pct'); calcPC(); });
  (function(){ let drag=false;
    const toKt=e=>{ const r=pcChart.getBoundingClientRect(),padL=52,padR=14; let f=(e.clientX-r.left-padL)/(r.width-padL-padR); f=Math.max(0,Math.min(1,f)); return pcVminKt+f*(pcVmaxKt-pcVminKt); };
    const set=e=>{ const sl=$('pcSlider'); let kt=Math.round(toKt(e)); kt=Math.max(+sl.min,Math.min(+sl.max,kt)); sl.value=kt; calcPC(); };
    pcChart.addEventListener('pointerdown',e=>{drag=true;pcChart.setPointerCapture(e.pointerId);set(e);});
    pcChart.addEventListener('pointermove',e=>{if(drag)set(e);});
    pcChart.addEventListener('pointerup',()=>drag=false);
  })();
  calcPC();
  return true;
}

// ---- Pressure altitude calculator: altimeter setting + field elevation -> PA (+ DA) ----
let pacUnit='inHg', pacTempU='C';
function isaTempC(paFt){ return paFt<=36089 ? 15-1.98*(paFt/1000) : -56.5; }
function calcPAC(){
  const elev=commaInt($('pacElev').value);
  const rawSet=parseFloat($('pacSet').value);
  if(pacUnit==='inHg'&&rawSet>=800&&rawSet<=1100){ pacUnit='hPa'; $('pacUnit').textContent='hPa'; }
  else if(pacUnit==='hPa'&&rawSet>=25&&rawSet<=33){ pacUnit='inHg'; $('pacUnit').textContent='inHg'; }
  const inHg=isNaN(rawSet)?29.92:altimInHg(rawSet);
  const corr=(29.92-inHg)*1000;
  const pa=elev+corr;
  if(isNaN(inHg)){ $('pacCorr').textContent=$('pacPA').textContent=$('pacDA').textContent='—'; $('pacNote').textContent=ALTIM_HINT; return; }
  $('pacCorr').textContent=(corr>=0?'+':'')+fmt(corr);
  if($('pacElev').value.trim()===''){ $('pacPA').textContent=$('pacDA').textContent='—'; $('pacNote').textContent='Enter the field elevation to get pressure altitude.'; return; }
  $('pacPA').textContent=fmt(pa);
  const isaT=isaTempC(pa);
  let oat=parseFloat($('pacOat').value);
  if(pacTempU==='F'&&!isNaN(oat)) oat=(oat-32)*5/9;
  let daTxt;
  if(isNaN(oat) || tempHint(oat,pacTempU)){ $('pacDA').textContent='—';
    daTxt=' '+(isNaN(oat)?'Add the outside air temperature to also get density altitude.':tempHint(oat,pacTempU)); }
  else { const da=pa+120*(oat-isaT); $('pacDA').textContent=fmt(da);
    daTxt=' With OAT '+Math.round(pacTempU==='F'?oat*9/5+32:oat)+'°'+pacTempU+' (ISA '+(oat-isaT>=0?'+':'')+Math.round(oat-isaT)+' °C), density altitude is <strong>'+fmt(da)+' ft</strong> — the altitude your aircraft <em>performs</em> at.'; }
  $('pacNote').innerHTML='PA = '+fmt(elev)+' ft + (29.92 − '+inHg.toFixed(pacUnit==='hPa'?3:2)+') × 1,000 = <strong>'+fmt(pa)+' ft</strong>.'+(isNaN(rawSet)?' No altimeter setting is entered, so the standard 29.92 is assumed.':'')+daTxt;
}
function setupPAC(){
  if(!$('pacPA')) return false;
  setupWx(PA_TOOL);
  $('pacUnit').addEventListener('click',()=>{ const i=$('pacSet'); const v=parseFloat(i.value);
    if(pacUnit==='inHg'){ pacUnit='hPa'; if(!isNaN(v)) i.value=Math.round(v/0.0295300); $('pacUnit').textContent='hPa'; }
    else { pacUnit='inHg'; if(!isNaN(v)) i.value=(v*0.0295300).toFixed(2); $('pacUnit').textContent='inHg'; }
    calcPAC(); });
  $('pacTempUnit').addEventListener('click',()=>{ const i=$('pacOat'); const v=parseFloat(i.value);
    if(pacTempU==='C'){ pacTempU='F'; if(!isNaN(v)) i.value=c2f(v); $('pacTempUnit').textContent='°F'; }
    else { pacTempU='C'; if(!isNaN(v)) i.value=f2c(v); $('pacTempUnit').textContent='°C'; }
    calcPAC(); });
  calcPAC();
  return true;
}

// ---- Oxygen at altitude: pressure, effective O2 %, PO2, estimated SpO2, TUC ----
let o2Unit='ft', o2Cv, o2c, o2Dim, o2CurFt=8000;
function calcO2(){
  const v=commaInt($('o2Alt').value);
  let ft=o2Unit==='m'?v*FT_PER_M:v;
  ft=Math.max(-1400,Math.min(40000,ft));
  o2CurFt=ft;
  const {P}=isa(ft/FT_PER_M);
  const Pmm=P*MMHG_PER_PA;
  const eff=20.95*P/P0;
  const po2=FIO2*Pmm;
  const {sat:s,beyond,satTxt}=bodyO2(ft,Pmm);
  const pct=Math.round(P/P0*100);
  $('o2Eff').textContent=eff.toFixed(1);
  $('o2Spo2').innerHTML=satTxt;
  $('o2Po2').textContent=Math.round(po2);
  $('o2Press').textContent=Math.round(P/100)+' hPa · '+(P/PA_PER_INHG).toFixed(2)+'"';
  const t=tuc(ft);
  let feel;
  if(ft<5000) feel='Essentially no effect for healthy people at rest.';
  else if(ft<8000) feel='Mild — slight breathlessness on exertion; night vision starts to degrade above ~5,000 ft.';
  else if(ft<10000) feel='About an airliner cabin at cruise. Noticeable on exertion; mild fatigue or headache possible after hours.';
  else if(ft<=12500) feel='Night vision is reduced, and judgment can start to slip with time, especially above 12,000 ft — the FAA recommends supplemental oxygen above 10,000 ft by day.';
  else if(ft<=14000) feel='FAR 91.211 territory: required crew oxygen after 30 minutes here. Headache, fatigue, and impaired thinking are common.';
  else if(ft<18000) feel='Most unacclimatized people develop clear hypoxia symptoms — crew oxygen is required continuously above 14,000 ft.';
  else if(ft<25000) feel='Severe hypoxia. Acclimatized mountaineers function here; unacclimatized people deteriorate quickly.';
  else feel='Extreme altitude — consciousness fades rapidly without supplemental oxygen.';
  $('o2Note').innerHTML='At <strong>'+fmt(ft)+' ft</strong> ('+fmt(ft/FT_PER_M)+' m) each breath contains <strong>'+pct+'%</strong> of the oxygen molecules it holds at sea level — like breathing <strong>'+eff.toFixed(1)+'% oxygen</strong> air. Estimated SpO₂ for an unacclimatized adult '+(beyond?'is <strong>below 20%</strong>, past the range of this model':'≈ <strong>'+satTxt+'%</strong>')+'. '+feel+(t?' <strong>Time of useful consciousness ≈ '+t+'.</strong>':'');
  drawO2(ft,s,satTxt.replace('&lt;','<'));
}
function drawO2(ft,sNow,txt){
  const w=o2Dim.w,h=o2Dim.h,padL=44,padR=14,padT=14,padB=26,aMax=30000;
  o2c.clearRect(0,0,w,h);
  const X=a=>padL+(a/aMax)*(w-padL-padR);
  const Y=s=>padT+(1-s/100)*(h-padT-padB);
  o2c.fillStyle='rgba(255,77,77,.07)';
  o2c.fillRect(padL,Y(80),w-padL-padR,Y(0)-Y(80));
  o2c.font='9px ui-monospace,Menlo,monospace';o2c.textBaseline='alphabetic';
  o2c.strokeStyle='rgba(255,255,255,.08)';o2c.fillStyle='rgba(255,255,255,.5)';o2c.lineWidth=1;
  for(let s=0;s<=100;s+=20){ const yy=Y(s); o2c.beginPath();o2c.moveTo(padL,yy);o2c.lineTo(w-padR,yy);o2c.stroke(); o2c.fillText(s+'%',8,yy+3); }
  for(let a=0;a<=aMax;a+=5000){ if(X(a)<w-78) o2c.fillText((a/1000)+'k',X(a)-6,h-8); }
  o2c.fillStyle='rgba(255,255,255,.55)';o2c.fillText('altitude ft',w-56,h-8);
  o2c.fillStyle='rgba(255,77,77,.6)';o2c.fillText('hypoxia danger',padL+6,Y(80)+11);
  o2c.strokeStyle='#7cc8ff';o2c.lineWidth=2.4;o2c.beginPath();
  for(let a=0;a<=aMax;a+=250){
    const xx=X(a),yy=Y(bodyO2(a).sat);
    if(a===0)o2c.moveTo(xx,yy);else o2c.lineTo(xx,yy);
  }
  o2c.stroke();
  const mft=Math.max(0,Math.min(aMax,ft)), mx=X(mft), my=Y(sNow);
  o2c.strokeStyle='rgba(255,255,255,.25)';o2c.setLineDash([3,3]);o2c.beginPath();o2c.moveTo(mx,h-padB);o2c.lineTo(mx,my);o2c.lineTo(padL,my);o2c.stroke();o2c.setLineDash([]);
  o2c.fillStyle='#ffb84d';o2c.shadowColor='#ffb84d';o2c.shadowBlur=10;o2c.beginPath();o2c.arc(mx,my,5,0,7);o2c.fill();o2c.shadowBlur=0;
  o2c.font='700 11px ui-monospace,Menlo,monospace';o2c.fillStyle='#ffd24d';
  const lbl=txt+'% SpO₂',tw=o2c.measureText(lbl).width;
  o2c.fillText(lbl,Math.min(mx+8,w-padR-tw),Math.max(padT+10,my-7));
}
function setupO2(){
  o2Cv=$('o2Chart'); if(!o2Cv) return false;
  o2c=o2Cv.getContext('2d'); o2Dim=fit(o2Cv,o2c);
  $('o2Alt').addEventListener('input',calcO2);
  $('o2Alt').addEventListener('blur',()=>{ const v=$('o2Alt').value.trim(); if(v!=='') $('o2Alt').value=fmt(commaInt(v)); });
  $('o2UnitBtn').addEventListener('click',()=>{ const i=$('o2Alt');
    if(o2Unit==='ft'){ o2Unit='m'; i.value=fmt(o2CurFt/FT_PER_M); $('o2UnitBtn').textContent='m'; }
    else { o2Unit='ft'; i.value=fmt(o2CurFt); $('o2UnitBtn').textContent='ft'; }
    calcO2(); });
  document.querySelectorAll('.o2chip').forEach(c=>c.addEventListener('click',()=>{ const ft=+c.dataset.ft; $('o2Alt').value=fmt(o2Unit==='m'?ft/FT_PER_M:ft); calcO2(); }));
  (function(){ let drag=false;
    const toAlt=e=>{ const r=o2Cv.getBoundingClientRect(),padL=44,padR=14; let f=(e.clientX-r.left-padL)/(r.width-padL-padR); f=Math.max(0,Math.min(1,f)); return Math.round(f*30000/100)*100; };
    const set=e=>{ const ft=toAlt(e); $('o2Alt').value=fmt(o2Unit==='m'?ft/FT_PER_M:ft); calcO2(); };
    o2Cv.addEventListener('pointerdown',e=>{drag=true;o2Cv.setPointerCapture(e.pointerId);set(e);});
    o2Cv.addEventListener('pointermove',e=>{if(drag)set(e);});
    o2Cv.addEventListener('pointerup',()=>drag=false);
  })();
  calcO2();
  return true;
}

// ---- Cloud base: temperature / dew point spread ----
let cbTempU='C', cbCv, cldc, cldDim;
function calcCB(){
  const tRaw=parseFloat($('cbT').value), tdRaw=parseFloat($('cbTd').value);
  const elev=commaInt($('cbElev').value);
  if(isNaN(tRaw)||isNaN(tdRaw)){ $('cbAgl').textContent='—'; $('cbMsl').textContent='—'; $('cbSpread').textContent='—';
    $('cbNote').innerHTML='Enter the surface temperature and dew point to estimate the cumulus cloud base.'; drawCB(null,elev); return; }
  let tC=tRaw, tdC=tdRaw;
  if(cbTempU==='F'){ tC=(tRaw-32)*5/9; tdC=(tdRaw-32)*5/9; }
  const hint=tempHint(tC,cbTempU); if(hint){ $('cbAgl').textContent=$('cbMsl').textContent=$('cbSpread').textContent='—'; $('cbNote').textContent=hint; drawCB(null,elev); return; }
  const spread=tC-tdC;
  $('cbSpread').textContent=(cbTempU==='F'?(spread*9/5).toFixed(1)+' °F':spread.toFixed(1)+' °C');
  if(spread<=0){ $('cbAgl').textContent='0'; $('cbMsl').textContent=fmt(elev);
    $('cbNote').innerHTML='Temperature is at or below the dew point — the air is saturated at the surface. Expect <strong>fog or a very low ceiling</strong>, not a usable VFR cloud base.'; drawCB(0,elev); return; }
  const agl=cbTempU==='F'?spread*9/5/4.4*1000:spread/2.5*1000;
  const msl=agl+elev;
  $('cbAgl').textContent=fmt(agl); $('cbMsl').textContent=fmt(msl);
  $('cbNote').innerHTML='Estimated cumulus base ≈ <strong>'+fmt(agl)+' ft AGL</strong>'+(elev?' (<strong>'+fmt(msl)+' ft MSL</strong> with your '+fmt(elev)+' ft field elevation)':'')+'. Formula: '+(cbTempU==='F'?'spread ÷ 4.4 °F × 1,000 ft':'spread ÷ 2.5 °C × 1,000 ft')+'. It estimates <em>convective</em> (cumulus) bases in well-mixed daytime air — stratus, frontal cloud, and inversions don’t follow it. Always check METARs, TAFs and the GFA.';
  drawCB(agl,elev);
}
function drawCB(agl,elev){
  const w=cldDim.w,h=cldDim.h,padL=44,padR=14,padT=14,padB=26,step=agl>12000?4000:2000,aMax=agl>12000?Math.ceil(agl/4000+0.25)*4000:12000;
  cldc.clearRect(0,0,w,h);
  const Y=a=>padT+(1-Math.max(0,Math.min(aMax,a))/aMax)*(h-padT-padB);
  cldc.font='9px ui-monospace,Menlo,monospace';cldc.textBaseline='alphabetic';
  cldc.strokeStyle='rgba(255,255,255,.08)';cldc.fillStyle='rgba(255,255,255,.5)';cldc.lineWidth=1;
  for(let a=0;a<=aMax;a+=step){ const yy=Y(a); cldc.beginPath();cldc.moveTo(padL,yy);cldc.lineTo(w-padR,yy);cldc.stroke(); if(a<aMax) cldc.fillText(fmt(a),6,yy+3); }
  cldc.fillStyle='rgba(255,255,255,.55)';cldc.fillText('ft AGL',6,padT+3);
  cldc.fillStyle='rgba(102,210,131,.25)';
  cldc.fillRect(padL,Y(0),w-padL-padR,h-padB-Y(0)+2);
  cldc.fillStyle='rgba(255,255,255,.45)';cldc.fillText('ground'+(elev?' · '+fmt(elev)+' ft MSL':''),padL+8,h-padB+12);
  if(agl==null) return;
  const yy=Y(agl);
  cldc.fillStyle='rgba(255,255,255,.16)';
  for(let x=padL+16;x<w-padR-30;x+=64){
    cldc.beginPath();
    cldc.arc(x,yy,13,Math.PI*.5,Math.PI*1.5);
    cldc.arc(x+14,yy-9,11,Math.PI,Math.PI*1.9);
    cldc.arc(x+30,yy-7,9,Math.PI*1.1,Math.PI*1.95);
    cldc.arc(x+40,yy,12,Math.PI*1.5,Math.PI*.5);
    cldc.closePath();cldc.fill();
  }
  cldc.strokeStyle='#7cc8ff';cldc.setLineDash([5,4]);cldc.lineWidth=1.4;
  cldc.beginPath();cldc.moveTo(padL,yy);cldc.lineTo(w-padR,yy);cldc.stroke();cldc.setLineDash([]);
  cldc.font='700 11px ui-monospace,Menlo,monospace';cldc.fillStyle='#ffd24d';
  const lbl='base ≈ '+fmt(agl)+' ft AGL';
  cldc.fillText(lbl,w-padR-cldc.measureText(lbl).width-4,Math.max(padT+10,yy-8));
}
function setupCB(){
  cbCv=$('cbChart'); if(!cbCv) return false;
  cldc=cbCv.getContext('2d'); cldDim=fit(cbCv,cldc);
  ['cbT','cbTd','cbElev'].forEach(id=>$(id).addEventListener('input',calcCB));
  $('cbElev').addEventListener('blur',()=>{ const v=$('cbElev').value.trim(); if(v!=='') $('cbElev').value=fmt(commaInt(v)); });
  $('cbUnit').addEventListener('click',()=>{ const t=$('cbT'),td=$('cbTd'); const tv=parseFloat(t.value),tdv=parseFloat(td.value);
    if(cbTempU==='C'){ cbTempU='F'; if(!isNaN(tv)) t.value=c2f(tv); if(!isNaN(tdv)) td.value=c2f(tdv); $('cbUnit').textContent='°F'; $('cbUnit2').textContent='°F'; }
    else { cbTempU='C'; if(!isNaN(tv)) t.value=f2c(tv); if(!isNaN(tdv)) td.value=f2c(tdv); $('cbUnit').textContent='°C'; $('cbUnit2').textContent='°C'; }
    calcCB(); });
  $('cbUnit2').addEventListener('click',()=>$('cbUnit').click());
  calcCB();
  return true;
}

// ---- ISA temperature & deviation ----
let isadTempU='C';
function calcISADev(){
  const pa=commaInt($('isadPa').value);
  if(pa>65617){ ['isadTemp','isadTempF','isadDev'].forEach(id=>{ $(id).textContent='—'; });
    $('isadNote').textContent='This calculator covers the standard atmosphere up to 65,617 ft (20 km).'; return; }
  const t=isaTempC(pa);
  $('isadTemp').textContent=t.toFixed(1);
  $('isadTempF').textContent=(t*9/5+32).toFixed(1);
  let oat=parseFloat($('isadOat').value);
  if(isadTempU==='F'&&!isNaN(oat)) oat=(oat-32)*5/9;
  const hint=tempHint(oat,isadTempU); if(hint){ $('isadDev').textContent='—'; $('isadNote').textContent=hint; return; }
  if(isNaN(oat)){ $('isadDev').textContent='—';
    $('isadNote').innerHTML=(pa>36089
      ? 'ISA temperature at '+fmt(pa)+' ft is <strong>'+t.toFixed(1)+' °C</strong> — from the tropopause (36,089 ft) to about 65,600 ft the standard atmosphere holds a constant −56.5 °C.'
      : 'ISA temperature at '+fmt(pa)+' ft = 15 − 1.98 × '+(+(pa/1000).toFixed(3))+' = <strong>'+t.toFixed(1)+' °C</strong>.')
      +' Add your outside air temperature to get the deviation.'; return; }
  const dev=oat-t, d=Math.round(dev)||0, isaTxt='ISA'+(d>=0?'+':'−')+Math.abs(d), da=pa+120*dev;
  $('isadDev').textContent=isaTxt;
  $('isadNote').innerHTML='ISA temperature at '+fmt(pa)+' ft is <strong>'+t.toFixed(1)+' °C</strong>; your OAT is '+(d===0?'<strong>within half a degree of standard</strong>':'<strong>'+Math.abs(d)+' °C '+(d>0?'warmer':'colder')+'</strong>')+' — that’s <strong>'+isaTxt+'</strong>. Density altitude becomes ≈ <strong>'+fmt(da)+' ft</strong>'+(d>0?' (worse performance than standard)':d<0?' (better performance than standard)':'')+'.';
}
function setupISADev(){
  if(!$('isadTemp')) return false;
  ['isadPa','isadOat'].forEach(id=>$(id).addEventListener('input',calcISADev));
  $('isadPa').addEventListener('blur',()=>{ const v=$('isadPa').value.trim(); if(v!=='') $('isadPa').value=fmt(commaInt(v)); });
  $('isadUnit').addEventListener('click',()=>{ const i=$('isadOat'); const v=parseFloat(i.value);
    if(isadTempU==='C'){ isadTempU='F'; if(!isNaN(v)) i.value=c2f(v); $('isadUnit').textContent='°F'; }
    else { isadTempU='C'; if(!isNaN(v)) i.value=f2c(v); $('isadUnit').textContent='°C'; }
    calcISADev(); });
  calcISADev();
  return true;
}

// ---- Freezing level estimate ----
let fzTempU='C';
function calcFZ(){
  const raw=parseFloat($('fzT').value);
  const elev=commaInt($('fzElev').value);
  if(isNaN(raw)){ $('fzMsl').textContent='—'; $('fzAgl').textContent='—';
    $('fzNote').innerHTML='Enter the surface temperature to estimate the freezing level.'; return; }
  const tC=fzTempU==='F'?(raw-32)*5/9:raw, hint=tempHint(tC,fzTempU);
  if(hint){ $('fzMsl').textContent=$('fzAgl').textContent='—'; $('fzNote').textContent=hint; return; }
  if(tC<=0){ $('fzMsl').textContent=fmt(elev); $('fzAgl').textContent='0';
    $('fzNote').innerHTML='It’s already at or below freezing at the surface, so structural icing is possible from the ground up <strong>in any visible moisture</strong>. A warmer layer can still sit aloft (an inversion, or a freezing-rain setup), so check winds &amp; temps aloft (FB) and freezing-level graphics.'; return; }
  const agl=tC/2*1000;
  const msl=elev+agl;
  $('fzMsl').textContent=fmt(msl); $('fzAgl').textContent=fmt(agl);
  $('fzNote').innerHTML='Freezing level ≈ <strong>'+fmt(agl)+' ft above the field</strong> ('+fmt(msl)+' ft MSL) using the standard ~2 °C per 1,000 ft lapse rate. Real lapse rates vary — dry, well-mixed air can put the 0 °C level well below this estimate, and inversions, warm layers, and frontal zones can move it thousands of feet. Verify with winds &amp; temps aloft (FB) and freezing-level graphics before flight in visible moisture.';
}
function setupFZ(){
  if(!$('fzMsl')) return false;
  ['fzT','fzElev'].forEach(id=>$(id).addEventListener('input',calcFZ));
  $('fzElev').addEventListener('blur',()=>{ const v=$('fzElev').value.trim(); if(v!=='') $('fzElev').value=fmt(commaInt(v)); });
  $('fzUnit').addEventListener('click',()=>{ const i=$('fzT'); const v=parseFloat(i.value);
    if(fzTempU==='C'){ fzTempU='F'; if(!isNaN(v)) i.value=c2f(v); $('fzUnit').textContent='°F'; }
    else { fzTempU='C'; if(!isNaN(v)) i.value=f2c(v); $('fzUnit').textContent='°C'; }
    calcFZ(); });
  calcFZ();
  return true;
}

// ---- True airspeed from IAS/CAS + altitude + temperature ----
let tasTempU='C';
function calcTAS(){
  const cas=parseFloat($('tasCas').value)||0;
  const pa=commaInt($('tasPa').value);
  let oat=parseFloat($('tasOat').value);
  if(tasTempU==='F'&&!isNaN(oat)) oat=(oat-32)*5/9;
  const hint=tempHint(oat,tasTempU); if(hint){ $('tasOut').textContent=$('tasDa').textContent=$('tasMach').textContent='—'; $('tasNote').textContent=hint; return; }
  const isaT=isaTempC(pa);
  const dev=(isNaN(oat)?isaT:oat)-isaT;
  const da=pa+120*dev;
  const Tk=(isNaN(oat)?isaT:oat)+273.15;
  const sigma=isa(pa/FT_PER_M).P*M/(R*Tk)/RHO0;
  const tas=cas/Math.sqrt(sigma);
  const mach=tas*0.514444/Math.sqrt(1.4*287.05*Tk);
  $('tasOut').textContent=Math.round(tas);
  $('tasDa').textContent=fmt(da);
  $('tasMach').textContent=mach.toFixed(2);
  $('tasNote').innerHTML='At <strong>'+fmt(da)+' ft density altitude</strong> the air is '+Math.abs(Math.round((1-sigma)*100))+'% '+(sigma>1?'more':'less')+' dense than sea level, so '+Math.round(cas)+' kt calibrated reads ≈ <strong>'+Math.round(tas)+' kt true</strong> (TAS = CAS ÷ √σ). Rule of thumb — add ~2% per 1,000 ft: ≈ '+Math.round(cas*(1+0.02*Math.max(0,da)/1000))+' kt. Groundspeed = TAS ± wind.'
    +((cas>200 || pa>18000)?' <strong>Above about 200 kt or FL180</strong> compressibility matters, and this simple formula reads high.':'');
}
function setupTAS(){
  if(!$('tasOut')) return false;
  ['tasCas','tasPa','tasOat'].forEach(id=>$(id).addEventListener('input',calcTAS));
  $('tasPa').addEventListener('blur',()=>{ const v=$('tasPa').value.trim(); if(v!=='') $('tasPa').value=fmt(commaInt(v)); });
  $('tasUnit').addEventListener('click',()=>{ const i=$('tasOat'); const v=parseFloat(i.value);
    if(tasTempU==='C'){ tasTempU='F'; if(!isNaN(v)) i.value=c2f(v); $('tasUnit').textContent='°F'; }
    else { tasTempU='C'; if(!isNaN(v)) i.value=f2c(v); $('tasUnit').textContent='°C'; }
    calcTAS(); });
  calcTAS();
  return true;
}

// ---- Pivotal altitude (eights on pylons) ----
function calcPV(){
  const gs=parseFloat($('pvGs').value)||0;
  const elev=commaInt($('pvElev').value);
  const agl=gs*gs/11.3;
  $('pvOut').textContent=fmt(agl);
  $('pvMsl').textContent=fmt(agl+elev);
  $('pvMph').textContent=Math.round(gs*1.15078);
  $('pvNote').innerHTML='Pivotal altitude = GS² ÷ 11.3 = <strong>'+fmt(agl)+' ft AGL</strong>'+(elev?' — fly ≈ <strong>'+fmt(agl+elev)+' ft MSL</strong> over your '+fmt(elev)+' ft terrain':'')+'. Groundspeed changes constantly around the pylon with the wind, so pivotal altitude changes too: <strong>climb as groundspeed builds heading downwind, descend as it falls heading upwind</strong>. (In mph: GS² ÷ 15.)'
    +(gs>0 && agl<500?' <strong>Below 500 ft AGL</strong> — lower than typical minimum safe altitudes (14 CFR 91.119) allow near people, vehicles or structures.':'');
}
function setupPV(){
  if(!$('pvOut')) return false;
  ['pvGs','pvElev'].forEach(id=>$(id).addEventListener('input',calcPV));
  $('pvElev').addEventListener('blur',()=>{ const v=$('pvElev').value.trim(); if(v!=='') $('pvElev').value=fmt(commaInt(v)); });
  calcPV();
  return true;
}

// Tenths of a degree are fine. No inputMode here: the iPhone's decimal keypad has no minus key.
document.querySelectorAll('#oat,#kOat,#pacOat,#cbT,#cbTd,#isadOat,#fzT,#tasOat').forEach(e=>{ e.step='any'; });
// Coming Back to a page, browsers put old numbers back in the fields without recalculating. Start fresh instead.
document.querySelectorAll('input,select').forEach(e=>{ if(!e.form) e.autocomplete='off'; });
const hasExplorer=setupExplorer();
const hasDA=setupDA();
const hasCabin=setupCabin();
const hasHP=setupHP();
const hasPC=setupPC();
const hasKoch=setupKoch();
const hasCross=setupCross();
const hasPAC=setupPAC();
const hasO2=setupO2();
const hasCB=setupCB();
const hasISADev=setupISADev();
const hasFZ=setupFZ();
const hasTAS=setupTAS();
const hasPV=setupPV();

window.addEventListener('resize',()=>{
  if(hasExplorer){skyDim=fit(sky,skc);stars=null;airDim=fit(air,ac);curveDim=fit(curve,cc);parts=[];update(alt);}
  if(hasPC){pcDim=fit(pcChart,pcc);calcPC();}
  if(hasHP){hpDim=fit(hpChart,hpc);calcHP();}
  if(hasCabin){cabinDim=fit(cabinChart,cbc);calcCabin();}
  if(hasDA){daDim=fit(daChart,dac);calcDA();}
  if(hasKoch){kDim=fit(kChart,kc);calcKoch();}
  if(hasCross){xDim=fit(xChart,xc);calcCross();}
  if(hasO2){o2Dim=fit(o2Cv,o2c);calcO2();}
  if(hasCB){cldDim=fit(cbCv,cldc);calcCB();}
});

(function(){ const b=$('disclaimerBar'); if(!b)return; b.hidden=false;
  $('disclaimerOk').addEventListener('click',()=>{ b.hidden=true; }); })();
