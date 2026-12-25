"use strict";

const G=9.80665, M=0.0289644, R=8.31432, L=0.0065;
const T0=288.15, P0=101325, RHO0=1.225;
const FT_PER_M=3.28084, PA_PER_INHG=3386.389, MMHG_PER_PA=0.00750062;
const KB=1.380649e-23, N0=P0/(KB*T0); // Boltzmann constant, air molecules per cubic meter at sea level
const FIO2=0.2095, PH2O=47, RQ=0.8;
const MAX_ALT=65000;
const CABIN_MAX=60000;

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
  {a:0,t:'Sea level'}, {a:5280,t:'Denver'}, {a:12500,t:'FAA oxygen rule starts'}, {a:18000,t:'Half the air is below you'},
  {a:29032,t:'Mount Everest'}, {a:38000,t:'Airliner cruise'}, {a:63000,t:'Armstrong limit'},
];

let alt=8000;
let tempUnit='C';
const fmt=n=>Math.round(n).toLocaleString('en-US');
const minus=t=>String(t).replace('-','−'); // a real minus sign, for display only: a number box can't read it back
// Tenths, so switching units never changes the answer (13 °C is 55.4 °F, not 55).
const c2f=c=>+(c*9/5+32).toFixed(1), f2c=f=>+((f-32)*5/9).toFixed(1);
const commaInt=s=>{const n=parseFloat(String(s).replace(/,/g,''));return isNaN(n)?0:n;};

const $=id=>document.getElementById(id);
let slider,sky,air,curve,pcChart,kChart,xChart;
let skc,ac,cc,pcc,kc,xc;

// Dragging on a picture. A finger has to start on its handle (cv.handle, set when it is drawn), so a swipe anywhere else
// scrolls the page. A mouse can start anywhere, and a tap or click jumps there.
function draggable(cv,set){
  let on=false, used=false; const near=e=>{ const r=cv.getBoundingClientRect(); return Math.hypot(e.clientX-r.left-cv.handle[0],e.clientY-r.top-cv.handle[1])<48; };
  cv.addEventListener('touchstart',e=>{ if(near(e.touches[0])) e.preventDefault(); },{passive:false});
  cv.addEventListener('pointerdown',e=>{ used=e.pointerType!=='touch'||near(e); if(!used) return; on=true; cv.setPointerCapture(e.pointerId); set(e); });
  cv.addEventListener('pointermove',e=>{ if(on) set(e); });
  ['pointerup','pointercancel'].forEach(k=>cv.addEventListener(k,()=>{ on=false; }));
  cv.addEventListener('click',e=>{ if(!used) set(e); }); // a tap away from the handle
}
function fit(cv,ctx){const r=cv.getBoundingClientRect();const d=window.devicePixelRatio||1;
  cv.width=r.width*d;cv.height=r.height*d;ctx.setTransform(d,0,0,d,0,0);return {w:r.width,h:r.height};}
let pcDim,skyDim,airDim,curveDim,kDim,xDim;
const SANS="-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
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
  if(s>=95)return 'Normal';
  if(s>=90)return 'Mild: night vision and reactions slip';
  if(s>=85)return 'Early hypoxia, usually subtle';
  if(s>=80)return 'Impaired: euphoria, poor decisions';
  if(s>=70)return 'Serious: tunnel vision, fumbling hands';
  if(s>=60)return 'Severe: confusion, near collapse';
  return 'Critical: about to lose consciousness';
}

function update(a){
  alt=Math.max(0,Math.min(MAX_ALT,a));
  const h=alt/FT_PER_M;
  const {T,P,rho}=isa(h);
  const pHpa=P/100, pInHg=P/PA_PER_INHG, pMm=P*MMHG_PER_PA, tC=T-273.15;
  const {pao2,sat,satTxt,pao2Txt}=bodyO2(alt,pMm), satR=Math.round(sat), po2=FIO2*pMm, mol=P/(KB*T), e10=Math.floor(Math.log10(mol));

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

  $('tC').textContent=minus(Math.round(tC));
  $('tF').textContent=minus(Math.round(tC*9/5+32));
  $('tBar').style.width=Math.max(2,Math.min(100,(tC+60)/75*100))+'%';

  $('po2').textContent=Math.round(po2);
  $('po2Bar').style.width=(P/P0*100)+'%';
  $('pao2').innerHTML=pao2Txt;
  $('pao2Bar').style.width=Math.min(100,pao2)+'%';

  $('molDensity').innerHTML=(mol/10**e10).toFixed(2)+' × 10<sup>'+e10+'</sup>';
  $('molPct').textContent=Math.round(mol/N0*100)+'%';

  const se=$('spo2'); se.innerHTML=satTxt+'<small>%</small>';
  se.style.color=satColor(satR);
  $('feel').textContent=feelText(satR);
  $('feel').style.color=satColor(satR);

  renderFlags(sat);
  drawSky();
  drawCurve(pao2,sat);
  if(STILL.matches) drawAir();
}

// Air molecules: fewer dots in thinner air. They drift, unless the visitor asked for less motion.
const STILL=matchMedia('(prefers-reduced-motion: reduce)'); const parts=[];
function drawAir(){
  const {w,h}=airDim, n=Math.max(4,Math.round(170*isa(alt/FT_PER_M).rho/RHO0)), still=STILL.matches;
  while(parts.length<n) parts.push({x:Math.random()*w,y:Math.random()*h,vx:Math.random()-.5,vy:Math.random()-.5});
  ac.clearRect(0,0,w,h); ac.fillStyle='rgba(143,208,255,.85)';
  for(const p of parts.slice(0,n)){
    if(!still){ p.x+=p.vx; p.y+=p.vy; }
    if(p.x<2||p.x>w-2) p.vx*=-1; if(p.y<2||p.y>h-2) p.vy*=-1;
    p.x=Math.max(2,Math.min(w-2,p.x)); p.y=Math.max(2,Math.min(h-2,p.y));
    ac.beginPath(); ac.arc(p.x,p.y,2.1,0,7); ac.fill();
  }
  if(!still) requestAnimationFrame(drawAir);
}

// Blood oxygen against oxygen pressure in the lungs, with a dot for this altitude.
function drawCurve(pao2,sat){
  const {w,h}=curveDim, L=36, B=24, top=8, X=v=>L+v/120*(w-L-8), Y=s=>h-B-s/100*(h-B-top);
  cc.clearRect(0,0,w,h); cc.font='11px '+SANS; cc.textBaseline='middle'; cc.lineWidth=1;
  for(let s=0;s<=100;s+=25){ cc.strokeStyle='rgba(255,255,255,.08)'; cc.beginPath(); cc.moveTo(L,Y(s)); cc.lineTo(w-8,Y(s)); cc.stroke(); cc.fillStyle='#a3aec2'; cc.textAlign='right'; cc.fillText(s+'%',L-6,Y(s)); }
  cc.textAlign='center'; for(const v of [0,30,60]) cc.fillText(v,X(v),h-9);
  cc.textAlign='right'; cc.fillText('mmHg in your lungs',w-8,h-9);
  cc.strokeStyle='#8fd0ff'; cc.lineWidth=2.5; cc.beginPath(); for(let v=0;v<=120;v++) cc.lineTo(X(v),Y(spo2(v))); cc.stroke();
  const x=X(Math.min(pao2,120)), y=Y(sat);
  cc.strokeStyle='rgba(255,255,255,.3)'; cc.lineWidth=1; cc.setLineDash([3,3]); cc.beginPath(); cc.moveTo(x,h-B); cc.lineTo(x,y); cc.lineTo(L,y); cc.stroke(); cc.setLineDash([]);
  cc.fillStyle=satColor(Math.round(sat)); cc.beginPath(); cc.arc(x,y,6,0,7); cc.fill();
}

function useMyElevation(){
  const b=$('geoExplore'), say=t=>{ b.textContent=t; if(t!=='Locating…') setTimeout(()=>{ b.textContent='My elevation'; },2600); };
  if(!navigator.geolocation){ say('Location isn’t available'); return; }
  say('Locating…');
  navigator.geolocation.getCurrentPosition(async pos=>{
    let m=null;
    try{ const r=await fetchT('https://api.open-meteo.com/v1/elevation?latitude='+pos.coords.latitude.toFixed(4)+'&longitude='+pos.coords.longitude.toFixed(4),6000); m=r.ok?JSON.parse(r.text).elevation[0]:null; }catch(e){}
    if(m==null){ say('Couldn’t get it, try again'); return; }
    b.textContent='My elevation'; update(Math.round(m*FT_PER_M));
  },()=>say('Location is off'),{timeout:8000,maximumAge:600000});
}

