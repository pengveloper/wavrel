/* 시험 세트: bench/*.json의 질문 묶음을 위에서 고른 모델에 차례로 묻고, 세트에 적힌 단순한 규칙으로 채점합니다.
   규칙(들어가야 할 말, 숫자, JSON, 글자 수, 줄 수, 부른 도구)은 매번 같은 점수를 내고 왜 맞고 틀렸는지 보여 줄 수 있습니다.
   대신 표현이 다른 맞는 답을 놓칠 수 있어서, 결과를 열어 보고 사람이 채점을 바꿀 수 있습니다.
   도구 세트도 모델이 무엇을 부르려 했는지만 보고, 도구를 실제로 실행하지는 않습니다. */
window.Bench=(()=>{'use strict';
const $=s=>document.querySelector(s),D=window.desktop||null,SETS=window.BENCH||[];
const TOOLS=['set_led','read_room'],KEEP=8;
const lang=()=>window.I18N&&I18N.lang==='en'?'en':'ko';
const norm=s=>String(s==null?'':s).normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim();
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
const secs=ms=>ms==null?'-':(ms/1000).toFixed(ms<10000?1:0);
const cfg=()=>Models.cfg();

/* ---- 채점 ---- */
/** 답의 첫 숫자. 1,200 같은 천 단위 쉼표, 소수점, 음수를 읽습니다. 없으면 null. */
function firstNumber(s){const m=/-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?/.exec(String(s));return m?Number(m[0].replace(/,/g,'')):null;}
/** 답 속 JSON 객체 하나. 코드 블록 표시를 벗기고 첫 { 부터 마지막 } 까지를 읽습니다. */
function readJson(s){const t=String(s).replace(/```(?:json)?/gi,'').trim(),a=t.indexOf('{'),b=t.lastIndexOf('}');if(a<0||b<a)return null;
  try{const j=JSON.parse(t.slice(a,b+1));return j&&typeof j==='object'&&!Array.isArray(j)?j:null;}catch(e){return null;}}
const lines=s=>String(s).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
/* 도구 값 비교: 숫자는 값으로, 글자는 대소문자 없이. 색은 이름 대신 앱이 아는 #rrggbb로 불러도 맞습니다. */
function sameArg(want,got){if(got==null)return false;if(typeof want==='number')return Number(got)===want;
  const w=norm(want),g=norm(got),hex=window.Tools&&Tools.COLORS[w];return g===w||(!!hex&&g===hex);}

/** 규칙 하나로 답 하나를 봅니다. res는 {text, calls}. 돌려주는 값: {ok, why} (why는 화면에 보이는 짧은 이유). */
function checkOne(c,res,lg){const text=res.text||'',n=norm(text);
  switch(c.t){
    case'has':{const w=c.any[lg],hit=w.find(x=>n.includes(norm(x)));return hit?{ok:true,why:L`'${hit}' 들어감`}:{ok:false,why:L`${w.map(x=>"'"+x+"'").join(', ')} 중 어느 것도 없음`};}
    case'not':{const hit=c.words[lg].find(x=>n.includes(norm(x)));return hit?{ok:false,why:L`'${hit}'이(가) 들어가면 안 됨`}:{ok:true,why:L('빠져야 할 말이 없음')};}
    case'number':{const v=firstNumber(text),tol=c.tol||0;if(v==null)return{ok:false,why:L('숫자가 없음')};
      return Math.abs(v-c.value)<=tol+1e-9?{ok:true,why:L`${v} (정답 ${c.value})`}:{ok:false,why:L`${v}, 정답은 ${c.value}`};}
    case'json':{const j=readJson(text);if(!j)return{ok:false,why:L('JSON 객체로 읽을 수 없음')};const miss=c.keys.filter(k=>!(k in j));
      return miss.length?{ok:false,why:L`빠진 키: ${miss.join(', ')}`}:{ok:true,why:L('JSON이고 키가 모두 있음')};}
    case'max':{const lim=typeof c.chars==='number'?c.chars:c.chars[lg],len=Array.from(text.trim()).length;
      return len<=lim?{ok:true,why:L`${len}자 (${lim}자 이내)`}:{ok:false,why:L`${len}자, ${lim}자를 넘음`};}
    case'lines':{const k=lines(text).length;return k===c.n?{ok:true,why:L`${k}줄`}:{ok:false,why:L`${k}줄, ${c.n}줄이어야 함`};}
    case'no_number':return/\d/.test(text)?{ok:false,why:L('숫자를 지어냄')}:{ok:true,why:L('숫자를 지어내지 않음')};
    case'tool':{const call=(res.calls||[])[0];if(!call)return{ok:false,why:L`${c.name}을(를) 부르지 않음`};
      if(call.name!==c.name)return{ok:false,why:L`${call.name}을(를) 부름, ${c.name}이어야 함`};
      const bad=Object.entries(c.args||{}).filter(([k,v])=>!call.args||!sameArg(v,call.args[k]));
      return bad.length?{ok:false,why:L`값이 다름: ${bad.map(([k,v])=>k+' '+(call.args&&call.args[k]!=null?call.args[k]:'-')+' → '+v).join(', ')}`}:{ok:true,why:L`${c.name}을(를) 맞는 값으로 부름`};}
    case'no_tool':{const call=(res.calls||[])[0];return call?{ok:false,why:L`부를 필요 없는 ${call.name}을(를) 부름`}:{ok:true,why:L('도구를 부르지 않음')};}}
  return{ok:false,why:L('모르는 규칙')};}
/** 문제 하나: 규칙이 모두 맞아야 맞음. 모델 서버 오류는 틀림으로 칩니다. */
function score(item,res,lg=lang()){
  if(!res||!res.ok)return{pass:false,why:['✗ '+(res&&res.error&&window.Models?Models.errText(res.error):L('답을 받지 못함'))]};
  const r=item.checks.map(c=>checkOne(c,res,lg));return{pass:r.every(x=>x.ok),why:r.map(x=>(x.ok?'✓ ':'✗ ')+x.why)};}
const passed=it=>it.flip?!it.sc.pass:it.sc.pass;
const median=a=>{const v=a.filter(Number.isFinite).sort((x,y)=>x-y);if(!v.length)return null;const m=v.length>>1;return v.length%2?v[m]:(v[m-1]+v[m])/2;};
/** 모델 하나의 요약: 맞힘, 첫 글자까지(중앙값), 초당 토큰(중앙값), 걸린 시간(합). */
function sum(row,total){const ok=row.items.filter(i=>i.res&&i.res.ok);
  return{model:row.model,pass:row.items.filter(passed).length,done:row.items.length,total,
    firstMs:median(ok.map(i=>i.res.firstMs)),tps:median(ok.map(i=>i.res.tokensPerSec)),ms:ok.reduce((a,i)=>a+(i.res.ms||0),0),fixed:row.items.filter(i=>i.flip).length};}
const setOf=id=>SETS.find(s=>s.id===id)||null;
const titleOf=id=>{const s=setOf(id);return s?s.title[lang()]:id;};
/** 결과를 마크다운 표로: 이슈나 README에 붙여 넣기 좋게. */
function markdown(run){const rows=run.rows.map(r=>sum(r,run.total)),fixed=rows.reduce((a,r)=>a+r.fixed,0);
  const head=L`Wavrel 시험 세트: ${titleOf(run.set)}`+` (${run.lang}, ${new Date(run.t).toISOString().slice(0,16).replace('T',' ')} UTC)`;
  const out=['### '+head,'',`| ${L('모델')} | ${L('맞힘')} | ${L('첫 글자까지')} | ${L('초당 토큰')} | ${L('걸린 시간')} |`,'| --- | --- | --- | --- | --- |'];
  for(const r of rows)out.push(`| ${r.model} | ${r.pass}/${r.total} | ${L`${secs(r.firstMs)}초`} | ${r.tps==null?'-':r.tps} | ${L`${secs(r.ms)}초`} |`);
  out.push('',L('세트에 적힌 단순한 규칙으로 자동 채점했습니다.')+(fixed?' '+L`사람이 바꾼 채점 ${fixed}개.`:'')+(run.stopped?' '+L('중간에 멈춘 시험입니다.'):''));
  return out.join('\n');}

/* ---- 화면 ---- */
const st={busy:false,stop:false,run:null,open:null};
const current=()=>setOf($('#bn-set').value)||SETS[0]||null;
const picked=()=>cfg().pick.filter(p=>Models.list().some(m=>m.name===p));
function note(t){$('#bn-note').textContent=t;}
function termName(id){const t=window.LEARN&&LEARN.terms.find(x=>x.id===id);return t?t[lang()]:id;}
function drawSet(){const s=current(),about=$('#bn-about'),ol=$('#bn-items');about.innerHTML='';ol.innerHTML='';if(!s)return;const lg=lang();
  about.append(el('span',null,s.summary[lg]+' '));
  const links=el('span','bn-links');links.append(el('span','kv',L('개념')));
  for(const id of s.terms){const b=el('button','pj-link',termName(id));b.type='button';b.dataset.term=id;links.append(b);}
  if(s.project&&window.PROJECTS){const p=PROJECTS.find(x=>x.id===s.project);if(p){const b=el('button','pj-link',L`프로젝트: ${p.title[lg]}`);b.type='button';b.dataset.project=p.id;links.append(b);}}
  about.append(links);
  for(const it of s.items){const li=el('li');li.append(el('p',null,it.ask[lg]),el('p','kv',L`채점: ${it.checks.map(c=>rule(c,lg)).join(' · ')}`));
    if(it.example)li.append(el('p','kv',L`맞는 답의 예: ${it.example[lg].replace(/\n/g,' / ')}`));ol.append(li);}
  $('#bn-count').textContent=L`문제 ${s.items.length}개`+(s.tools?' · '+L('도구 호출'):'');}
/** 채점 규칙을 사람이 읽는 말로. */
function rule(c,lg){switch(c.t){
  case'has':return L`${c.any[lg].join(' / ')} 중 하나가 들어감`;case'not':return L`${c.words[lg].join(' / ')}이(가) 없음`;
  case'number':return c.tol?L`숫자 ${c.value} (±${c.tol})`:L`숫자 ${c.value}`;case'json':return L`JSON 키 ${c.keys.join(', ')}`;
  case'max':return L`${typeof c.chars==='number'?c.chars:c.chars[lg]}자 이내`;case'lines':return L`${c.n}줄`;case'no_number':return L('숫자를 지어내지 않음');
  case'tool':return c.args?L`${c.name}(${Object.entries(c.args).map(([k,v])=>k+': '+v).join(', ')}) 부르기`:L`${c.name} 부르기`;case'no_tool':return L('도구를 부르지 않음');}return c.t;}
function drawTable(){const tb=$('#bn-table tbody');tb.innerHTML='';const run=st.run;$('#bn-copy').disabled=!run||!run.rows.some(r=>r.items.length)||st.busy;
  if(!run){const tr=el('tr'),td=el('td','muted',D?L('세트를 고르고 시험을 누르면 모델마다 맞힌 수와 속도가 여기에 나옵니다.'):L('브라우저 데모에서는 모델을 돌리지 않습니다. 문제와 채점 규칙은 볼 수 있습니다.'));td.colSpan=5;tr.append(td);tb.append(tr);return;}
  for(const r of run.rows){const s=sum(r,run.total),tr=el('tr'),b=el('button','pj-link',r.model);b.type='button';b.dataset.model=r.model;b.setAttribute('aria-expanded',String(st.open===r.model));
    const td=el('td');td.append(b);
    tr.append(td,el('td','bn-pass',s.done?`${s.pass}/${s.total}`+(s.done<s.total?' '+L`(${s.done}개 물음)`:''):'-'),el('td',null,L`${secs(s.firstMs)}초`),el('td',null,s.tps==null?'-':String(s.tps)),el('td',null,L`${secs(s.ms)}초`));tb.append(tr);}}
function drawDetail(){const box=$('#bn-detail'),run=st.run,row=run&&run.rows.find(r=>r.model===st.open);box.hidden=!row;box.innerHTML='';if(!row)return;
  const set=setOf(run.set);box.append(el('h3',null,row.model));const ol=el('ol','bn-res');
  row.items.forEach((it,i)=>{const item=set.items.find(x=>x.id===it.id),li=el('li',passed(it)?'ok':'no'),h=el('div','bn-q');
    const chip=el('span','chip '+(passed(it)?'live':'bad'),passed(it)?L('맞음'):L('틀림'));
    h.append(chip,el('span',null,item.ask[run.lang]));if(it.flip)h.append(el('span','kv',L('사람이 바꿈')));
    const ans=it.res&&it.res.ok?(it.res.calls&&it.res.calls.length?it.res.calls.map(c=>c.name+'('+(c.args?Object.entries(c.args).map(([k,v])=>k+': '+v).join(', '):'?')+')').join(', ')+(it.res.text?' · ':''):'')+(it.res.text||''):'';
    const a=el('p','md-text',ans?Array.from(ans).slice(0,400).join(''):L('(빈 답)'));
    const why=el('p','kv',it.sc.why.join('  '));
    const b=el('button','btn sm',passed(it)?L('틀림으로 바꾸기'):L('맞음으로 바꾸기'));b.type='button';b.dataset.flip=String(i);
    li.append(h,a,why,b);ol.append(li);});
  box.append(ol);}
function drawHist(){const ol=$('#bn-hist'),h=cfg().bench||[];ol.innerHTML='';
  if(!h.length){ol.append(el('li','none',L('아직 기록이 없습니다.')));return;}
  for(const r of h){const li=el('li');li.append(el('time',null,new Date(r.t).toLocaleString(lang()==='en'?'en-GB':'ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})),
    el('span',null,titleOf(r.set)+' — '+r.rows.map(x=>`${x.model} ${x.pass}/${x.total}`).join(' · ')));ol.append(li);}}
function draw(){drawTable();drawDetail();drawHist();buttons();}
function buttons(){const n=picked().length;$('#bn-run').disabled=!D||st.busy||!n||!current();$('#bn-stop').hidden=!st.busy;$('#bn-set').disabled=st.busy;
  if(!st.busy&&D)note(n?L`고른 모델 ${n}개로 시험합니다. 모델마다 문제 ${current()?current().items.length:0}개를 차례로 묻습니다.`:L('위 목록에서 시험할 모델을 고르세요.'));}
/* 지난 시험은 요약만 남깁니다(답 전문은 남기지 않음). 최근 8번. */
function keep(){const run=st.run;if(!run||!run.rows.some(r=>r.items.length))return;const c=cfg();if(!Array.isArray(c.bench))c.bench=[];
  const entry={t:run.t,set:run.set,lang:run.lang,rows:run.rows.map(r=>{const s=sum(r,run.total);return{model:s.model,pass:s.pass,total:s.total,firstMs:s.firstMs,tps:s.tps,ms:s.ms};})};
  c.bench=[entry,...c.bench.filter(x=>x.t!==run.t)].slice(0,KEEP);Lab.save();}

/* ---- 시험 ---- */
function ask(set,item,model,lg){const q=(set.context?set.context[lg]+'\n\n':'')+item.ask[lg];
  if(set.tools){const msgs=[];if(set.system)msgs.push({role:'system',content:set.system[lg]});msgs.push({role:'user',content:q});return D.chat(model,msgs,{tools:TOOLS,maxTokens:set.maxTokens});}
  return D.ask(model,q,{system:set.system?set.system[lg]:'',maxTokens:set.maxTokens});}
async function run(){const set=current(),list=picked();if(!D||st.busy||!set||!list.length)return;const lg=lang();
  st.busy=true;st.stop=false;st.open=list[0];st.run={t:Lab.now(),set:set.id,lang:lg,total:set.items.length,rows:list.map(model=>({model,items:[]}))};draw();
  try{outer:for(const row of st.run.rows)for(const item of set.items){if(st.stop)break outer;
      note(L`${row.model}: ${row.items.length+1}/${set.items.length}번 묻는 중`);
      let res;try{res=await ask(set,item,row.model,lg);}catch(e){res={ok:false,error:'BAD_RESPONSE'};}
      row.items.push({id:item.id,res,sc:score(item,res,lg),flip:false});drawTable();if(st.open===row.model)drawDetail();}}
  finally{st.run.stopped=st.stop;st.busy=false;keep();draw();
    if(st.run.stopped)note(L('멈췄습니다. 그때까지의 결과입니다.'));else note(L('끝났습니다. 모델 이름을 누르면 문제마다 답과 채점 이유가 보입니다.'));}}
function flip(i){const row=st.run&&st.run.rows.find(r=>r.model===st.open),it=row&&row.items[i];if(!it||st.busy)return;it.flip=!it.flip;keep();draw();}
async function copy(){if(!st.run||!D)return;const r=await D.copy(markdown(st.run));note(r&&r.ok===false?L('복사하지 못했습니다.'):L('결과를 마크다운 표로 복사했습니다.'));}
function models(){if($('#bn-run'))buttons();}

function wire(){if(!$('#bn-panel'))return;const sel=$('#bn-set'),lg=lang();
  for(const s of SETS){const o=el('option',null,s.title[lg]);o.value=s.id;sel.append(o);}
  sel.value=setOf(cfg().bset)?cfg().bset:(SETS[0]?SETS[0].id:'');
  sel.addEventListener('change',()=>{cfg().bset=sel.value;Lab.save();drawSet();buttons();});
  $('#bn-run').addEventListener('click',run);
  $('#bn-stop').addEventListener('click',()=>{st.stop=true;note(L('지금 묻는 문제가 끝나면 멈춥니다.'));});
  $('#bn-copy').addEventListener('click',copy);
  $('#bn-table').addEventListener('click',e=>{const b=e.target.closest('button[data-model]');if(!b)return;st.open=st.open===b.dataset.model?null:b.dataset.model;drawTable();drawDetail();});
  $('#bn-detail').addEventListener('click',e=>{const b=e.target.closest('button[data-flip]');if(b)flip(+b.dataset.flip);});
  $('#bn-about').addEventListener('click',e=>{const t=e.target.closest('button[data-term]');if(t&&window.Learn){Learn.term(t.dataset.term);return;}
    const p=e.target.closest('button[data-project]');if(p&&window.Projects)Projects.open(p.dataset.project);});
  if(!D)note(L('브라우저 데모에서는 모델을 돌리지 않습니다. 데스크톱 앱에서 Ollama 모델로 해 보세요.'));
  drawSet();draw();}
return{wire,models,score,checkOne,firstNumber,readJson,median,sum,markdown,rule,SETS,state:()=>st};
})();
