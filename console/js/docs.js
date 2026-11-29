/* 내 문서에 묻기(RAG): 글을 조각으로 나누고, 임베딩 모델로 조각마다 뜻을 숫자 목록(벡터)으로 바꿔 둔 뒤,
   질문과 가장 가까운 조각 세 개를 찾아 대화 모델에게 그 조각만 보고 답하게 합니다. 답에는 근거 조각 번호가 붙습니다.
   글과 벡터는 이 창의 메모리에만 있고, 모델 서버(이 PC나 집 안 망) 밖으로 나가지 않습니다. */
window.Docs=(()=>{'use strict';
const $=s=>document.querySelector(s),D=window.desktop||null;
const SIZE=700,OVER=120,MAX_CHUNKS=300,BATCH=16,MAX_FILE=300_000;
const lang=()=>window.I18N&&I18N.lang==='en'?'en':'ko';
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};

/** 글을 문단 단위로 묶어 size자 안팎의 조각으로 나눕니다. 긴 문단은 over자씩 겹쳐 자릅니다. */
function chunk(text,size=SIZE,over=OVER){const paras=String(text||'').replace(/\r\n?/g,'\n').split(/\n\s*\n/).map(p=>p.replace(/\s+/g,' ').trim()).filter(Boolean),out=[];let cur='';
  const push=t=>{if(t&&out.length<MAX_CHUNKS)out.push(t);};
  for(const p of paras){if(p.length>size){push(cur);cur='';for(let i=0;i<p.length;i+=size-over)push(p.slice(i,i+size));continue;}
    if(cur&&cur.length+1+p.length>size){push(cur);cur=p;}else cur=cur?cur+' '+p:p;}
  push(cur);return out;}
function cosine(a,b){let d=0,x=0,y=0;const n=Math.min(a.length,b.length);for(let i=0;i<n;i++){d+=a[i]*b[i];x+=a[i]*a[i];y+=b[i]*b[i];}return x&&y?d/Math.sqrt(x*y):0;}
/** 질문 벡터와 가장 가까운 조각 k개. */
function top(q,index,k=3){return index.map((c,i)=>({i,s:cosine(q,c.v)})).sort((a,b)=>b.s-a.s).slice(0,k);}
const SYS={ko:'아래 자료 조각만 근거로 답한다. 쓴 조각의 번호를 문장 끝에 [1]처럼 붙인다. 자료에 없는 내용이면 "자료에 없습니다"라고만 답한다. 한국어로 다섯 문장 이내.',
  en:'Answer only from the passages below. End each sentence with the number of the passage it uses, like [1]. If the passages do not contain the answer, reply only "Not in the documents." In English, at most five sentences.'};
const Q={ko:'질문: ',en:'Question: '};
function prompt(question,hits,index){return hits.map((h,n)=>`[${n+1}] ${index[h.i].t}`).join('\n\n')+'\n\n'+Q[lang()]+question;}
/** 기본 자료: Wavrel의 프로젝트와 용어 사전(이 저장소의 글이라 바로 써 볼 수 있습니다). */
function builtIn(){const lg=lang(),docs=[];
  for(const p of window.PROJECTS||[]){const a=p.about||{};docs.push(`${p.title[lg]}. ${p.summary[lg]}`+(a.why?' '+a.why[lg]:'')+'\n\n'+p.steps.map(s=>s[lg]).join(' ')+'\n\n'+p.success[lg].join(' '));}
  for(const t of (window.LEARN&&LEARN.terms)||[])docs.push(`${lg==='en'?t.en:t.ko}: ${t.short[lg]} ${t.long[lg]}`);
  return docs;}

const st={index:[],busy:false,src:'',text:''};
function setNote(t){const n=$('#dq-note');if(n)n.textContent=t;}
function models(){if(!window.Models)return;const list=Models.list(),c=Models.cfg();
  const fill=(sel,pref)=>{if(!sel)return;const keep=sel.value||pref;sel.textContent='';for(const m of list){const o=el('option',null,m.name);o.value=m.name;sel.append(o);}
    sel.value=list.some(m=>m.name===keep)?keep:'';};
  fill($('#dq-embed'),c.emodel||(list.find(m=>/embed/i.test(m.name))||{}).name);fill($('#dq-model'),c.dmodel||c.gmodel);buttons();}
function buttons(){const ready=!!D&&!st.busy;$('#dq-build').disabled=!ready||!$('#dq-embed').value;$('#dq-go').disabled=!ready||!st.index.length||!$('#dq-model').value;}

async function build(){if(!D||st.busy)return;const model=$('#dq-embed').value;if(!model)return;
  const src=$('#dq-src').value,docs=src==='wavrel'?builtIn():[src==='paste'?$('#dq-text').value:st.text];
  const chunks=[];for(const d of docs)for(const t of chunk(d))if(chunks.length<MAX_CHUNKS)chunks.push(t);
  if(!chunks.length){setNote(L('나눌 글이 없습니다. 글을 붙여 넣거나 파일을 고르세요.'));return;}
  st.busy=true;buttons();st.index=[];const out=[];
  try{for(let i=0;i<chunks.length;i+=BATCH){setNote(L`색인 만드는 중 ${Math.min(i+BATCH,chunks.length)}/${chunks.length}`);
      const r=await D.embed(model,chunks.slice(i,i+BATCH));
      if(!r.ok){setNote(Models.errText(r.error,r.detail));return;}
      r.vectors.forEach((v,j)=>out.push({t:chunks[i+j],v}));}
    st.index=out;st.src=src;Models.cfg().emodel=model;Lab.save();setNote(L`조각 ${out.length}개를 색인했습니다. 이제 질문하세요.`);}
  finally{st.busy=false;buttons();}}

async function go(e){if(e)e.preventDefault();if(!D||st.busy||!st.index.length)return;const q=$('#dq-q').value.trim(),model=$('#dq-model').value;if(!q||!model)return;
  st.busy=true;buttons();const out=$('#dq-out');out.hidden=false;$('#dq-answer').textContent=L('찾는 중…');$('#dq-hits').textContent='';
  try{const qv=await D.embed($('#dq-embed').value,[q]);if(!qv.ok){$('#dq-answer').textContent=Models.errText(qv.error,qv.detail);return;}
    const hits=top(qv.vectors[0],st.index,3);
    const ol=$('#dq-hits');hits.forEach((h,n)=>{const li=el('li');li.append(el('b',null,`[${n+1}]`),el('span','kv',L`유사도 ${h.s.toFixed(2)}`),el('span',null,st.index[h.i].t.slice(0,260)+(st.index[h.i].t.length>260?'…':'')));ol.append(li);});
    $('#dq-answer').textContent=L('답하는 중…');
    const r=await D.ask(model,prompt(q,hits,st.index),{system:SYS[lang()],maxTokens:384});
    $('#dq-answer').textContent=r.ok?(r.text||L('(빈 답)')):Models.errText(r.error,r.detail);if(r.ok){Models.cfg().dmodel=model;Lab.save();}}
  finally{st.busy=false;buttons();}}

function wire(){if(!$('#dq-form'))return;
  $('#dq-src').addEventListener('change',e=>{const v=e.target.value;$('#dq-paste').hidden=v!=='paste';$('#dq-file-row').hidden=v!=='file';st.index=[];buttons();setNote('');});
  $('#dq-file').addEventListener('change',async e=>{const f=e.target.files&&e.target.files[0];st.text='';st.index=[];buttons();if(!f)return;
    if(f.size>MAX_FILE||!/\.(txt|md)$/i.test(f.name)){setNote(L('300KB 이하의 .txt나 .md 파일만 쓸 수 있습니다.'));e.target.value='';return;}
    st.text=await f.text();setNote(L`${f.name}을(를) 읽었습니다. 색인을 만드세요.`);});
  $('#dq-build').addEventListener('click',build);$('#dq-form').addEventListener('submit',go);
  for(const id of['#dq-embed','#dq-model'])$(id).addEventListener('change',buttons);
  if(!D){for(const id of['#dq-src','#dq-embed','#dq-model','#dq-q','#dq-file','#dq-text'])$(id).disabled=true;setNote(L('브라우저 데모에서는 모델을 돌리지 않습니다. 데스크톱 앱에서 Ollama 모델로 해 보세요.'));}
  models();}
return{wire,models,chunk,cosine,top,prompt,builtIn,SIZE};
})();