function renderFlags(sat){
  const f=$('flags'); f.innerHTML='';
  const t=tuc(alt);
  const add=(cls,html)=>{const d=document.createElement('div');d.className='flag '+cls;d.innerHTML=html;f.appendChild(d);};
  if(alt<5000) add('ok','No extra oxygen needed');
  else if(alt<10000) add('warn','The FAA recommends oxygen above 5,000 ft at night');
  else if(alt<=12500) add('warn','The FAA recommends oxygen above 10,000 ft by day');
  else if(alt<=14000) add('bad','Pilots need oxygen after 30 minutes above 12,500 ft (FAR 91.211)');
  else if(alt<=15000) add('bad','Pilots need oxygen the whole time above 14,000 ft (FAR 91.211)');
  else add('crit','Everyone aboard must be provided oxygen above 15,000 ft (FAR 91.211)');
  if(t) add(alt>=25000?'crit':(alt>=18000?'bad':'warn'),'Time of useful consciousness: <span class="tuc">'+t+'</span>');
  if(alt>=26000) add('crit','Death zone: the body can’t acclimatize');
  if(alt>=63000) add('crit','Above the Armstrong limit, exposed body fluids boil');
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

  for(const s of stars){
    skc.globalAlpha=Math.max(0,1-s.y/(h*0.62))*s.a; skc.fillStyle='#fff';
    skc.beginPath(); skc.arc(s.x,s.y,s.r,0,7); skc.fill(); }
  skc.globalAlpha=1;

  skc.textBaseline='middle'; skc.font='500 11px '+SANS;
  for(const m of LM){ const y=altToY(m.a); if(y<pad||y>h-pad)continue;
    skc.strokeStyle='rgba(255,255,255,.18)'; skc.lineWidth=1; skc.setLineDash([3,3]);
    skc.beginPath(); skc.moveTo(0,y); skc.lineTo(w,y); skc.stroke(); skc.setLineDash([]);
    skc.fillStyle='rgba(255,255,255,.85)'; skc.fillText(m.t,8,y-8); }

  const y=altToY(alt); sky.handle=[w/2,y];
  skc.save();
  skc.shadowColor='rgba(120,200,255,.9)'; skc.shadowBlur=14;
  skc.fillStyle='#fff'; skc.strokeStyle='#4ea1ff'; skc.lineWidth=2;
  skc.beginPath();
  skc.moveTo(w/2,y-9); skc.lineTo(w/2+8,y+7); skc.lineTo(w/2,y+3); skc.lineTo(w/2-8,y+7); skc.closePath();
  skc.fill(); skc.stroke();
  skc.restore();

  skc.fillStyle='#fff'; skc.font='700 14px '+SANS; skc.textAlign='center'; skc.textBaseline='bottom';
  skc.fillText(fmt(alt)+' ft', w/2, y-12); skc.textAlign='left';
}

