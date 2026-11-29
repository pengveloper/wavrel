/* wavrel.com/learn: '내 PC' 설정으로 모델 카드의 판정을 다시 계산하고, 만든 곳과 '맞는 것만'으로 거릅니다.
   식은 /js/fit.js(앱과 같은 파일)에 있습니다. 스크립트가 없어도 기본값(8GB, 16GB, 4비트)의 판정은 페이지에 들어 있습니다. */
(function(){'use strict';
if(!window.Fit)return;
const $=s=>document.querySelector(s),grid=$('#mgrid'),form=$('#pc');if(!grid||!form)return;
const W={ko:{gpu:'그래픽 메모리에 다 들어갑니다',split:'일반 메모리와 나눠 실어 느리게 돌아갑니다',no:'이 PC로는 어렵습니다',need:(b,e)=>`${b}비트 기준 약 ${e.need}GB 필요 (가중치 ${e.weights} + 여유 ${e.extra})`},
  en:{gpu:'Fits in graphics memory',split:'Runs slowly, split with system memory',no:'Too big for this PC',need:(b,e)=>`About ${e.need} GB at ${b} bits (weights ${e.weights} + headroom ${e.extra})`}}[grid.dataset.lang==='en'?'en':'ko'];
const KEY='wavrel-learn-pc';
function load(){try{const v=JSON.parse(localStorage.getItem(KEY)||'null');if(v&&typeof v==='object')for(const k of['vram','ram','bits','maker'])if(v[k]!=null&&$('#pc-'+k))$('#pc-'+k).value=String(v[k]);if(v&&v.fits)$('#pc-fits').checked=true;}catch(e){}}
function save(s){try{localStorage.setItem(KEY,JSON.stringify(s));}catch(e){}}
function run(){const s={vram:+$('#pc-vram').value,ram:+$('#pc-ram').value,bits:+$('#pc-bits').value,maker:$('#pc-maker').value,fits:$('#pc-fits').checked};
  for(const card of grid.querySelectorAll('.mcard')){const e=Fit.estimate(+card.dataset.total,s.bits,+card.dataset.file||0),v=Fit.verdict(e.need,s.vram,s.ram),p=card.querySelector('[data-fit]');
    p.className='fit fit-'+v;p.querySelector('strong').textContent=W[v];p.querySelector('span').textContent=W.need(s.bits,e);
    card.hidden=(s.maker&&card.dataset.maker!==s.maker)||(s.fits&&v==='no');}
  save(s);}
form.hidden=false;const nj=document.querySelector('.nojs');if(nj)nj.hidden=true;
load();form.addEventListener('change',run);form.addEventListener('submit',e=>e.preventDefault());run();
})();
