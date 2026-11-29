/* 배움 화면: learn/*.json에서 만든 window.LEARN으로 모델 도감과 용어 사전을 보여 줍니다.
   도감은 '내 PC'(그래픽 메모리, 일반 메모리, 정밀도)로 Fit.estimate를 다시 계산하고, 용어는 찾기와 분류로 거릅니다.
   데이터는 한국어와 영어를 모두 담고 있어서 I18N.lang으로 고르고, 모든 글은 textContent로만 넣습니다. */
window.Learn=(()=>{'use strict';
const $=s=>document.querySelector(s);
const D=window.LEARN||{models:[],terms:[],makers:{},categories:{},checked:''};
const lang=()=>window.I18N&&I18N.lang==='en'?'en':'ko';
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
const btn=(cls,text,data)=>{const b=el('button','btn '+(cls||''),text);b.type='button';Object.assign(b.dataset,data||{});return b;};
const copyText=t=>window.desktop?window.desktop.copy(t):navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject();
const TERM=Object.fromEntries(D.terms.map(t=>[t.id,t]));
const KIND=()=>({text:L('글'),image:L('사진'),audio:L('소리'),video:L('영상'),speech:L('받아쓰기'),embed:L('임베딩'),tools:L('도구 호출'),thinking:L('추론 모드')});
const ARCH=()=>({dense:'dense',moe:'MoE',hybrid:L('하이브리드')});
const LIC=()=>({open:L('상업적 사용 자유'),conditions:L('조건부 상업적 사용'),limited:L('상업적 사용 제한')});
const FIT=()=>({gpu:L('그래픽 메모리에 다 들어갑니다'),split:L('일반 메모리와 나눠 실어 느리게 돌아갑니다'),no:L('이 PC로는 어렵습니다')});
const LEVEL=()=>({basic:L('기초'),deeper:L('심화')});
const VIEW=()=>({learn:L('모델 도감'),models:L('모델'),nodes:L('노드'),presence:L('위치'),evidence:L('기록'),motion:L('움직임'),camera:L('카메라'),rules:L('자동화'),projects:L('프로젝트'),space:L('공간')});
const VRAM=[4,6,8,12,16,24,32,48,80],RAM=[8,16,32,64,128],BITS=[4,8,16];

function st(){const c=Lab.cfg;if(!c.lab||typeof c.lab!=='object')c.lab={};
  if(!c.lab.pc||typeof c.lab.pc!=='object')c.lab.pc={};const p=c.lab.pc;
  if(!VRAM.includes(p.vram))p.vram=8;if(!RAM.includes(p.ram))p.ram=16;if(!BITS.includes(p.bits))p.bits=4;return p;}
let tab='models',open=null;

/** 이 PC의 Ollama에 이미 받은 모델인지. 태그에 ':'가 없으면 ':latest'와도 맞춥니다. */
function installed(tag){if(!tag||!window.Models||!Models.list)return false;const names=(Models.list()||[]).map(m=>m&&m.name).filter(Boolean);
  return tag.includes(':')?names.includes(tag):names.includes(tag)||names.includes(tag+':latest');}
const fitOf=(m,pc)=>{const e=Fit.estimate(m.params.total,pc.bits,m.ollama&&m.ollama.size);return{e,v:Fit.verdict(e.need,pc.vram,pc.ram)};};
const sizes=m=>{const p=m.params,out=[L`전체 ${p.total}B`];if(p.active)out.push(L`활성 ${p.active}B`);if(p.effective)out.push(L`실효 ${p.effective}B`);
  if(m.context)out.push(L`문맥 ${m.context>=1e6?(m.context/1e6)+'M':Math.round(m.context/1024)+'K'}`);return out.join(' · ');};
const tname=id=>{const t=TERM[id];return t?(lang()==='en'?t.en:t.ko):id;};
const chip=id=>{const b=el('button','lr-term',tname(id));b.type='button';b.dataset.term=id;return b;};

function filters(){const s=st();return{maker:($('#lr-maker')||{}).value||'',kind:($('#lr-kind')||{}).value||'',lic:($('#lr-lic')||{}).value||'',fits:!!($('#lr-fits')||{}).checked,pc:s};}

function card(m,pc){const lg=lang(),{e,v}=fitOf(m,pc),c=el('article','lr-card');c.id='lm-'+m.id;c.dataset.id=m.id;
  const h=el('div','lr-head');h.append(el('h3',null,m.name));
  if(m.ollama&&installed(m.ollama.tag))h.append(el('span','chip live',L('이 PC에 있음')));c.append(h);
  c.append(el('p','kv',`${D.makers[m.maker]||m.maker} · ${m.released}`));
  const meta=el('p','lr-meta');meta.append(el('span',null,sizes(m)),el('span',null,ARCH()[m.arch]),el('span','lic-'+m.license.class,LIC()[m.license.class]));c.append(meta);
  const k=el('p','lr-kinds');for(const x of m.kinds)k.append(el('span',null,KIND()[x]));c.append(k);
  const f=el('p','lr-fit fit-'+v);f.append(el('b',null,FIT()[v]),el('span',null,L`${pc.bits}비트 기준 약 ${e.need}GB 필요 (가중치 ${e.weights} + 여유 ${e.extra})`));c.append(f);
  c.append(el('p',null,m.summary[lg]));
  const more=btn('sm',open===m.id?L('접기'):L('자세히'),{more:m.id});more.setAttribute('aria-expanded',String(open===m.id));c.append(more);
  if(open===m.id){const d=el('div','lr-more');
    d.append(el('h4',null,L('이럴 때 좋습니다')));const ul=el('ul','pj-dots');for(const t of m.goodFor[lg])ul.append(el('li',null,t));d.append(ul);
    d.append(el('h4',null,L('눈여겨볼 점')),el('p',null,m.note[lg]));
    d.append(el('h4',null,L('돌리는 법')));
    if(m.ollama){const row=el('div','lr-cmd');row.append(el('code',null,'ollama run '+m.ollama.tag));row.append(btn('sm',L('복사'),{copy:'ollama run '+m.ollama.tag}));d.append(row);
      if(m.ollama.size){d.append(el('p','lr-note',L`받는 크기 ${m.ollama.size}GB`));
        if(m.ollama.size>fitOf(m,{...pc,bits:4}).e.weights*1.3)d.append(el('p','lr-note',L`기본 태그 파일(${m.ollama.size}GB)이 4비트 어림값(${fitOf(m,{...pc,bits:4}).e.weights}GB)보다 큽니다. 기본 태그가 더 정밀한 형식일 수 있으니 크기를 보고 고르세요.`));}}
    if(m.how)d.append(el('p',null,m.how[lg]));
    d.append(el('h4',null,L('관련 용어')));const tl=el('p','lr-terms');for(const id of m.terms)tl.append(chip(id));d.append(tl);
    if(m.projects.length){d.append(el('h4',null,L('쓰는 프로젝트')));const pl=el('p','lr-terms');
      for(const id of m.projects){const p=(window.PROJECTS||[]).find(x=>x.id===id);pl.append(btn('sm',p?p.title[lg]:id,{project:id}));}d.append(pl);}
    d.append(el('h4',null,L('출처')));const sl=el('p','lr-src');
    for(const u of m.sources){const a=el('a',null,new URL(u).hostname.replace(/^www\./,''));a.href=u;a.rel='noopener';sl.append(a);}
    if(m.license.url){const a=el('a',null,m.license.name);a.href=m.license.url;a.rel='noopener';sl.append(a);}else sl.append(el('span','kv',m.license.name));
    d.append(sl);c.append(d);}
  return c;}

function drawModels(){const grid=$('#lr-grid');if(!grid)return;const f=filters();grid.textContent='';let n=0;
  for(const m of D.models){if(f.maker&&m.maker!==f.maker)continue;if(f.kind&&!m.kinds.includes(f.kind))continue;if(f.lic&&m.license.class!==f.lic)continue;
    if(f.fits&&fitOf(m,f.pc).v==='no')continue;grid.append(card(m,f.pc));n++;}
  if(!n)grid.append(el('p','muted',L('조건에 맞는 모델이 없습니다. 거르기를 줄이거나 내 PC 값을 바꿔 보세요.')));
  $('#lr-count').textContent=L`${n}/${D.models.length}개`;}

function termCard(t){const lg=lang(),a=el('article','lr-tcard');a.id='lt-'+t.id;
  const h=el('h3');h.append(document.createTextNode(lg==='en'?t.en:t.ko));if(lg==='ko'){const s=el('span','lr-en',t.en);s.lang='en';h.append(' ',s);}
  h.append(' ',el('span','chip',LEVEL()[t.level]));a.append(h);
  a.append(el('p','lr-short',t.short[lg]),el('p',null,t.long[lg]));
  if(t.example)a.append(el('p','lr-note',L`예: ${t.example[lg]}`));
  if(t.compare){const p=el('p','lr-note');p.append(document.createTextNode(L('헷갈리는 짝')+' '),chip(t.compare.id),document.createTextNode(': '+t.compare[lg]));a.append(p);}
  if(t.related.length){const p=el('p','lr-terms');p.append(el('span','lr-note',L('함께 보기')));for(const id of t.related)p.append(chip(id));a.append(p);}
  const row=el('div','row');
  if(t.try){const[k,v]=Object.entries(t.try)[0];
    const label=k==='project'?((window.PROJECTS||[]).find(x=>x.id===v)||{title:{ko:v,en:v}}).title[lg]:k==='model'?(D.models.find(m=>m.id===v)||{name:v}).name:VIEW()[v]||v;
    row.append(btn('sm',L`해 보기: ${label}`,k==='project'?{project:v}:k==='model'?{model:v}:{view:v}));}
  if(t.more){const m=el('a','btn sm',L`더 읽기: ${t.more.title}`);m.href=t.more.url;m.rel='noopener';row.append(m);}
  if(row.childNodes.length)a.append(row);
  return a;}

function drawTerms(){const box=$('#lr-tlist');if(!box)return;box.textContent='';
  const q=(($('#lr-q')||{}).value||'').trim().toLowerCase(),cat=($('#lr-cat')||{}).value||'',lv=($('#lr-level')||{}).value||'';let n=0;
  for(const[c,name]of Object.entries(D.categories)){if(cat&&c!==cat)continue;
    const list=D.terms.filter(t=>t.cat===c&&(!lv||t.level===lv)&&(!q||[t.ko,t.en,t.short.ko,t.short.en].some(x=>x.toLowerCase().includes(q))));
    if(!list.length)continue;const g=el('section','lr-group');g.append(el('h3','lr-cat',name[lang()]));for(const t of list){g.append(termCard(t));n++;}box.append(g);}
  if(!n)box.append(el('p','muted',L('찾는 용어가 없습니다.')));}

function setTab(t){tab=t;for(const x of['models','terms']){const on=x===t;$('#lr-tab-'+x).setAttribute('aria-selected',String(on));$('#lr-tab-'+x).tabIndex=on?0:-1;$('#lr-'+x).hidden=!on;}
  if(t==='models')drawModels();else drawTerms();}

function fillSelects(){const s=st(),opt=(sel,list,fmt,val)=>{sel.textContent='';for(const v of list){const o=el('option',null,fmt(v));o.value=String(v);sel.append(o);}sel.value=String(val);};
  opt($('#lr-vram'),VRAM,v=>v+' GB',s.vram);opt($('#lr-ram'),RAM,v=>v+' GB',s.ram);opt($('#lr-bits'),BITS,v=>L`${v}비트`,s.bits);
  const mk=$('#lr-maker');mk.textContent='';mk.append(Object.assign(el('option',null,L('전체')),{value:''}));for(const[k,v]of Object.entries(D.makers))mk.append(Object.assign(el('option',null,v),{value:k}));
  const kd=$('#lr-kind');kd.textContent='';kd.append(Object.assign(el('option',null,L('전체')),{value:''}));for(const[k,v]of Object.entries(KIND()))kd.append(Object.assign(el('option',null,v),{value:k}));
  const lc=$('#lr-lic');lc.textContent='';lc.append(Object.assign(el('option',null,L('전체')),{value:''}));for(const[k,v]of Object.entries(LIC()))lc.append(Object.assign(el('option',null,v),{value:k}));
  const ct=$('#lr-cat');ct.textContent='';ct.append(Object.assign(el('option',null,L('모든 분류')),{value:''}));for(const[k,v]of Object.entries(D.categories))ct.append(Object.assign(el('option',null,v[lang()]),{value:k}));
  const lv=$('#lr-level');lv.textContent='';lv.append(Object.assign(el('option',null,L('모든 수준')),{value:''}));for(const[k,v]of Object.entries(LEVEL()))lv.append(Object.assign(el('option',null,v),{value:k}));
  $('#lr-checked').textContent=L`${D.checked}에 확인한 정보입니다. 모델은 빠르게 바뀌니 출처에서 최신 내용을 확인하세요.`;}

function flash(node){if(!node)return;node.classList.add('hit');node.scrollIntoView({block:'center'});const f=node.querySelector('h3');if(f){f.tabIndex=-1;f.focus({preventScroll:true});}setTimeout(()=>node.classList.remove('hit'),1600);}
/** 용어 하나를 엽니다. 프로젝트 화면, 도감 카드, 다른 용어에서 부릅니다. */
/* 다른 화면에서 오면 화면 전환(맨 위로 스크롤)이 끝난 뒤에 찾아가야 해서 한 박자 늦춥니다. */
function go(fn){if(location.hash!=='#learn'){location.hash='learn';setTimeout(fn,80);}else fn();}
function term(id){if(!TERM[id])return;for(const s of['#lr-q','#lr-cat','#lr-level'])$(s).value='';go(()=>{setTab('terms');flash($('#lt-'+id));});}
function model(id){if(!D.models.some(m=>m.id===id))return;for(const s of['#lr-maker','#lr-kind','#lr-lic'])$(s).value='';$('#lr-fits').checked=false;open=id;go(()=>{setTab('models');flash($('#lm-'+id));});}

function act(e){const b=e.target.closest('button,a');if(!b)return;
  if(b.dataset.term){term(b.dataset.term);return;}
  if(b.dataset.more){open=open===b.dataset.more?null:b.dataset.more;drawModels();const n=$('#lm-'+b.dataset.more+' [data-more]');if(n)n.focus();return;}
  if(b.dataset.copy){copyText(b.dataset.copy).then(()=>{b.textContent=L('복사했습니다');}).catch(()=>{});return;}
  if(b.dataset.project){if(window.Projects&&Projects.open)Projects.open(b.dataset.project);return;}
  if(b.dataset.model){model(b.dataset.model);return;}
  if(b.dataset.view){location.hash=b.dataset.view;}}

function wire(){fillSelects();
  $('#lr-tab-models').addEventListener('click',()=>setTab('models'));$('#lr-tab-terms').addEventListener('click',()=>setTab('terms'));
  $('#lr-tabs').addEventListener('keydown',e=>{if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;e.preventDefault();setTab(tab==='models'?'terms':'models');$('#lr-tab-'+tab).focus();});
  $('#lr-pc').addEventListener('change',e=>{const s=st();if(e.target.id==='lr-vram')s.vram=+e.target.value;if(e.target.id==='lr-ram')s.ram=+e.target.value;if(e.target.id==='lr-bits')s.bits=+e.target.value;Lab.save();drawModels();});
  $('#lr-q').addEventListener('input',drawTerms);$('#lr-cat').addEventListener('change',drawTerms);$('#lr-level').addEventListener('change',drawTerms);
  $('#v-learn').addEventListener('click',act);
  setTab('models');}
/** 언어가 바뀌거나 모델 목록을 새로 받으면 다시 그립니다. */
function draw(){if(!$('#lr-grid'))return;fillSelects();setTab(tab);}
/** 화면에 들어올 때마다 카드만 다시 그립니다(이 PC에 받은 모델 표시가 바뀌었을 수 있음). */
function refresh(){if(tab==='models')drawModels();}
return{wire,draw,refresh,term,model,act,installed,update(){}};
})();