const AIRPORTS={
 BIKF:170,BIRK:45,CYEG:2373,CYHZ:477,CYOW:374,CYQB:244,CYUL:118,CYVR:14,CYWG:783,CYYC:3606,CYYZ:569,DNMM:135,EBBR:175,
 EDDF:364,EDDM:1487,EFHK:180,EGCC:257,EGGD:622,EGKK:203,EGLC:20,EGLL:83,EGPH:112,EHAM:-11,EIDW:243,EINN:47,EKCH:17,
 ELLX:1234,ENBR:170,ENGM:681,EPWA:362,ESSA:138,FACT:151,FAOR:5558,GCLP:77,GCTS:209,HAAB:7625,HECA:467,HEGN:109,
 HKJK:5330,KABQ:5355,KAPA:5885,KASE:7838,KATL:1026,KAUS:542,KAVX:1602,KBIH:4124,KBJC:5673,KBNA:599,KBOI:2872,KBOS:19,
 KBUR:778,KBWI:143,KBZN:4478,KCLE:800,KCLT:748,KCMH:815,KCOS:6187,KCVG:896,KDAL:487,KDCA:14,KDEN:5434,KDFW:606,KDJT:20,
 KDTW:645,KEGE:6547,KEWR:18,KFLG:7015,KFLL:65,KGAI:539,KGCN:6609,KGEG:2385,KGJT:4861,KHMT:1515,KIAD:312,KIAH:96,
 KIND:796,KJAC:6451,KJAX:30,KJFK:13,KLAS:2183,KLAX:128,KLGA:21,KLGB:60,KLXV:9934,KMCI:1027,KMCO:96,KMDW:620,KMEM:341,
 KMIA:9,KMKE:728,KMMH:7135,KMSP:842,KMSY:3,KMYF:427,KOAK:9,KOKB:28,KOKC:1296,KOMA:985,KONT:944,KORD:680,KPAO:7,
 KPDX:31,KPGA:4317,KPHL:36,KPHX:1135,KPIT:1203,KPRC:5045,KPSP:477,KRDU:435,KRNM:1395,KRNO:4415,KSAF:6349,KSAN:17,
 KSAT:809,KSAV:50,KSBA:14,KSDL:1510,KSEA:432,KSEE:388,KSEZ:4831,KSFO:13,KSGU:2884,KSJC:62,KSLC:4231,KSMF:27,KSMO:170,
 KSNA:56,KSTL:617,KSUN:5320,KTEX:9070,KTPA:27,KTRK:5904,KTUL:678,KTUS:2643,KTVL:6268,KVNY:802,L06:-210,LCLK:8,LEBL:14,
 LEMD:1998,LEMG:52,LEPA:27,LFLJ:6583,LFLL:821,LFML:70,LFMN:12,LFPG:392,LFPO:291,LGAV:308,LHBP:495,LIMC:768,LIML:353,
 LIPZ:7,LIRF:15,LKPR:1234,LLBG:135,LMML:300,LOWI:1907,LOWW:600,LPMA:191,LPPT:355,LSGG:1411,LSZH:1416,LSZS:5600,
 LTAI:177,LTFM:325,LXGB:15,MDPC:47,MKJP:10,MMGL:5016,MMMX:7297,MMMY:1278,MMUN:22,MWCR:8,NFFN:59,NTAA:5,NZAA:23,
 NZCH:123,NZQN:1171,NZWN:41,OBBI:6,OEJN:48,OERK:2049,OIIE:3305,OKKK:206,OMAA:83,OMDB:62,OTHH:13,PAFA:439,PAJN:25,
 PANC:151,PHKO:51,PHNL:14,PHOG:55,PHTO:38,RCTP:108,RJAA:135,RJBB:17,RJCC:70,RJOO:39,RJTT:21,RKPC:118,RKSI:23,RPLC:484,
 RPLL:75,SABE:18,SAEZ:67,SBBR:3498,SBGL:28,SBGR:2461,SBSP:2634,SCEL:1555,SCFA:455,SEQM:7910,SKBO:8358,SKCL:3162,
 SLLP:13325,SLVR:1224,SPJC:113,SPZO:10860,SUMU:105,TBPB:169,TFFJ:49,TJSJ:10,TNCM:14,TNCS:123,UUEE:622,VABB:40,VECC:20,
 VHHH:28,VIDP:778,VNKT:4395,VNLK:9337,VOBL:3003,VOHS:2030,VOMM:54,VQPR:7364,VTBD:9,VTBS:8,VTSP:84,VVNB:39,VVTS:33,
 WADD:14,WIII:34,WMKK:69,WSSS:22,YBBN:13,YBCG:21,YMML:434,YPAD:20,YPPH:67,YSSY:21,ZBAA:116,ZGGG:50,ZGSZ:13,ZPPP:6903,
 ZSPD:13,ZSSS:10,ZUDC:14472,ZUUU:1626,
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
function wxBoxURL(a0,o0,a1,o1){ const b=[a0,Math.max(-180,o0),a1,Math.min(180,o1)].map(v=>v.toFixed(2)).join(',');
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
const ageOf=t=>'<span aria-live="off" data-obs="'+t+'">'+ageText(obsAgeS(t))+'</span>';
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
      elevFt:m.elev!=null?Math.round(m.elev*FT_PER_M):null, tempC:m.temp!=null?m.temp:null, altInHg:m.altim*0.0295300 };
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

// Where the weather came from, in one sentence. own: the values the field's own report supplied; old: the age of a report too old to use.
function wxFrom(w,own,old){
  const near=w.met && '<strong>'+esc(w.met.id)+'</strong>, '+Math.max(1,Math.round(w.met.nm))+' nm away, '+ageOf(w.met.obsTime)+' ago';
  const t=w.from.temp, a=w.from.altimeter, model='an <a href="https://open-meteo.com/">Open-Meteo</a> weather-model estimate', why=w.feedDown?'The weather service isn’t answering':'No current report within '+NEAR_NM+' nm';
  const lead=old?'Its own last report is '+old+' old, so this uses ':'';
  let s;
  if((!t||t==='model') && (!a||a==='model')) s=lead?lead+model+'.':own?'Its own '+own+'; the rest is '+model+'.':why+', so this is '+model+'.';
  else if(t==='model') s='Altimeter from '+near+'. The temperature is '+model+'.';
  else s=(lead||(own?'Its own '+own+'; the rest from ':'Weather from '))+near+'.';
  if(w.tempAdjusted) s+=' Temperature adjusted for the height difference.';
  if(t==='model' || a==='model') s+=' Usually within about 500 ft, less certain at very high fields.';
  return s;
}

// The weather service only takes ICAO codes; a bare 3-character US identifier (DEN, L35) is the K-prefixed one.
// The server also tries it as an FAA id, so K1V8 finds 1V8 and KANC finds PANC.
function icaoFor(id){ return /^[A-Z0-9]{3}$/.test(id) && AIRPORTS[id]==null ? 'K'+id : id; }
const esc=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const airportCode=el=>el.value.toUpperCase().replace(/[^A-Z0-9]/g,'');
function noDataText(typed,unknown){
  return unknown ? 'We have no airport data for '+typed+'. Try its ICAO code (KDEN) or FAA ID (1V8), or enter the numbers below.'
    : 'Couldn’t reach live data for '+typed+'. '+(HOSTED?'The weather service isn’t answering. Try again in a minute, or enter the numbers below.':'Live data needs the hosted site. Enter the values manually.');
}

async function wxFetchStation(raw){
  let id=raw, elevFt=AIRPORTS[raw]!=null?AIRPORTS[raw]:null, tempC=null, altInHg=null, name=null, lat=null, lon=null, stnElevFt=null, obsTime=null, oldObs=null;

  const askApt=()=>wxJSON(wxURL('airport',raw));
  let [mets,apts]=await Promise.all([wxJSON(wxURL('metar',raw)), elevFt==null?askApt():null]);
  const m=mets && mets[0];
  if(m){
    id=m.icaoId||raw;
    if(m.name) name=m.name.trim().replace(/, US$/,'');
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
  if(elevFt==null && stnElevFt!=null){ elevFt=stnElevFt; elevNote=' Elevation is the weather station’s.'; }

  // caution: the numbers aren't this field's own current report, so the status line isn't shown as a plain OK
  let note='', caution=!!oldObs, seen=obsTime, feedDown=false;
  const own=tempC!=null?'temperature':altInHg!=null?'altimeter':'', old=oldObs?ageOf(oldObs):'';
  if(tempC!=null && altInHg!=null) note='Report from '+ageOf(obsTime)+' ago.';
  else if(old) note='Its own last report is '+old+' old, so it isn’t used.';
  if((tempC==null || altInHg==null) && lat!=null && lon!=null){
    // if this field's own call failed, let the area search pick its report up
    const w=await nearbyWx(lat,lon,elevFt,tempC,altInHg,mets?(m?id:raw):null);
    tempC=w.tempC; altInHg=w.altInHg; if(w.from.temp || w.from.altimeter) note=wxFrom(w,own,old); caution=caution||w.from.altimeter==='model'; seen=obsTime||w.obsTime; feedDown=w.feedDown;
  }
  note+=elevNote;

  return {id,elevFt,tempC,altInHg,name,note,caution,feedDown,obsTime:seen,unknown:!!(mets && apts && !m && !a && elevFt==null)};
}

// ---- Live lookup, shared by the density altitude and pressure altitude calculators ----
// inputs: the elevation, temperature and altimeter fields, in that order.
// needs: the values without which the result can't be shown. The temperature is optional for pressure altitude.
// set: fills the fields, blanking what a lookup didn't find so nothing is left over from the previous place.
const DA_TOOL={ code:'icao', status:'icaoStatus', go:'icaoBtn', geo:'geoBtn', chips:'.apchip', elev:'elev', inputs:['elev','oat','altim'],
  out:'daOut', needs:['elevation','temperature','altimeter'], calc:()=>calcDA(),
  set:(put,ft,c,a)=>{ put('elev',ft==null?'':fmt(ft)); put('oat',c==null?'':tempUnit==='F'?c2f(c):c); put('altim',a==null?'':showAltim(a)); } };
const PA_TOOL={ code:'pacIcao', status:'pacIcaoStatus', go:'pacBtn', geo:'pacGeo', chips:'.pacchip', elev:'pacElev', inputs:['pacElev','pacOat','pacSet'],
  out:'pacPA', needs:['elevation','altimeter'], calc:()=>calcPAC(),
  set:(put,ft,c,a)=>{ put('pacElev',ft==null?'':fmt(ft)); put('pacOat',c==null?'':pacTempU==='F'?c2f(c):c); put('pacSet',a==null?'':showAltim(a)); } };
let wxTool=null;
// The newest lookup wins: a slow answer for one airport must not overwrite the next one's.
// wxBusy also stops one tap from looking up twice (the field's blur and the button's click both fire).
let wxTok=0, wxBusy='', geoTok=0;
// Whose numbers are on screen: a code or "your location", or '' for the example and the visitor's own numbers.
let wxAt='';
// The place on screen, so an open page can refresh itself: {ask, place, t: last try, obs: observation time}.
let wxLive=null; const WX_REFRESH_MS=10*60*1000;
// Fields the visitor typed in while a lookup (wxTyped) or a location request (geoTyped) was running, null when none is.
// The answer fills in the others.
let wxTyped=null, geoTyped=null, wxHint='';

// Fade the result while its numbers aren't this place's yet: during a lookup, and after one that came back incomplete.
function wxPending(on){ document.querySelectorAll('.rd-result').forEach(e=>e.classList.toggle('pending',on)); }
function hideExample(){ const e=$('wxEg'); if(e) e.hidden=true; }
// The visitor changed a number: the result is theirs now, so stop refreshing it.
function wxEdited(e){
  if(e.target.id===wxTool.inputs[2]) altimWas=[];
  if(geoTyped) geoTyped.add(e.target.id);
  if(wxTyped){
    wxTyped.add(e.target.id); if(wxTool.inputs.some(id=>!wxTyped.has(id))) return;
    wxTok++; wxBusy=''; wxTyped=null; // every number is theirs now, so nothing is left to look up
  }
  wxLive=null; wxAt=''; if(!geoTyped) wxStatus('',wxHint); hideExample(); wxPending(false); wxTool.calc();
}
function wxStatus(kind,html){ const st=$(wxTool.status); st.className='icao-status '+kind; if(st.innerHTML!==html) st.innerHTML=html; }
function wxStart(busy,html,typed){ geoTok++; geoTyped=null; wxBusy=busy; wxLive=null; wxTyped=typed||new Set(); wxPending(true); wxStatus('loading','<span class="spin"></span>'+html); return ++wxTok; }

// Fill the fields from a lookup and say what was used. `ask` repeats the same lookup later.
function wxShow(w,at,place,ask,nothing){
  const T=wxTool, v={ elevation:w.elevFt, temperature:w.tempC==null?null:Math.round(w.tempC), altimeter:w.altInHg==null?null:Math.round(w.altInHg*100)/100 }, names=Object.keys(v);
  const box=k=>$(T.inputs[names.indexOf(k)]), typed=names.filter(k=>wxTyped&&wxTyped.has(box(k).id)&&(box(k).value!==''||box(k).validity.badInput)), mine=typed.map(k=>box(k).id); wxTyped=null;
  const found=names.some(k=>v[k]!=null), missing=names.filter(k=>v[k]==null && !typed.includes(k)), lack=missing.some(k=>T.needs.includes(k));
  if(!found){
    if(typed.length || (!wxAt && $('wxEg').hidden)){ wxAt=''; hideExample(); wxPending(false); T.calc(); }
    wxStatus('err',nothing+(wxAt?' The result is still for '+esc(wxAt)+'.':'')); return; }
  wxAt=at;
  T.set((id,x)=>{ const e=$(id); if(mine.includes(id)) return; e.value=x; if(e===document.activeElement) e.select(); },v.elevation,v.temperature,v.altimeter); hideExample(); T.calc(); wxPending(lack);
  wxStatus(v.elevation==null?'err':missing.length||w.caution?'info':'ok',
    place+'. '+w.note+(typed.length?' With the '+typed.join(' and ')+' you typed.':'')+(missing.length?' No live '+missing.join(' or ')+' here, so enter '+(missing.length>1?'them':'it')+' below.':''));
  wxLive=lack||typed.length?null:{ ask, at, place, t:Date.now(), obs:w.obsTime, down:w.feedDown };
}

async function lookupAirport(){
  const el=$(wxTool.code), typed=airportCode(el), raw=icaoFor(typed);
  if(raw && raw===wxBusy) return;
  el.dataset.done=typed;
  if(!raw){ wxStatus('',wxHint); return; }
  const tok=wxStart(raw,'Looking up '+typed+'…');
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
  const g=++geoTok; geoTyped=new Set(); wxStatus('loading','<span class="spin"></span>Getting your location…');
  navigator.geolocation.getCurrentPosition(async pos=>{
    if(g!==geoTok) return; // a newer lookup came first
    const tok=wxStart('','Finding the nearest weather…',geoTyped);
    const lat=pos.coords.latitude, lon=pos.coords.longitude;
    const ask=async()=>{ const w=await nearbyWx(lat,lon,null,null,null,null), f=w.from.elevation;
      return { ...w, note:wxFrom(w,'','')+(f==='model'?'':' Elevation is the station’s.'), caution:w.from.altimeter==='model' }; };
    const w=await ask();
    if(tok!==wxTok) return;
    const el=$(wxTool.code); if(airportCode(el)===(el.dataset.done||'')) el.value=el.dataset.done='';
    if(HOSTED && history.replaceState){ const u=new URL(location.href); u.searchParams.delete('icao'); history.replaceState(null,'',u); }
    wxShow(w,'your location','<strong>Your location</strong>',ask,'Got your location, but no weather for it. Enter the numbers below.');
  }, err=>{
    if(g!==geoTok) return;
    geoTyped=null; wxStatus('err',((err && err.code===1) ? 'Location permission denied. Type an airport instead.' : 'Couldn’t get your location. Type an airport instead.')
      +(wxAt?' The result is still for '+esc(wxAt)+'.':''));
  }, {timeout:8000, maximumAge:600000});
}

// Keep an open page current: every 10 minutes while it is visible, and when the visitor comes back to it.
async function wxRefresh(){
  document.querySelectorAll('[data-obs]').forEach(e=>{ e.textContent=ageText(obsAgeS(+e.dataset.obs)); });
  const L=wxLive; if(!L || document.hidden || Date.now()-L.t<WX_REFRESH_MS) return;
  L.t=Date.now();
  const old=obsAgeS(L.obs)>METAR_MAX_AGE_S; if(old) wxPending(true); // back after hours away: don't show the old numbers as current
  const w=await L.ask();
  if(wxLive!==L) return; // a new lookup or an edit came first
  const have={ elevation:w.elevFt, temperature:w.tempC, altimeter:w.altInHg };
  // while the METAR feed is down, a recent report still beats a model estimate
  if(wxTool.needs.every(k=>have[k]!=null) && (old || L.down || !w.feedDown)) wxShow(w,L.at,L.place,L.ask,'');
  else if(old){ wxStatus('err','These numbers are more than 3 hours old and couldn’t be refreshed. Look it up again in a minute.'); }
}

function setupWx(T){
  wxTool=T; wxHint=$(T.status).innerHTML; const el=$(T.code);
  T.inputs.forEach(id=>$(id).addEventListener('input',wxEdited));
  $(T.go).addEventListener('click',lookupAirport);
  $(T.geo).addEventListener('click',useMyLocation);
  el.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); lookupAirport(); } });
  el.addEventListener('blur',()=>{ const v=airportCode(el); if(v && v!==el.dataset.done) lookupAirport(); });
  $(T.elev).addEventListener('blur',()=>{ const v=$(T.elev).value.trim(); if(v!=='') $(T.elev).value=fmt(commaInt(v)); });
  document.querySelectorAll(T.chips).forEach(c=>c.addEventListener('click',()=>{ el.value=c.dataset.icao; lookupAirport(); }));
  setInterval(wxRefresh,60000); document.addEventListener('visibilitychange',wxRefresh);
}

