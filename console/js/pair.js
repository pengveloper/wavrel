/* 휴대폰 연결: PC 허브의 주소와 비밀번호를 QR 하나에 담습니다. 휴대폰 카메라로 찍으면
   wavrel.com/pair가 열리고 Wavrel Relay가 받아 연결합니다(앱이 있으면 곧바로 앱이 열립니다).
   값은 주소의 # 뒤에 있어서 웹 서버로는 가지 않습니다. relay/.../Pairing.kt가 같은 형식을 읽습니다. */
(()=>{'use strict';
const PAGE='https://wavrel.com/pair/';
const HOST=/^[A-Za-z0-9.-]{1,253}$/;
/* addresses: [{address}] 또는 문자열 목록, 최대 3개. 주소나 비밀번호가 없으면 null */
function url(o){const hs=[...new Set((o&&o.addresses||[]).map(a=>a&&a.address||a).filter(a=>typeof a==='string'&&HOST.test(a)))].slice(0,3);
  const port=Number(o&&o.port)||1883,pw=o&&o.password;
  if(!hs.length||typeof pw!=='string'||!pw)return null;
  return PAGE+'#v=1&h='+hs.join(',')+'&p='+port+'&k='+encodeURIComponent(pw);}
/* QR 칸(어두운 칸 true) 배열. 오류 정정은 M: 화면 반사나 흔들림에도 읽힙니다. */
function cells(text){const q=qrcode(0,'M');q.addData(text,'Byte');q.make();const n=q.getModuleCount(),out=[];
  for(let r=0;r<n;r++){const row=[];for(let c=0;c<n;c++)row.push(q.isDark(r,c));out.push(row);}return out;}
/* 흰 여백 4칸을 둔 SVG 요소. 어두운 칸은 path 하나로 그립니다. */
function svg(text,label){const m=cells(text),n=m.length,q=4,s=n+q*2,NS='http://www.w3.org/2000/svg';let d='';
  m.forEach((row,r)=>row.forEach((on,c)=>{if(on)d+=`M${c+q} ${r+q}h1v1h-1z`;}));
  const el=document.createElementNS(NS,'svg');el.setAttribute('viewBox',`0 0 ${s} ${s}`);el.setAttribute('shape-rendering','crispEdges');
  el.setAttribute('role','img');el.setAttribute('aria-label',label||'QR');
  const bg=document.createElementNS(NS,'rect');bg.setAttribute('width',s);bg.setAttribute('height',s);bg.setAttribute('fill','#fff');
  const p=document.createElementNS(NS,'path');p.setAttribute('d',d);p.setAttribute('fill','#000');el.append(bg,p);return el;}
window.Pair=Object.freeze({url,cells,svg,PAGE});
})();