// Altimeter setting in inHg from what was typed: 29.92, 2992 (as METARs write it) or 1013 hPa. NaN if it can't be one.
function altimInHg(v){ const x=parseFloat(v); return x===altimWas[0]?altimWas[1]:x>=25&&x<=33?x:x>=2500&&x<=3300?x/100:x>=800&&x<=1100?x*0.0295300:NaN; }
// One altimeter box per page, in inHg or hPa. The button switches it, and typing 1013 or 29.92 does too.
// The box shows a rounded setting. The exact one behind it is remembered, so switching units never changes the answer.
let altimU='inHg', altimWas=[];
function showAltim(v){ const s=altimU==='hPa'?String(Math.round(v/0.0295300)):v.toFixed(2); altimWas=[parseFloat(s),v]; return s; }
function readAltim(id,btn){ const x=parseFloat($(id).value); if(x>=800&&x<=1100) altimU='hPa'; else if(x>=25&&x<=33) altimU='inHg'; $(btn).textContent=altimU; return x; }
function flipAltim(id,btn){ const v=altimInHg($(id).value); altimU=altimU==='inHg'?'hPa':'inHg'; if(!isNaN(v)) $(id).value=showAltim(v); $(btn).textContent=altimU; }
const ALTIM_HINT='Check the altimeter setting: it should look like 29.92 inHg or 1013 hPa.';
// The hottest air ever measured near the ground is about 57 °C, so 86 in the °C box means 86 °F.
function tempHint(c,unit){ return c>60||c<-90 ? 'Check the temperature: '+Math.round(unit==='F'?c*9/5+32:c)+' °'+unit+' is outside anything seen near the ground.'+(unit==='C'&&c>60&&c<=140?' If you meant °F, tap the °C button.':'') : ''; }
// Switch temperature boxes between °C and °F. A number that can't be °C, like 86, was meant as °F, so it stays.
function flipTemp(unit,ids,btns){
  const to=unit==='C'?'F':'C', v=ids.map(id=>parseFloat($(id).value)), keep=to==='F'&&v.some(x=>tempHint(x,'C'));
  ids.forEach((id,i)=>{ if(!isNaN(v[i])&&!keep) $(id).value=to==='F'?c2f(v[i]):f2c(v[i]); }); btns.forEach(b=>{ $(b).textContent='°'+to; });
  return to;
}
function calcDA(){
  const noElev=$('elev').value.trim()==='', elev=commaInt($('elev').value);
  let oat=parseFloat($('oat').value);
  if(tempUnit==='F' && !isNaN(oat)) oat=(oat-32)*5/9;
  const altRaw=readAltim('altim','altimUnit'), altim=isNaN(altRaw)?29.92:altimInHg(altRaw);
  const pa=elev+(29.92-altim)*1000;
  const isaT=15-1.98*(pa/1000);
  $('paOut').textContent=noElev||isNaN(pa)?'—':minus(fmt(pa));
  const hint=isNaN(altim)?ALTIM_HINT:elev>60000?'Check the elevation: '+fmt(elev)+' ft is higher than any airport.':tempHint(oat,tempUnit);
  if(noElev || isNaN(oat) || hint){
    $('isaDev').textContent=$('daOut').textContent='—';
    $('daNote').textContent=hint || 'Enter the '+[noElev?'field elevation':'',isNaN(oat)?'outside air temperature':''].filter(Boolean).join(' and ')+' to get density altitude.';
    drawScale(null); return;
  }
  const dev=oat-isaT;
  const da=pa+120*dev;
  $('isaDev').textContent=(Math.round(dev)>=0?'+':'')+minus(Math.round(dev));
  $('daOut').textContent=minus(fmt(da));
  const diff=Math.round(da)-elev, less=Math.round((1-gagg(densityRatioAtFt(Math.max(0,da))))*100);
  $('daNote').innerHTML=(Math.abs(diff)<50?'About the same as the field elevation. ':'<strong>'+fmt(Math.abs(diff))+' ft '+(diff>0?'higher':'lower')+'</strong> than the field. ')
    +(da<=0 ? 'The air is at least as thick as on a standard day at sea level, so there is no penalty.'
      : less<1 ? 'The air is about as thick as on a standard day at sea level.'
      : 'An engine without a turbo makes about <strong>'+less+'% less power</strong> than on a standard day at sea level, and you need more runway. <a href="/takeoff-landing-distance?pa='+Math.round(pa)+'&amp;t='+Math.round(oat*10)/10+'">See how much</a>.')
    +(isNaN(altRaw)?' No altimeter setting entered, so 29.92 is assumed.':'');
  drawScale(elev,da,'Field');
}
// Two altitudes on one line, so the gap between them is visible at a glance.
function drawScale(from,to,label){
  const el=$('scale'); el.hidden=from==null; if(from==null) return;
  const lo=Math.min(from,to), hi=Math.max(from,to), top=[5000,10000,15000,20000,30000,45000].find(t=>t>=hi*1.08)||65000, bot=lo<0?-Math.max(1000,Math.ceil(-lo/1000)*1000):0;
  const pct=v=>Math.max(0,Math.min(100,(v-bot)/(top-bot)*100)), at=$('scAt'), gap=$('scGap').style;
  $('scF').style.left=pct(from)+'%'; $('scD').style.left=pct(to)+'%'; gap.left=pct(lo)+'%'; gap.width=pct(hi)-pct(lo)+'%';
  at.textContent=label+' '+fmt(from)+' ft'; at.style.left='clamp(64px,'+pct(from)+'%,calc(100% - 64px))';
  el.closest('.rd-result').classList.toggle('cool',to<from);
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
 concorde:{n:'Concorde',dp:10.7}
};
function initAircraft(){
  const sel=$('acft');
  for(const k in AIRCRAFT){ const o=document.createElement('option'); o.value=k; o.textContent=AIRCRAFT[k].n; sel.appendChild(o); }
  sel.value='b787';
}
function calcCabin(){
  const key=$('acft').value, ac=AIRCRAFT[key];
  const cruise=Math.max(0,Math.min(CABIN_MAX,commaInt($('cruise').value)));
  const dp=ac.dp;
  const Pamb=isa(cruise/FT_PER_M).P;
  let cabinAlt, cabinMm;
  if(dp<=0){ cabinAlt=cruise; cabinMm=Pamb*MMHG_PER_PA; }
  else { const cabinP=Math.min(P0, Pamb+dp*6894.76); cabinAlt=Math.max(0,pressureToAltFt(cabinP)); cabinMm=cabinP*MMHG_PER_PA; }
  const {sat,satTxt}=bodyO2(cabinAlt,cabinMm);
  $('cabinDp').textContent=dp.toFixed(2);
  $('cabinAlt').textContent=fmt(cabinAlt);
  const ce=$('cabinSpo2'); ce.innerHTML=satTxt+'%'; ce.style.color=satColor(Math.round(sat));
  let note;
  if(dp<=0) note='Unpressurized: the cabin is at the airplane’s altitude.'+(cruise>15000?' Crew need oxygen the whole time, and everyone aboard must be provided it (FAR 91.211).'
      :cruise>14000?' Crew need oxygen the whole time (FAR 91.211).':cruise>12500?' Crew need oxygen after 30 minutes (FAR 91.211).':'');
  else if(Pamb+dp*6894.76>=P0) note='Low enough to hold the cabin at sea level. Real cabins usually run higher than this.';
  else note='The lowest cabin this airplane can hold at '+fmt(cruise)+' ft. Real cabins usually run a little higher.'+(cabinAlt>12500?' Above 12,500 ft the oxygen rules apply (FAR 91.211).':'');
  $('cabinNote').innerHTML=note;
  drawScale(cruise,cabinAlt,'Airplane');
}

function densityRatioAtFt(ft){ return isa(ft/FT_PER_M).rho/RHO0; }
function gagg(sigma){ return Math.max(0, Math.min(1, 1.132*sigma - 0.132)); }
function calcHP(){
  const rated=Math.round(Math.max(0,parseFloat($('hpRated').value)||0)), da=Math.max(0,commaInt($('hpDa').value)), frac=gagg(densityRatioAtFt(da)), avail=Math.round(rated*frac);
  $('hpAvail').textContent=fmt(avail); $('hpPct').textContent=Math.round(frac*100)+'%'; $('hpLost').textContent=fmt(rated-avail);
}

// One real variant per row, at maximum weight. V-speeds are the handbook's calibrated knots (Vs = clean, power off),
// because they are converted to true airspeed for the chart. C172S: 53/102/126/160 KCAS = 48/105/129/163 KIAS.
const AIRCRAFT_PC={
 c152:{n:'Cessna 152', W:1670, S:160, b:33.4, cd0:0.035, e:0.75, hp:110, vs:48, va:101, vno:108, vne:145},
 c172:{n:'Cessna 172S', W:2550, S:174, b:36.0, cd0:0.033, e:0.75, hp:180, vs:53, va:102, vno:126, vne:160},
 pa28:{n:'Piper PA-28 Archer', W:2550, S:170, b:35.5, cd0:0.035, e:0.74, hp:180, vs:55, va:111, vno:121, vne:148},
 da40:{n:'Diamond DA40', W:2646, S:145, b:39.2, cd0:0.026, e:0.78, hp:180, vs:60, va:112, vno:129, vne:173},
 sr22:{n:'Cirrus SR22', W:3400, S:145, b:38.3, cd0:0.027, e:0.77, hp:310, vs:70, va:135, vno:180, vne:204}
};
const LB_N=4.44822, FT2_M2=0.092903, MS_KT=1.94384, HP_W=745.7, ETAP=0.80;
let pcVminKt=40, pcVmaxKt=180;

function pcParams(){
  const a=Object.assign({},AIRCRAFT_PC[$('pcAcft').value]);
  a.Wn=a.W*LB_N; a.Sm=a.S*FT2_M2; a.AR=a.b*a.b/a.S; a.k=1/(Math.PI*a.AR*a.e);
  return a;
}
function pcPerf(a,V,rho){ const q=0.5*rho*V*V, CL=a.Wn/(q*a.Sm), Pp=q*a.Sm*a.cd0*V, Pi=q*a.Sm*a.k*CL*CL*V;
  return {Pp,Pi,Pr:Pp+Pi}; }
function pcSpeeds(a,rho){
  const Vmd=Math.sqrt(2*a.Wn/(rho*a.Sm*Math.sqrt(a.cd0/a.k)));
  const Vmp=Math.sqrt(2*a.Wn/(rho*a.Sm*Math.sqrt(3*a.cd0/a.k)));
  return {Vmd,Vmp}; }

function drawPC(a,rho,PaHp){
  const w=pcDim.w,h=pcDim.h,padL=38,padR=10,padT=14,padB=34, {Vmp}=pcSpeeds(a,rho), x0=pcVminKt, x1=pcVmaxKt;
  const at=kt=>{ const p=pcPerf(a,kt/MS_KT,rho); return {x:kt,t:p.Pr/HP_W,i:p.Pi/HP_W,p:p.Pp/HP_W}; };
  const pts=[]; for(let i=0;i<=140;i++) pts.push(at(x0+(x1-x0)*i/140));
  const yMax=Math.max(1.08*at(x1).t,1.25*PaHp);
  const X=kt=>padL+(kt-x0)/(x1-x0)*(w-padL-padR), Y=y=>h-padB-y/yMax*(h-padT-padB), mp=Math.max(x0,Vmp*MS_KT);
  pcc.clearRect(0,0,w,h); pcc.font='12px '+SANS; pcc.textBaseline='alphabetic';
  pcc.fillStyle='rgba(255,184,77,.16)'; pcc.fillRect(X(x0),padT,X(mp)-X(x0),h-padT-padB);
  pcc.strokeStyle='rgba(255,255,255,.08)'; pcc.fillStyle='#a3aec2'; pcc.lineWidth=1;
  const yStep=niceStep(yMax,5); pcc.textAlign='right';
  for(let y=0;y<=yMax;y+=yStep){ const yy=Y(y); pcc.beginPath();pcc.moveTo(padL,yy);pcc.lineTo(w-padR,yy);pcc.stroke(); pcc.fillText(Math.round(y),padL-7,yy+4); }
  pcc.textAlign='center'; const xStep=niceStep(x1,7);
  for(let kt=Math.ceil(x0/xStep)*xStep;kt<=x1;kt+=xStep) pcc.fillText(Math.round(kt),X(kt),h-14);
  const line=(key,color,width,dash)=>{ pcc.strokeStyle=color;pcc.lineWidth=width;pcc.setLineDash(dash);pcc.beginPath(); pts.forEach((o,k)=>k?pcc.lineTo(X(o.x),Y(o[key])):pcc.moveTo(X(o.x),Y(o[key]))); pcc.stroke();pcc.setLineDash([]); };
  line('p','#3987e5',2.5,[7,6]); line('i','#d55181',2.5,[7,6]); line('t','#eef2f9',3.5,[]);
  if(PaHp>0){ const yy=Y(PaHp); pcc.strokeStyle='#37d67a';pcc.lineWidth=2;pcc.beginPath();pcc.moveTo(padL,yy);pcc.lineTo(w-padR,yy);pcc.stroke(); }
  const me=at(+$('pcSlider').value); pcChart.handle=[X(me.x),Y(me.t)]; pcc.fillStyle=me.x<mp?'#ffb84d':'#fff'; pcc.strokeStyle='#0f1627'; pcc.lineWidth=3;
  pcc.beginPath();pcc.arc(X(me.x),Y(me.t),8,0,7);pcc.fill();pcc.stroke();
}
function niceStep(max,target){ const raw=max/target,mag=Math.pow(10,Math.floor(Math.log10(raw))),n=raw/mag;
  const s=n<1.5?1:n<3?2:n<7?5:10; return s*mag; }

function calcPC(){
  const a=pcParams(), da=commaInt($('pcDa').value), rho=isa(da/FT_PER_M).rho, tasPerCas=Math.sqrt(RHO0/rho);
  const vs=a.vs*tasPerCas, {Vmd,Vmp}=pcSpeeds(a,rho), mp=Vmp*MS_KT;
  pcVminKt=vs; pcVmaxKt=a.vno*tasPerCas; // from the clean stall to the top of the green arc
  const sl=$('pcSlider'); sl.min=Math.ceil(pcVminKt); sl.max=Math.floor(pcVmaxKt); const kt=+sl.value;
  const pct=Math.max(0,Math.min(100,parseFloat($('pcPow').value)||0)), PaHp=a.hp*gagg(densityRatioAtFt(da))*pct/100*ETAP;
  const need=Math.round(pcPerf(a,kt/MS_KT,rho).Pr/HP_W), spare=Math.round(PaHp)-need;
  $('pcV').textContent=Math.round(kt); $('pcPr').textContent=need;
  $('pcSpare').textContent=spare<0?'Short by':'To spare'; $('pcExcess').textContent=Math.abs(spare);
  $('pcNote').innerHTML=(kt<mp ? '<strong>Back side of the curve.</strong> Slower takes more power, so control airspeed with pitch and altitude with power.'
      : '<strong>Front side of the curve.</strong> Slower takes less power, down to about '+Math.round(mp)+' kt.'
        +(mp-vs<2?' For this airplane the simple model puts that right at the stall, so no back side shows. The real airplane still has one.':''))
    +(spare<0?' There isn’t enough power to hold altitude here.':'');
  drawPC(a,rho,PaHp);
}
function initPC(){ const s=$('pcAcft'); for(const k in AIRCRAFT_PC){const o=document.createElement('option');o.value=k;o.textContent=AIRCRAFT_PC[k].n;s.appendChild(o);} s.value='c172'; }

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
// Takeoff distance: percent to add per 1,000 ft of density altitude, read off the FAA's printed Koch chart (FAA-P-8740-2,
// page 3). Within 3 points of 106 readings, and it gives the chart's own example: 6,000 ft, 100 F, 230%.
// The chart stops at 0, so cold air never shortens a takeoff here. Above 260% it is extended in a straight line.
const KOCH_TO=[0,12,25,37,54,72,93,116,146,181,241];
function kochTOpct(sigma){ const k=Math.max(0,kochDA(sigma)/1000), i=Math.min(9,Math.floor(k)); return KOCH_TO[i]+(KOCH_TO[i+1]-KOCH_TO[i])*(k-i); }
// Climb-rate loss: quadratic fit to the FAA Koch chart (within about 1.5 points up to 11,000 ft DA).
function kochClimbLoss(daFt){ const k=Math.min(16,Math.max(0,daFt/1000)); return Math.min(95,10.24*k-0.2655*k*k); }

// Landing distance scales ~ 1/density-ratio (ground roll proportional to TAS^2,
// TAS proportional to 1/sqrt(sigma)) -> about +3.5% per 1,000 ft DA.
function kochLDpct(sigma){ return Math.max(0,(1/Math.max(1e-6,sigma) - 1)*100); }
function kRoundRect(x,y,w,h,r){ r=Math.min(r,h/2,w/2); kc.beginPath();
  kc.moveTo(x+r,y); kc.arcTo(x+w,y,x+w,y+h,r); kc.arcTo(x+w,y+h,x,y+h,r);
  kc.arcTo(x,y+h,x,y,r); kc.arcTo(x,y,x+w,y,r); kc.closePath(); }

function calcKoch(){
  const pa=commaInt($('kPa').value);
  let oat=parseFloat($('kOat').value);
  if(kTempUnit==='F' && !isNaN(oat)) oat=(oat-32)*5/9;
  const hint=$('kPa').value.trim()===''?'Enter the pressure altitude.':pa>60000?'Check the pressure altitude: '+fmt(pa)+' ft is higher than any runway.':tempHint(oat,kTempUnit);
  if(isNaN(oat) || hint){
    // no temperature, no answer: assuming a standard day would hide the penalty on a hot one
    ['kToPct','kLdPct','kRocPct','kToOut','kLdOut'].forEach(id=>{ $(id).textContent='—'; });
    $('kNote').textContent=hint || 'Enter the outside air temperature.';
    kc.clearRect(0,0,kDim.w,kDim.h); return;
  }
  const sigma=kochSigma(pa,oat), da=kochDA(sigma);
  const toPct=kochTOpct(sigma), ldPct=kochLDpct(sigma), climbLoss=kochClimbLoss(da);
  const baseTo=Math.max(0,commaInt($('kTo').value)), baseLd=Math.max(0,commaInt($('kLd').value));
  const daTo=baseTo*(1+toPct/100), daLd=baseLd*(1+ldPct/100);
  const sgn=p=>(Math.round(p)>=0?'+':'−')+Math.abs(Math.round(p))+'%';
  $('kToPct').textContent=sgn(toPct);
  $('kLdPct').textContent=sgn(ldPct);
  $('kRocPct').textContent=(Math.round(climbLoss)?'−':'')+Math.round(climbLoss)+'%';
  $('kToOut').textContent=fmt(daTo);
  $('kLdOut').textContent=fmt(daLd);
  $('kNote').textContent=toPct>260 || climbLoss>90 ? 'These conditions are beyond the printed Koch chart, so the figures may be far off.' : '';
  drawKoch(baseTo,baseLd,daTo,daLd);
}
function drawKoch(baseTo,baseLd,daTo,daLd){
  const w=kDim.w,h=kDim.h, maxD=Math.max(daTo,daLd,baseTo,baseLd,1)*1.03, X=d=>d/maxD*w;
  kc.clearRect(0,0,w,h);
  const lane=(y,label,base,da,col)=>{
    kc.font='14px '+SANS; kc.fillStyle='#a3aec2'; kc.textAlign='left'; kc.fillText(label,0,y+13);
    const g=kc.createLinearGradient(0,0,X(da),0); g.addColorStop(0,col+'40'); g.addColorStop(1,col);
    kc.fillStyle='rgba(143,208,255,.10)'; kRoundRect(0,y+22,w,34,8); kc.fill();
    kc.fillStyle=g; kRoundRect(0,y+22,Math.max(4,X(da)),34,8); kc.fill();
    if(base>0){ const x=X(base); kc.strokeStyle='#eef2f9'; kc.lineWidth=2; kc.setLineDash([4,4]); kc.beginPath(); kc.moveTo(x,y+17); kc.lineTo(x,y+61); kc.stroke(); kc.setLineDash([]);
      kc.font='13px '+SANS; kc.fillStyle='#a3aec2'; kc.textAlign=x<40?'left':x>w-40?'right':'center'; kc.fillText('sea level',x<40?0:x>w-40?w:x,y+76); }
  };
  lane(4,'Takeoff',baseTo,daTo,'#ffb84d'); lane(112,'Landing',baseLd,daLd,'#ffb84d');
}
function setupKoch(){
  kChart=$('kChart'); if(!kChart) return false;
  kc=kChart.getContext('2d'); kDim=fit(kChart,kc);
  // the homepage links here with its own pressure altitude and temperature
  const q=new URLSearchParams(location.search), pa=parseFloat(q.get('pa')), t=parseFloat(q.get('t')); if(!isNaN(pa)) $('kPa').value=fmt(pa); if(!isNaN(t)) $('kOat').value=t;
  ['kPa','kOat','kTo','kLd'].forEach(id=>$(id).addEventListener('input',calcKoch));
  $('kOatUnit').addEventListener('click',()=>{ kTempUnit=flipTemp(kTempUnit,['kOat'],['kOatUnit']); calcKoch(); });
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
  const he=$('xHead'); he.textContent=Math.abs(hR);
  he.style.color=hR<0?'var(--bad)':'';
  $('xCross').textContent=Math.abs(Math.round(cross));
  $('xSide').textContent=Math.round(cross)===0?'':cross>0?'from the right':'from the left';
  $('xHeadLbl').textContent=hR>=0?'Headwind':'Tailwind';
  const note=hR<0?'You have a tailwind. Consider the opposite runway.':'Compare it with your airplane’s demonstrated crosswind, using the gust speed.';
  $('xNote').innerHTML=note;
  drawCross(rwy,wdir,wspd,ang,head,cross);
}
function drawCross(rwy,wdir,wspd,ang,head,cross){
  const w=xDim.w,h=xDim.h; xc.clearRect(0,0,w,h);
  const cx=w/2, cy=h/2, R=Math.min(w,h)/2-30;
  xc.save(); xc.translate(cx,cy);
  xc.strokeStyle='rgba(255,255,255,.12)';xc.lineWidth=1;xc.beginPath();xc.arc(0,0,R,0,7);xc.stroke();
  const rwLen=R*1.45, rwW=26;
  xc.fillStyle='rgba(255,255,255,.08)';xc.strokeStyle='rgba(255,255,255,.45)';xc.lineWidth=2;
  xc.fillRect(-rwW/2,-rwLen/2,rwW,rwLen);xc.strokeRect(-rwW/2,-rwLen/2,rwW,rwLen);
  xc.strokeStyle='rgba(255,255,255,.6)';xc.setLineDash([7,9]);xc.lineWidth=1.5;
  xc.beginPath();xc.moveTo(0,-rwLen/2+10);xc.lineTo(0,rwLen/2-10);xc.stroke();xc.setLineDash([]);
  const num=Math.round(rwy/10)||36, recip=((num+18-1)%36)+1;
  xc.fillStyle='#cdd6e6';xc.font='700 15px '+SANS;xc.textAlign='center';
  xc.fillText((num<10?'0':'')+num, 0, rwLen/2-14);
  xc.fillText((recip<10?'0':'')+recip, 0, -rwLen/2+22);
  const a=ang*Math.PI/180, fx=Math.sin(a)*R, fy=-Math.cos(a)*R; xChart.handle=[cx+fx,cy+fy];
  xc.strokeStyle='#6db3ff';xc.fillStyle='#6db3ff';xc.lineWidth=3.5;
  xc.beginPath();xc.moveTo(fx,fy);xc.lineTo(fx*0.18,fy*0.18);xc.stroke();
  xc.beginPath();xc.arc(fx,fy,7,0,7);xc.fill();
  const ah=Math.atan2(fy*0.18-fy, fx*0.18-fx);
  xc.beginPath();xc.moveTo(fx*0.18,fy*0.18);
  xc.lineTo(fx*0.18-12*Math.cos(ah-0.4),fy*0.18-12*Math.sin(ah-0.4));
  xc.lineTo(fx*0.18-12*Math.cos(ah+0.4),fy*0.18-12*Math.sin(ah+0.4));
  xc.closePath();xc.fill();
  xc.fillStyle='#6db3ff';xc.font='700 14px '+SANS;
  // the wind speed sits just outside the arrow's tail, or above it where the picture is too narrow
  const lx=fx+Math.sin(a)*32, inX=Math.max(24-cx,Math.min(cx-24,lx));
  xc.fillText(Math.round(wspd)+' kt', inX, fy-Math.cos(a)*20+(inX===lx?5:-13));
  const scale=R/Math.max(wspd,1)*0.72;
  xc.strokeStyle='#ffb84d';xc.lineWidth=3;xc.setLineDash([4,3]);
  xc.beginPath();xc.moveTo(0,0);xc.lineTo(cross*scale,0);xc.stroke();xc.setLineDash([]);
  xc.strokeStyle=head>=0?'#eef2f9':'#ff6a45';
  xc.beginPath();xc.moveTo(0,0);xc.lineTo(0,-head*scale);xc.stroke();
  // live magnitude labels at each component-line tip — move/resize with the lines as you drag
  xc.font='700 14px '+SANS;xc.shadowColor='rgba(0,0,0,.9)';xc.shadowBlur=3;
  if(Math.abs(cross)>=0.5){
    xc.fillStyle='#ffb84d';xc.textBaseline='alphabetic';xc.textAlign=cross>=0?'left':'right';
    xc.fillText(Math.abs(Math.round(cross))+' kt', cross*scale+(cross>=0?6:-6), -7);
  }
  if(Math.abs(head)>=0.5){
    xc.fillStyle=head>=0?'#eef2f9':'#ff6a45';xc.textBaseline='middle';xc.textAlign=cross>0?'right':'left';
    xc.fillText(Math.abs(Math.round(head))+' kt', cross>0?-20:20, -head*scale);
  }
  xc.restore();
}
function setupCross(){
  xChart=$('xChart'); if(!xChart) return false;
  xc=xChart.getContext('2d'); xDim=fit(xChart,xc);
  ['xRwy','xWdir','xWspd'].forEach(id=>$(id).addEventListener('input',calcCross));
  draggable(xChart,e=>{ const r=xChart.getBoundingClientRect(), deg=Math.atan2(e.clientX-r.left-r.width/2,r.height/2-e.clientY+r.top)*180/Math.PI;
    $('xWdir').value=((Math.round((parseFloat($('xRwy').value)||0)+deg)%360)+360)%360||360; calcCross(); });
  calcCross();
  return true;
}

function setupExplorer(){
  sky=$('sky'); if(!sky) return false;
  air=$('air'); curve=$('curve');
  skc=sky.getContext('2d'); skyDim=fit(sky,skc); ac=air.getContext('2d'); airDim=fit(air,ac); cc=curve.getContext('2d'); curveDim=fit(curve,cc);
  slider=$('slider');
  slider.addEventListener('input',e=>update(+e.target.value));
  document.querySelectorAll('.chip[data-alt]').forEach(c=>c.addEventListener('click',()=>update(+c.dataset.alt)));
  draggable(sky,e=>update(skyToAlt(e.clientY)));
  $('geoExplore').addEventListener('click',useMyElevation);
  update(8000);
  if(!STILL.matches) drawAir();
  return true;
}

function setupDA(){
  if(!$('daOut')) return false;
  setupWx(DA_TOOL);
  $('altimUnit').addEventListener('click',()=>{ flipAltim('altim','altimUnit'); calcDA(); });
  $('oatUnit').addEventListener('click',()=>{ tempUnit=flipTemp(tempUnit,['oat'],['oatUnit']); calcDA(); });
  calcDA();
  const q=(new URLSearchParams(location.search).get('icao')||'').trim().toUpperCase();
  if(/^[A-Z0-9]{3,4}$/.test(q)){ $('icao').value=q; lookupAirport(); }
  return true;
}

function setupCabin(){
  if(!$('acft')) return false;
  initAircraft();
  ['acft','cruise'].forEach(id=>$(id).addEventListener('input',calcCabin));
  $('cruise').addEventListener('blur',()=>{ $('cruise').value=fmt(commaInt($('cruise').value)); });
  calcCabin();
  return true;
}

function setupHP(){
  if(!$('hpAvail')) return false;
  ['hpRated','hpDa'].forEach(id=>$(id).addEventListener('input',calcHP));
  $('hpDa').addEventListener('blur',()=>{ const v=$('hpDa').value.trim(); if(v!=='') $('hpDa').value=fmt(commaInt(v)); });
  calcHP();
  return true;
}

function setupPC(){
  pcChart=$('pcChart'); if(!pcChart) return false;
  pcc=pcChart.getContext('2d'); pcDim=fit(pcChart,pcc);
  initPC();
  ['pcAcft','pcDa','pcPow','pcSlider'].forEach(id=>$(id).addEventListener('input',calcPC));
  $('pcDa').addEventListener('blur',()=>{ $('pcDa').value=fmt(commaInt($('pcDa').value)); });
  draggable(pcChart,e=>{ const r=pcChart.getBoundingClientRect(), f=Math.max(0,Math.min(1,(e.clientX-r.left-38)/(r.width-48))); $('pcSlider').value=Math.round(pcVminKt+f*(pcVmaxKt-pcVminKt)); calcPC(); });
  calcPC();
  return true;
}

// ---- Pressure altitude calculator: altimeter setting + field elevation -> PA (+ DA) ----
let pacTempU='C';
function isaTempC(paFt){ return paFt<=36089 ? 15-1.98*(paFt/1000) : -56.5; }
function calcPAC(){
  const elev=commaInt($('pacElev').value);
  const rawSet=readAltim('pacSet','pacUnit');
  const inHg=isNaN(rawSet)?29.92:altimInHg(rawSet);
  const corr=(29.92-inHg)*1000;
  const pa=elev+corr;
  if(isNaN(inHg)){ $('pacCorr').textContent=$('pacPA').textContent=$('pacDA').textContent='—'; $('pacNote').textContent=ALTIM_HINT; return; }
  $('pacCorr').textContent=(corr>=0?'+':'')+minus(fmt(corr));
  if($('pacElev').value.trim()===''){ $('pacPA').textContent=$('pacDA').textContent='—'; $('pacNote').textContent='Enter the field elevation to get pressure altitude.'; return; }
  $('pacPA').textContent=minus(fmt(pa));
  const isaT=isaTempC(pa);
  let oat=parseFloat($('pacOat').value);
  if(pacTempU==='F'&&!isNaN(oat)) oat=(oat-32)*5/9;
  let daTxt;
  if(isNaN(oat) || tempHint(oat,pacTempU)){ $('pacDA').textContent='—';
    daTxt=isNaN(oat)?' Add a temperature to get density altitude too.':' '+tempHint(oat,pacTempU); }
  else { const da=pa+120*(oat-isaT); $('pacDA').textContent=minus(fmt(da));
    daTxt=''; }
  $('pacNote').innerHTML=fmt(elev)+' + (29.92 − '+inHg.toFixed(altimU==='hPa'?3:2)+') × 1,000 = '+fmt(pa)+' ft.'+(isNaN(rawSet)?' No altimeter setting entered, so 29.92 is assumed.':'')+daTxt;
}
function setupPAC(){
  if(!$('pacPA')) return false;
  setupWx(PA_TOOL);
  $('pacUnit').addEventListener('click',()=>{ flipAltim('pacSet','pacUnit'); calcPAC(); });
  $('pacTempUnit').addEventListener('click',()=>{ pacTempU=flipTemp(pacTempU,['pacOat'],['pacTempUnit']); calcPAC(); });
  calcPAC();
  return true;
}

// ---- Oxygen at altitude: pressure, effective O2 %, PO2, estimated SpO2, TUC ----
let o2Unit='ft', o2CurFt=8000;
function calcO2(){
  const v=commaInt($('o2Alt').value);
  let ft=o2Unit==='m'?v*FT_PER_M:v;
  const over=ft>MAX_ALT; ft=Math.max(-1400,Math.min(MAX_ALT,ft));
  o2CurFt=ft;
  const {P}=isa(ft/FT_PER_M);
  const Pmm=P*MMHG_PER_PA;
  const eff=20.95*P/P0;
  const {beyond,satTxt}=bodyO2(ft,Pmm);
  const pct=Math.round(P/P0*100);
  $('o2Eff').textContent=eff.toFixed(1);
  $('o2Spo2').innerHTML=satTxt;
  $('o2Press').textContent=Math.round(P/100)+' hPa';
  const t=tuc(ft);
  let feel;
  if(ft<5000) feel='No real effect for healthy people at rest.';
  else if(ft<8000) feel='You may be slightly breathless on exertion. Night vision starts to degrade above about 5,000 ft.';
  else if(ft<10000) feel='About like an airliner cabin. Mild fatigue or headache is possible after hours.';
  else if(ft<=12500) feel='Night vision and judgment can slip. The FAA recommends oxygen above 10,000 ft by day.';
  else if(ft<=14000) feel='Headache, fatigue and poor thinking are common. Pilots need oxygen after 30 minutes here (FAR 91.211).';
  else if(ft<18000) feel='Most people who aren’t acclimatized get clear hypoxia symptoms. Pilots need oxygen the whole time above 14,000 ft.';
  else if(ft<25000) feel='Severe hypoxia for anyone who isn’t acclimatized.';
  else feel='Consciousness fades quickly without oxygen.';
  $('o2Note').innerHTML=(over?'This calculator stops at 65,000 ft, so these are the figures for 65,000 ft. ':'')+'Each breath holds <strong>'+pct+'%</strong> of the oxygen it does at sea level. '+feel+(beyond?' Blood oxygen is below 20%, past the range of this model.':'')+(t?' Time of useful consciousness: about '+t+'.':'');
}
function setupO2(){
  if(!$('o2Alt')) return false;
  $('o2Alt').addEventListener('input',calcO2);
  $('o2Alt').addEventListener('blur',()=>{ const v=$('o2Alt').value.trim(); if(v!=='') $('o2Alt').value=fmt(commaInt(v)); });
  $('o2UnitBtn').addEventListener('click',()=>{ const i=$('o2Alt'), was=o2CurFt;
    if(o2Unit==='ft'){ o2Unit='m'; i.value=fmt(o2CurFt/FT_PER_M); $('o2UnitBtn').textContent='m'; }
    else { o2Unit='ft'; i.value=fmt(o2CurFt); $('o2UnitBtn').textContent='ft'; }
    calcO2(); o2CurFt=was; });
  document.querySelectorAll('.o2chip').forEach(c=>c.addEventListener('click',()=>{ const ft=+c.dataset.ft; $('o2Alt').value=fmt(o2Unit==='m'?ft/FT_PER_M:ft); calcO2(); }));
  calcO2();
  return true;
}

// ---- Cloud base: temperature / dew point spread ----
let cbTempU='C', cbCv, cldc, cldDim;
function calcCB(){
  const tRaw=parseFloat($('cbT').value), tdRaw=parseFloat($('cbTd').value);
  const elev=commaInt($('cbElev').value); $('cbMslRow').hidden=$('cbElev').value.trim()==='';
  if(isNaN(tRaw)||isNaN(tdRaw)){ $('cbAgl').textContent='—'; $('cbMsl').textContent='—'; $('cbSpread').textContent='—';
    $('cbNote').innerHTML='Enter the temperature and dew point.'; drawCB(null,elev); return; }
  let tC=tRaw, tdC=tdRaw;
  if(cbTempU==='F'){ tC=(tRaw-32)*5/9; tdC=(tdRaw-32)*5/9; }
  const hint=tempHint(tC,cbTempU)||tempHint(tdC,cbTempU).replace('temperature','dew point'); if(hint){ $('cbAgl').textContent=$('cbMsl').textContent=$('cbSpread').textContent='—'; $('cbNote').textContent=hint; drawCB(null,elev); return; }
  const spread=tC-tdC;
  $('cbSpread').textContent=(cbTempU==='F'?(spread*9/5).toFixed(1)+' °F':spread.toFixed(1)+' °C');
  if(spread<=0){ $('cbAgl').textContent='0'; $('cbMsl').textContent=fmt(elev);
    $('cbNote').innerHTML='The air is saturated at the surface. Expect <strong>fog or a very low ceiling</strong>.'; drawCB(0,elev); return; }
  const agl=cbTempU==='F'?spread*9/5/4.4*1000:spread/2.5*1000;
  const msl=agl+elev;
  $('cbAgl').textContent=fmt(agl); $('cbMsl').textContent=fmt(msl);
  $('cbNote').innerHTML=(cbTempU==='F'?'Spread ÷ 4.4 °F':'Spread ÷ 2.5 °C')+' × 1,000. Good for fair-weather cumulus, not for stratus or fronts.';
  drawCB(agl,elev);
}
function drawCB(agl,elev){
  const w=cldDim.w,h=cldDim.h,L=52,T=12,B=30, step=agl>12000?4000:2000, top=agl>12000?Math.ceil(agl/4000+0.25)*4000:12000;
  const Y=a=>T+(1-a/top)*(h-T-B);
  cldc.clearRect(0,0,w,h); cldc.font='12px '+SANS; cldc.textBaseline='alphabetic'; cldc.lineWidth=1; cldc.strokeStyle='rgba(255,255,255,.08)'; cldc.fillStyle='#a3aec2'; cldc.textAlign='right';
  for(let a=step;a<=top;a+=step){ cldc.beginPath(); cldc.moveTo(L,Y(a)); cldc.lineTo(w,Y(a)); cldc.stroke(); cldc.fillText(fmt(a),L-10,Y(a)+4); }
  cldc.strokeStyle='#37d67a'; cldc.lineWidth=2; cldc.beginPath(); cldc.moveTo(L,Y(0)); cldc.lineTo(w,Y(0)); cldc.stroke();
  cldc.textAlign='left'; cldc.fillText('Ground'+(elev?', '+fmt(elev)+' ft above sea level':''),L,h-9);
  if(agl==null) return;
  // cumulus with flat bases: circles cut off at the base height
  const y=Y(agl); cldc.save(); cldc.beginPath(); cldc.rect(L,0,w-L,y); cldc.clip(); cldc.fillStyle='#c3cddd';
  for(let x=L+34;x+44<w;x+=112) for(const [dx,dy,r] of [[-18,0,13],[0,-8,17],[20,-3,14],[33,1,9]]){ cldc.beginPath(); cldc.arc(x+dx,y+dy,r,0,7); cldc.fill(); }
  cldc.restore(); cldc.strokeStyle='#ffb84d'; cldc.lineWidth=2; cldc.beginPath(); cldc.moveTo(L,y); cldc.lineTo(w,y); cldc.stroke();
}
function setupCB(){
  cbCv=$('cbChart'); if(!cbCv) return false;
  cldc=cbCv.getContext('2d'); cldDim=fit(cbCv,cldc);
  ['cbT','cbTd','cbElev'].forEach(id=>$(id).addEventListener('input',calcCB));
  $('cbElev').addEventListener('blur',()=>{ const v=$('cbElev').value.trim(); if(v!=='') $('cbElev').value=fmt(commaInt(v)); });
  ['cbUnit','cbUnit2'].forEach(b=>$(b).addEventListener('click',()=>{ cbTempU=flipTemp(cbTempU,['cbT','cbTd'],['cbUnit','cbUnit2']); calcCB(); }));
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
  $('isadTemp').textContent=minus(t.toFixed(1));
  $('isadTempF').textContent=minus((t*9/5+32).toFixed(1));
  let oat=parseFloat($('isadOat').value);
  if(isadTempU==='F'&&!isNaN(oat)) oat=(oat-32)*5/9;
  const hint=tempHint(oat,isadTempU); if(hint){ $('isadDev').textContent='—'; $('isadNote').textContent=hint; return; }
  if(isNaN(oat)){ $('isadDev').textContent='—';
    $('isadNote').innerHTML=(pa>36089?'From 36,089 ft to about 65,600 ft the standard atmosphere holds at −56.5 °C.':'15 − 1.98 × '+(+(pa/1000).toFixed(3))+' = '+minus(t.toFixed(1))+' °C.')+' Add your outside air temperature to get the deviation.'; return; }
  const dev=oat-t, d=Math.round(dev)||0, isaTxt='ISA'+(d>=0?'+':'−')+Math.abs(d), da=pa+120*dev;
  $('isadDev').textContent=isaTxt;
  $('isadNote').innerHTML=(d===0?'Within half a degree of standard':Math.abs(d)+' °C '+(d>0?'warmer':'colder')+' than standard')+', so density altitude is about <strong>'+fmt(da)+' ft</strong>.';
}
function setupISADev(){
  if(!$('isadTemp')) return false;
  ['isadPa','isadOat'].forEach(id=>$(id).addEventListener('input',calcISADev));
  $('isadPa').addEventListener('blur',()=>{ const v=$('isadPa').value.trim(); if(v!=='') $('isadPa').value=fmt(commaInt(v)); });
  $('isadUnit').addEventListener('click',()=>{ isadTempU=flipTemp(isadTempU,['isadOat'],['isadUnit']); calcISADev(); });
  calcISADev();
  return true;
}

// ---- Freezing level estimate ----
let fzTempU='C';
function calcFZ(){
  const raw=parseFloat($('fzT').value);
  const elev=commaInt($('fzElev').value); $('fzMslRow').hidden=$('fzElev').value.trim()==='';
  if(isNaN(raw)){ $('fzMsl').textContent='—'; $('fzAgl').textContent='—';
    $('fzNote').innerHTML='Enter the surface temperature to estimate the freezing level.'; return; }
  const tC=fzTempU==='F'?(raw-32)*5/9:raw, hint=tempHint(tC,fzTempU);
  if(hint){ $('fzMsl').textContent=$('fzAgl').textContent='—'; $('fzNote').textContent=hint; return; }
  if(tC<=0){ $('fzMsl').textContent=fmt(elev); $('fzAgl').textContent='0';
    $('fzNote').innerHTML='Already at or below freezing at the surface, so icing is possible from the ground up <strong>in any visible moisture</strong>. A warmer layer can still sit above.'; return; }
  const agl=tC/2*1000;
  const msl=elev+agl;
  $('fzMsl').textContent=fmt(msl); $('fzAgl').textContent=fmt(agl);
  $('fzNote').innerHTML='Surface temperature ÷ 2 × 1,000. The real level can be thousands of feet off, so check the official forecast before flying in cloud or rain.';
}
function setupFZ(){
  if(!$('fzMsl')) return false;
  ['fzT','fzElev'].forEach(id=>$(id).addEventListener('input',calcFZ));
  $('fzElev').addEventListener('blur',()=>{ const v=$('fzElev').value.trim(); if(v!=='') $('fzElev').value=fmt(commaInt(v)); });
  $('fzUnit').addEventListener('click',()=>{ fzTempU=flipTemp(fzTempU,['fzT'],['fzUnit']); calcFZ(); });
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
  const hint=isNaN(oat)?'Enter the outside air temperature.':tempHint(oat,tasTempU); if(hint){ $('tasOut').textContent=$('tasDa').textContent=$('tasMach').textContent='—'; $('tasNote').textContent=hint; return; }
  const isaT=isaTempC(pa);
  const da=pa+120*(oat-isaT), Tk=oat+273.15;
  const sigma=isa(pa/FT_PER_M).P*M/(R*Tk)/RHO0;
  const tas=cas/Math.sqrt(sigma);
  const mach=tas*0.514444/Math.sqrt(1.4*287.05*Tk);
  $('tasOut').textContent=Math.round(tas);
  $('tasDa').textContent=fmt(da);
  $('tasMach').textContent=mach.toFixed(2);
  $('tasNote').innerHTML='Air density is '+Math.round(sigma*100)+'% of standard sea level.'
    +((cas>200 || pa>18000)?' <strong>Above about 200 kt or FL180</strong> compressibility matters, and this simple formula reads high.':'');
}
function setupTAS(){
  if(!$('tasOut')) return false;
  ['tasCas','tasPa','tasOat'].forEach(id=>$(id).addEventListener('input',calcTAS));
  $('tasPa').addEventListener('blur',()=>{ const v=$('tasPa').value.trim(); if(v!=='') $('tasPa').value=fmt(commaInt(v)); });
  $('tasUnit').addEventListener('click',()=>{ tasTempU=flipTemp(tasTempU,['tasOat'],['tasUnit']); calcTAS(); });
  calcTAS();
  return true;
}

// ---- Pivotal altitude (eights on pylons) ----
function calcPV(){
  const gs=parseFloat($('pvGs').value)||0;
  const elev=commaInt($('pvElev').value); $('pvMslRow').hidden=$('pvElev').value.trim()==='';
  const agl=gs*gs/11.3;
  $('pvOut').textContent=fmt(agl);
  $('pvMsl').textContent=fmt(agl+elev);
  $('pvMph').textContent=Math.round(gs*1.15078);
  $('pvNote').innerHTML=fmt(gs)+'² ÷ 11.3 = '+fmt(agl)+' ft above the pylon. Climb as groundspeed builds, descend as it drops.'
    +(gs>0 && agl<500?' <strong>Below 500 ft AGL</strong>, so check the minimum altitudes in 14 CFR 91.119.':'');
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
// Coming back to a page, browsers put old numbers back in the fields without recalculating. Start fresh instead.
document.querySelectorAll('input,select').forEach(e=>{ if(!e.form) e.autocomplete='off'; });
const hasExplorer=setupExplorer();
setupDA();
setupCabin();
setupHP();
const hasPC=setupPC();
const hasKoch=setupKoch();
const hasCross=setupCross();
setupPAC();
setupO2();
const hasCB=setupCB();
setupISADev();
setupFZ();
setupTAS();
setupPV();

window.addEventListener('resize',()=>{
  if(hasExplorer){skyDim=fit(sky,skc);stars=null;airDim=fit(air,ac);curveDim=fit(curve,cc);update(alt);}
  if(hasPC){pcDim=fit(pcChart,pcc);calcPC();}
  if(hasKoch){kDim=fit(kChart,kc);calcKoch();}
  if(hasCross){xDim=fit(xChart,xc);calcCross();}
  if(hasCB){cldDim=fit(cbCv,cldc);calcCB();}
});
