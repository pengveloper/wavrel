/* 렌즈 앱: 로키드 안경 렌즈에 띄울 카드를 만들어 lab/out/hud로 보냅니다(docs/NOTIFY.md).
   휴대폰의 Wavrel Relay가 받아 Rokid의 480 × 380 초록 화면에 같은 배치로 그립니다.
   렌즈는 한 번에 앱 하나만 쓰고, 알림(lab/out/notify)은 카드 위에 잠깐 떴다가 카드를 돌려줍니다.
   카드는 바뀐 것이 있을 때만 보내고, 미리보기는 릴레이와 같은 글자와 순서로 그립니다. */
window.Lens=(()=>{'use strict';
const $=s=>document.querySelector(s),S=Lab.S,D=window.desktop||null;
const TOPIC='lab/out/hud',CAPTION='lab/in/caption',LOOK='lab/in/look',GLASS='lab/in/glass';
/* 릴레이(Hud.kt)와 같은 한도 */
const LIM={title:24,label:14,value:22,rows:5,body:240,lines:6,big:10,foot:40,name:12};
const two=x=>String(x).padStart(2,'0'),hm=t=>{const d=new Date(t);return two(d.getHours())+':'+two(d.getMinutes());},hms=t=>hm(t)+':'+two(new Date(t).getSeconds());
const mmss=s=>{s=Math.max(0,Math.ceil(s));return two(Math.floor(s/60))+':'+two(s%60);};
/* 한 줄로 다듬기: 줄바꿈과 제어 문자는 빈칸, 연속 빈칸은 하나, [n]글자까지 */
const cut=(s,n)=>{const a=Array.from(String(s==null?'':s).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/ {2,}/g,' ').trim());return a.slice(0,n).join('').trim();};
/* 여러 줄: 줄은 남기되 최대 6줄, 240자 */
function lines(s){const ls=String(s==null?'':s).replace(/\r\n/g,'\n').split('\n').map(x=>cut(x,LIM.body));
  while(ls.length&&!ls[0])ls.shift();while(ls.length&&!ls[ls.length-1])ls.pop();return Array.from(ls.slice(0,LIM.lines).join('\n')).slice(0,LIM.body).join('').trim();}
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
const source=()=>S.source==='live'?(S.simEver||S.simMixed?'broker_with_simulator':'broker'):S.source==='replay'?'replay':'built_in_simulator';
/* 값의 출처: 실측이 아니면 릴레이가 아랫줄에 붙이는 것과 같은 말을 미리보기에도 붙입니다. */
const SRC={broker_with_simulator:L('실측 + 시뮬레이터'),replay:L('기록 재생'),built_in_simulator:L('시뮬레이션 값'),local_model:L('PC 모델')};

function cfg(){const c=Lab.cfg;if(!c.lens||typeof c.lens!=='object')c.lens={};const l=c.lens;
  l.room=Object.assign({links:true,people:true,led:true,nodes:true},l.room||{});
  l.focus=Object.assign({min:25,label:''},l.focus||{});
  l.prompter=Object.assign({text:'',wpm:130,lines:4},l.prompter||{});
  l.captions=Object.assign({to:'',model:'',lines:3},l.captions||{});
  l.look=Object.assign({model:''},l.look||{});
  return l;}

/* ---- 카드: 릴레이가 받는 모양 그대로 다듬습니다 ---- */
let seq=0;
function norm(app,c){const o={v:1,id:'h'+Date.now().toString(36)+(seq++%1296).toString(36),app,card:c.card,label:cut(APPS[app]?APPS[app].label:app,LIM.name),title:cut(c.title,LIM.title),foot:cut(c.foot||'',LIM.foot),ttl:0,source:c.source||'broker'};
  if(c.card==='status')o.rows=(c.rows||[]).map(r=>[cut(r[0],LIM.label),cut(r[1],LIM.value)]).filter(r=>r[0]).slice(0,LIM.rows);
  if(c.card==='text')o.body=lines(c.body)||'…';
  if(c.card==='big'){o.value=cut(c.value,LIM.big)||'-';if(typeof c.bar==='number'&&isFinite(c.bar))o.bar=Math.round(Math.min(1,Math.max(0,c.bar))*1000)/1000;}
  return o;}
const sameCard=(a,b)=>!!a&&!!b&&JSON.stringify({...a,id:0})===JSON.stringify({...b,id:0});

/* ---- 앱 ---- */
const COLORS=[[L('빨강'),[255,59,48]],[L('초록'),[52,199,89]],[L('파랑'),[47,123,255]],[L('노랑'),[255,214,10]],[L('흰색'),[255,255,255]],[L('보라'),[175,82,222]],[L('주황'),[255,149,0]],[L('금색'),[236,185,85]],[L('하늘색'),[90,169,255]]];
function colorName(rgb){let best=COLORS[0],d=1e9;for(const c of COLORS){const e=c[1].reduce((a,v,i)=>a+(v-rgb[i])**2,0);if(e<d){d=e;best=c;}}return best[0];}
function roomCard(){const c=cfg().room,t=Lab.now(),rows=[],links=[...S.csi.values()].filter(n=>Lab.node(n.key));
  if(c.links){for(const n of links.slice(0,3))rows.push([Lab.node(n.key).alias,n.state==='motion'?L('움직임'):L('조용')]);if(!links.length)rows.push([L('링크'),L('기다리는 중')]);}
  if(c.people){const where=[...new Set((Lab.cfg.pinned||[]).map(id=>S.devs.get(id)).filter(d=>d&&d.room).map(d=>Lab.roomName(d.room)))];rows.push([L('고정한 기기'),where.length?where.join(', '):L('방 밖')]);}
  if(c.led)rows.push(['LED',S.led.color&&t<S.led.until?colorName(S.led.color):L('꺼짐')]);
  if(c.nodes){const live=links.filter(n=>t-n.ts<15000).length;rows.push([L('링크 상태'),links.length?L`${live}/${links.length} 응답`:L('없음')]);}
  if(!rows.length)rows.push([L('상태'),L('항목을 고르세요')]);
  const hot=links.some(n=>n.state==='motion');
  return{card:'status',title:hot?L('움직임이 있습니다'):links.length?L('집이 조용합니다'):L('보드를 기다리는 중'),rows,foot:L`링크 ${links.length}개 · 기기 ${S.devs.size}개`,source:source()};}

const focus={run:false,end:0,left:0,total:0,done:false};
function focusCard(){const c=cfg().focus,t=Lab.now();
  if(focus.run&&t>=focus.end){focus.run=false;focus.left=0;focus.done=true;Lab.note('lens','info',L('집중 시간이 끝났습니다'),c.label||L`${focus.total/60}분 집중`,{ttl:10,source:'broker'});drawPanel();}
  const left=focus.run?(focus.end-t)/1000:focus.left||(focus.done?0:c.min*60),total=focus.total||c.min*60;
  return{card:'big',title:cut(c.label,LIM.title)||L('집중'),value:mmss(left),bar:total?left/total:0,
    foot:focus.run?L`${hm(focus.end)}에 끝 · ${Math.round(total/60)}분`:focus.done?L('끝났습니다'):L('멈춤'),source:'broker'};}
function focusGo(){const c=cfg().focus,t=Lab.now();if(focus.run){focus.left=(focus.end-t)/1000;focus.run=false;}
  else{if(!focus.left||focus.done){focus.total=Math.round(c.min*60);focus.left=focus.total;focus.done=false;}focus.end=t+focus.left*1000;focus.run=true;}tick(true);drawPanel();}
function focusReset(){Object.assign(focus,{run:false,end:0,left:0,total:0,done:false});tick(true);drawPanel();}

/* 프롬프터: 대본을 렌즈 한 줄 폭(한국어 약 20자, 영어 약 32자)으로 나눈 뒤, 말하는 속도에 맞춰 올립니다. */
const pr={run:false,i:0,at:0,chunks:[],src:''};
function chunk(text){const width=I18N.lang==='en'?32:20,out=[];
  for(const raw of String(text||'').replace(/\r\n/g,'\n').split('\n')){const line=cut(raw,2000);if(!line)continue;let cur='';
    for(const w of line.split(' ')){const next=cur?cur+' '+w:w;if(Array.from(next).length<=width){cur=next;continue;}if(cur)out.push(cur);
      let rest=Array.from(w);while(rest.length>width){out.push(rest.slice(0,width).join(''));rest=rest.slice(width);}cur=rest.join('');}
    if(cur)out.push(cur);}
  return out;}
function prSync(){const t=cfg().prompter.text;if(t!==pr.src){pr.src=t;pr.chunks=chunk(t);pr.i=Math.min(pr.i,Math.max(0,pr.chunks.length-1));}}
const prSecs=s=>Math.max(1.2,(String(s).split(' ').filter(Boolean).length||1)/Math.max(40,cfg().prompter.wpm)*60);
function prompterCard(){prSync();const c=cfg().prompter,n=pr.chunks.length,t=Lab.now();
  if(pr.run&&n){while(pr.i<n-1&&t-pr.at>=prSecs(pr.chunks[pr.i])*1000){pr.at+=prSecs(pr.chunks[pr.i])*1000;pr.i++;}if(pr.i>=n-1&&t-pr.at>=prSecs(pr.chunks[pr.i])*1000){pr.run=false;drawPanel();}}
  if(!n)return{card:'text',title:L('프롬프터'),body:L('PC의 안경 화면에 대본을 붙여 넣으세요.'),foot:L('대본 없음')};
  return{card:'text',title:L`발표 ${pr.i+1}/${n}`,body:pr.chunks.slice(pr.i,pr.i+Math.min(LIM.lines,Math.max(2,c.lines))).join('\n'),foot:pr.run?L`${c.wpm}단어/분`:L('멈춤'),source:'broker'};}
function prMove(d){prSync();pr.i=Math.max(0,Math.min(pr.chunks.length-1,pr.i+d));pr.at=Lab.now();tick(true);drawPanel();}
function prGo(){prSync();if(!pr.chunks.length)return;if(!pr.run&&pr.i>=pr.chunks.length-1)pr.i=0;pr.run=!pr.run;pr.at=Lab.now();tick(true);drawPanel();}

/* PC에 묻기: 휴대폰에서 말로 했거나 여기서 쓴 질문과 모델의 답을 렌즈에 남겨 둡니다. 답하는 모델은 모델 화면에서 고릅니다. */
function answersCard(){const a=S.notes.find(n=>n.kind==='answer');
  if(!a)return{card:'text',title:L('PC에 묻기'),body:L('휴대폰 Relay의 "PC에 말로 묻기"나 이 화면의 질문 칸으로 물어보세요.'),foot:L('아직 질문 없음')};
  return{card:'text',title:a.title,body:a.body,foot:a.model?a.model:L('PC 모델'),source:'local_model'};}

/* 자막·번역: 휴대폰 Relay가 들은 말(lab/in/caption)을 띄우고, 번역을 켜면 다 끝난 문장만 모델로 옮겨 적습니다. */
const cap={lines:[],partial:'',busy:0,last:0,warned:0};
const TO={en:'English',ko:'Korean',ja:'Japanese',zh:'Chinese'},TO_NAME={en:L('영어'),ko:L('한국어'),ja:L('일본어'),zh:L('중국어')};
const TR_SYS=to=>`Translate the user's sentence into ${TO[to]}. Reply with the translation only, in one line, no quotes or notes.`;
function captionsCard(){const c=cfg().captions,n=Math.min(4,Math.max(1,c.lines)),body=[];
  for(const l of cap.lines.slice(-n)){body.push(l.text);if(c.to&&l.tr)body.push('→ '+l.tr);}
  if(cap.partial)body.push(cap.partial+' …');
  const tail=body.slice(-LIM.lines);
  return{card:'text',title:c.to?L`자막 · ${TO_NAME[c.to]}`:L('자막'),body:tail.length?tail.join('\n'):L('휴대폰 Relay에서 자막을 켜고 말해 보세요.'),
    foot:c.to?(c.model||L('번역 모델을 고르세요')):L('휴대폰 마이크'),source:c.to&&cap.lines.some(l=>l.tr)?'local_model':'broker'};}
async function onCaption(j){const c=cfg().captions,text=cut(j.text,200);if(!text)return;
  if(!j.final){cap.partial=text;tick();return;}
  cap.partial='';const line={text,tr:''};cap.lines.push(line);if(cap.lines.length>20)cap.lines.shift();tick();drawPanel();
  if(!c.to||!c.model||!D||cap.busy>=2)return;cap.busy++;
  try{const r=await D.ask(c.model,text,{system:TR_SYS(c.to),maxTokens:120});if(r&&r.ok)line.tr=cut(r.text,200);}finally{cap.busy--;}tick();drawPanel();}

/* 보고 묻기: 휴대폰 Relay가 안경 카메라로 찍은 사진과 질문(lab/in/look)을 사진 읽는 모델에 보내고, 답을 렌즈에 띄웁니다. */
const look={q:'',img:'',answer:'',err:'',busy:false,at:0,last:0};
const ASK_DEFAULT={ko:'앞에 뭐가 보여?',en:'What is in front of me?'};
const SEE_SYS={ko:'너는 스마트 안경 렌즈에 뜨는 짧은 답을 쓴다. 사진은 안경 카메라가 방금 찍은 것이다. 사진에서 보이는 것만, 한국어로 80자 이내 한두 문장으로 답한다. 마크다운과 이모지는 쓰지 않는다.',
  en:'You write short answers shown on a smart-glasses lens. The picture was just taken by the glasses camera. Say only what it shows, in English, at most 80 characters, one or two sentences. No markdown or emoji.'};
function lookCard(){if(look.busy)return{card:'text',title:cut(look.q,LIM.title)||L('보고 묻기'),body:L('사진을 읽는 중…'),foot:cfg().look.model||'',source:'local_model'};
  if(!look.q)return{card:'text',title:L('보고 묻기'),body:L('휴대폰 Relay에서 "안경 카메라로 묻기"를 누르고 질문하세요.'),foot:cfg().look.model||L('사진 읽는 모델을 고르세요')};
  return{card:'text',title:cut(look.q,LIM.title),body:look.err||look.answer||'…',foot:cfg().look.model,source:'local_model'};}
async function onLook(j){const c=cfg().look,t=Lab.now();
  if(look.busy||t-look.last<3000)return;
  const img=typeof j.image==='string'&&j.image.length<=62000&&/^\/9j\//.test(j.image)&&/^[A-Za-z0-9+/]+={0,2}$/.test(j.image)?j.image:'';
  const lang=j.lang==='en'?'en':'ko',q=cut(j.text,120)||ASK_DEFAULT[lang];
  if(!img)return;look.last=t;look.q=q;look.img='data:image/jpeg;base64,'+img;look.answer='';look.err='';
  if(!D||!c.model){look.err=L('PC의 안경 화면에서 사진 읽는 모델을 고르세요.');tick();drawPanel();return;}
  look.busy=true;tick();drawPanel();
  try{const r=await D.see(c.model,q,img,{system:SEE_SYS[lang],maxTokens:96});
    if(r&&r.ok&&cut(r.text,200))look.answer=cut(r.text,90);else look.err=r&&!r.ok&&window.Models?Models.errText(r.error):L('모델이 빈 답을 냈습니다.');}
  finally{look.busy=false;look.at=Lab.now();}
  tick(true);drawPanel();}

const APPS={
  room:{name:L('방 상황판'),label:L('방 상황'),about:L('링크의 움직임, 고정한 기기가 있는 방, LED, 링크 상태를 한 장에 띄웁니다. 바뀐 것이 있을 때만 보냅니다.'),build:roomCard,
    icon:'<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/>'},
  focus:{name:L('집중 타이머'),label:L('집중'),about:L('남은 시간을 크게 띄우고 막대가 줄어듭니다. 끝나면 알림을 보냅니다.'),build:focusCard,
    icon:'<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>'},
  prompter:{name:L('프롬프터'),label:L('프롬프터'),about:L('대본을 정한 속도로 한 줄씩 올립니다. 발표나 영상 촬영 때 앞을 보며 읽습니다.'),build:prompterCard,
    icon:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'},
  answers:{name:L('PC에 묻기'),label:L('답'),about:L('휴대폰에서 말로 했거나 여기서 쓴 질문과 PC 모델의 답을 렌즈에 남겨 둡니다.'),build:answersCard,
    icon:'<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M9 9.5a3 3 0 1 1 3.5 3V14M12 16.5h.01"/>'},
  captions:{name:L('자막·번역'),label:L('자막'),about:L('휴대폰이 들은 말을 자막으로 띄우고, 번역을 켜면 고른 모델이 옮겨 적은 줄을 함께 띄웁니다.'),build:captionsCard,
    icon:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 13h4M13 13h4M7 16h7"/>'},
  look:{name:L('보고 묻기'),label:L('보고 묻기'),about:L('안경 카메라로 찍은 사진과 질문을 사진 읽는 모델에 보내고, 답을 렌즈에 띄웁니다.'),build:lookCard,
    icon:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'}};
const ORDER=['room','focus','prompter','answers','captions','look'];

/* ---- 보내기와 미리보기 ---- */
const st={app:null,sent:null,sentAt:0,trail:0,overlay:null,seenNote:'',bootAt:0};
function publish(o){Lab.publish(TOPIC,JSON.stringify(o));}
/* force: 같은 카드라도 바로 다시 보냅니다(앱을 막 켰을 때). 같은 카드는 보내지 않고, 1초에 두 번까지만 보냅니다. */
function tick(force){if(!st.app)return;if(ck.id&&!force){draw();return;} // 연결 점검 카드가 떠 있는 동안은 앱 카드를 보내지 않습니다
  const a=APPS[st.app];let card;try{card=norm(st.app,a.build());}catch(e){return;}
  if(!force&&sameCard(card,st.sent)){draw();return;}
  const t=Date.now(),wait=st.sentAt+500-t;
  if(!force&&wait>0){if(!st.trail)st.trail=setTimeout(()=>{st.trail=0;tick();},wait);draw(card);return;}
  st.sent=card;st.sentAt=t;publish(card);draw();}
function start(id){if(!APPS[id])return;ck.id=null;ck.card=null;if(st.app&&st.app!==id)publish({v:1,id:'h'+Date.now().toString(36),app:st.app,card:'clear'});
  st.app=id;st.sent=null;st.bootAt=Date.now();cfg().app=id;Lab.save();tick(true);drawCards();drawPanel();}
function stop(){if(!st.app)return;publish({v:1,id:'h'+Date.now().toString(36),app:st.app,card:'clear'});st.app=null;st.sent=null;cfg().app='';Lab.save();draw();drawCards();drawPanel();}

/* 렌즈에 지금 보이는 것: 알림이 떠 있으면 알림, 아니면 앱 카드. 릴레이(Relay.kt)와 같은 순서입니다. */
function current(){const t=Lab.now(),n=S.notes[0];
  if(n&&n.id!==st.seenNote){st.seenNote=n.id;if(t-n.ts<n.ttl*1000)st.overlay={until:n.ts+n.ttl*1000,card:{v:1,app:'alert',card:'alert',urgent:n.level==='alert',title:n.title,body:n.body,
    foot:[n.source&&n.source!=='broker'?SRC[n.source]||'':'',hm(n.ts)].filter(Boolean).join(' · '),source:n.source}};}
  if(st.overlay&&t<st.overlay.until)return st.overlay.card;st.overlay=null;
  if(ck.card)return ck.card;
  return st.app?st.sent:null;}
function head(c){const label=c.app==='alert'?(c.urgent?L('주의'):L('알림')):(c.label||c.app);return(c.urgent?'▲ ':'◆ ')+[I18N.lang==='en'?label.toUpperCase():label,hm(Lab.now())].join(' · ');}
const BAR=v=>{const on=Math.round(Math.min(1,Math.max(0,v))*20);return'■'.repeat(on)+'□'.repeat(20-on);};
let drawn='';
function draw(preview){const lens=$('#ln-lens');if(!lens)return;const c=preview||current();
  const key=c?JSON.stringify({...c,id:0})+head(c):'none';if(key===drawn)return;drawn=key;lens.innerHTML='';
  lens.classList.toggle('idle',!c);
  if(!c){lens.append(el('p','ln-idle-t',L('렌즈가 비어 있습니다')),el('p','ln-idle-b',L('오른쪽에서 렌즈 앱을 켜면 휴대폰 Relay를 거쳐 안경에 이 화면이 뜹니다.')));$('#ln-hud').setAttribute('aria-label',L('렌즈 미리보기: 비어 있음'));return;}
  /* 릴레이(HudLayout.screen)와 같은 다섯 줄: 상태 줄은 "이름 · 값", 큰 값은 본문 자리에 크게, 막대는 아랫줄 맨 앞 */
  const foot=[c.card==='big'&&typeof c.bar==='number'?BAR(c.bar):'',c.foot,c.source&&c.app!=='alert'&&c.source!=='broker'&&c.source!=='local_model'?SRC[c.source]:''].filter(Boolean).join(' · ');
  lens.append(el('p','ln-head'+(c.urgent?' hot':''),head(c)),el('i','ln-rule'),el('p','ln-title',c.title));
  if(c.card==='big')lens.append(el('p','ln-big',c.value));
  else lens.append(el('p','ln-body',c.card==='status'?c.rows.map(r=>r[0]?r[0]+' · '+r[1]:r[1]).join('\n'):c.body));
  lens.append(el('i','ln-rule'),el('p','ln-foot',foot));
  if(Date.now()-st.bootAt<900){lens.classList.remove('ln-boot');void lens.offsetWidth;lens.classList.add('ln-boot');}
  $('#ln-hud').setAttribute('aria-label',L('렌즈 미리보기')+': '+[c.title,c.value,c.body,...(c.rows||[]).map(r=>r.join(' '))].filter(Boolean).join('. '));}

/* ---- 오른쪽: 앱 카드와 설정 ---- */
function drawCards(){const box=$('#ln-cards');if(!box)return;box.innerHTML='';
  for(const id of ORDER){const a=APPS[id],b=el('button','ln-app'+(st.app===id?' on':''));b.type='button';b.dataset.app=id;b.setAttribute('aria-pressed',String(st.app===id));
    b.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true">${a.icon}</svg>`;const tx=el('span','ln-app-t');tx.append(el('b',null,a.name),el('span',null,a.about));b.append(tx);
    if(st.app===id)b.append(el('span','chip live',L('렌즈에 표시 중')));box.append(b);}
  $('#ln-status').textContent=st.app?L`${APPS[st.app].name}이(가) 렌즈를 쓰고 있습니다. 카드는 lab/out/hud로 나갑니다.`:L('렌즈 앱이 꺼져 있습니다. 알림은 계속 렌즈에 뜹니다.');}
function models(sel,vision,val){const s=$(sel);if(!s)return;const list=window.Models?Models.list():[];s.innerHTML='';
  const none=el('option',null,list.length?L('모델 고르기'):L('설치된 모델 없음'));none.value='';s.append(none);
  for(const m of list.filter(m=>!vision||m.vision)){const o=el('option',null,m.name);o.value=m.name;s.append(o);}s.value=list.some(m=>m.name===val)?val:'';}
function drawPanel(){const p=$('#ln-panel');if(!p)return;const id=st.app||'';p.hidden=!id;for(const s of document.querySelectorAll('.ln-set'))s.hidden=s.dataset.app!==id;if(!id)return;
  $('#ln-pname').textContent=APPS[id].name;const c=cfg();
  if(id==='room')for(const k of['links','people','led','nodes'])$('#ln-room-'+k).checked=!!c.room[k];
  if(id==='focus'){$('#ln-f-min').value=c.focus.min;$('#ln-f-label').value=c.focus.label;$('#ln-f-go').textContent=focus.run?L('멈추기'):focus.left&&!focus.done?L('이어서'):L('시작');}
  if(id==='prompter'){prSync();if(document.activeElement!==$('#ln-p-text'))$('#ln-p-text').value=c.prompter.text;$('#ln-p-wpm').value=c.prompter.wpm;$('#ln-p-lines').value=c.prompter.lines;
    $('#ln-p-go').textContent=pr.run?L('멈추기'):L('시작');$('#ln-p-pos').textContent=pr.chunks.length?L`${pr.i+1}/${pr.chunks.length}줄 · 스페이스: 시작·멈춤, ←→: 한 줄`:L('대본을 넣으면 렌즈 폭에 맞춰 줄을 나눕니다.');}
  if(id==='answers'){const g=window.Models?Models.cfg():{};$('#ln-a-note').textContent=g.glass&&g.gmodel?L`답하는 모델: ${g.gmodel}`:L('모델 화면에서 "휴대폰·안경 질문에 답하기"를 켜고 모델을 고르세요.');}
  if(id==='captions'){$('#ln-c-to').value=c.captions.to;models('#ln-c-model',false,c.captions.model);$('#ln-c-lines').value=c.captions.lines;
    const ol=$('#ln-c-log');ol.innerHTML='';for(const l of cap.lines.slice(-8).reverse()){const li=el('li');li.append(el('span',null,l.text));if(l.tr)li.append(el('span','kv','→ '+l.tr));ol.append(li);}
    if(!cap.lines.length)ol.append(el('li','muted',L('아직 들은 말이 없습니다.')));}
  if(id==='look'){models('#ln-l-model',true,c.look.model);const img=$('#ln-l-img');img.hidden=!look.img;if(look.img)img.src=look.img;
    $('#ln-l-out').textContent=look.q?(look.q+' → '+(look.busy?L('읽는 중…'):look.err||look.answer)):L('아직 찍은 사진이 없습니다.');}}

/* ---- 안경 상태: 휴대폰 Relay가 lab/in/glass로 30초마다, 바뀔 때는 바로 알려 줍니다 ---- */
const STATES={on:L('연결됨'),off:L('연결 안 됨'),connecting:L('연결 중'),paused:L('Rokid 비서가 렌즈 사용 중'),none:L('허용 전'),need_approval:L('허용 다시 필요'),no_app:L('Rokid 앱 없음'),old_app:L('Rokid 앱 업데이트 필요'),failed:L('연결 실패'),unsupported:L('지원하지 않는 Rokid 앱')};
const HOSTS={'hi-rokid':'Hi Rokid','rokid-ai':'Rokid AI'};
const STALE=75000;
const gl={s:null,at:0};
/* 점검이 렌즈에 닿지 못했을 때 할 일 */
const WHY={no_app:L('휴대폰에 Hi Rokid 앱이 없습니다. 설치하고 안경을 연결하세요.'),old_app:L('휴대폰의 Rokid 앱이 오래됐습니다. 1.11.0 이상으로 업데이트하세요.'),none:L('Relay 설정에서 Hi Rokid 허용을 먼저 하세요.'),need_approval:L('Relay 설정에서 Hi Rokid에 다시 물어 허용하세요.'),
  off:L('안경이 연결되어 있지 않습니다. Relay 설정에서 다시 연결을 누르세요.'),connecting:L('안경에 연결하는 중입니다. 잠시 뒤 다시 점검하세요.'),failed:L('안경 연결이 실패했습니다. Relay 설정에서 다시 연결을 누르세요.'),
  paused:L('Rokid 비서가 렌즈를 쓰는 중입니다. 비서를 닫고 다시 점검하세요.'),unsupported:L('Relay가 이 Rokid 앱과 맞지 않습니다. Relay 설정의 진단 정보 복사로 원인을 확인하세요.'),
  on:L('안경은 연결돼 있지만 카드를 받지 않았습니다. Relay 설정의 진단 정보 복사로 원인을 확인하세요.')};
function glassIn(j){const t=Lab.now(),state=typeof j.state==='string'&&STATES[j.state]?j.state:null;if(!state)return;
  const g={state,app:HOSTS[j.app]?j.app:null,battery:Number.isInteger(j.battery)&&j.battery>=0&&j.battery<=100?j.battery:null,wearing:typeof j.wearing==='boolean'?j.wearing:null,
    shown:typeof j.shown==='string'&&/^[\w-]{1,40}$/.test(j.shown)?j.shown:null,ok:j.ok===true,hud:j.hud===true};
  gl.s=g;gl.at=t;
  if(ck.id&&!ck.res&&g.shown===ck.id)ck.res=g.ok?{ok:true,ms:t-ck.t0}:{ok:false,why:WHY[g.state]||WHY.on};
  drawGlass();}
const stale=()=>!gl.s||Lab.now()-gl.at>STALE;
/* 연결 점검: 렌즈에 시험 카드를 띄우고, Relay가 그 카드를 안경에 띄웠다고 알려 올 때까지 잽니다. 12초 뒤 원래 카드로 돌아갑니다. */
const ck={id:null,t0:0,card:null,res:null,back:0};
function check(){const t=Lab.now(),card=norm('check',{card:'status',title:L('연결 점검'),rows:[[L('PC에서 보냄'),hms(t)],[L('렌즈 앱'),st.app?APPS[st.app].name:L('없음')]],foot:L('이 카드가 보이면 연결됩니다'),source:'broker'});
  card.label=cut(L('점검'),LIM.name);card.ttl=20;Object.assign(ck,{id:card.id,t0:t,card,res:null,back:t+12000});st.bootAt=t;publish(card);draw();drawGlass();}
function checkStep(){if(!ck.id)return;const t=Lab.now();
  if(!ck.res&&t-ck.t0>8000)ck.res={ok:false,why:stale()?L('휴대폰 Relay가 답하지 않습니다. Relay가 켜져 있고 PC 허브에 연결됐는지 보세요.'):WHY[gl.s.state]||WHY.on};
  if(t>=ck.back){ck.id=null;ck.card=null;if(st.app)tick(true);else publish({v:1,id:'h'+t.toString(36),app:'check',card:'clear'});draw();}
  drawGlass();}
let glassDrawn='';
function drawGlass(){const box=$('#ln-glass');if(!box)return;const g=gl.s,t=Lab.now();let tone,top,sub;
  if(!g){tone='idle';top=L('휴대폰 Relay를 기다리는 중');sub=window.Desk&&Desk.pair?L('휴대폰 연결을 눌러 QR을 휴대폰 카메라로 찍으면 Relay가 이 PC에 붙습니다.'):L('Relay 0.10.1 이상이 PC 허브에 연결되면 안경 상태가 여기에 보입니다.');}
  else if(stale()){tone='bad';top=L('휴대폰 Relay 소식이 끊겼습니다');sub=L`마지막 소식 ${hm(gl.at)} · 안경 ${STATES[g.state]}`;}
  else{tone=g.state==='on'?'ok':g.state==='connecting'||g.state==='paused'?'busy':'bad';
    top=[L`안경 ${STATES[g.state]}`,g.app?HOSTS[g.app]:'',g.battery!=null?L`배터리 ${g.battery}%`:'',g.wearing==null?'':g.wearing?L('착용 중'):L('벗어 둠')].filter(Boolean).join(' · ');
    const why=WHY[g.state]||'',on=g.state==='on';
    if(ck.card&&g.shown===ck.card.id)sub=g.ok?L('점검 카드가 렌즈에 떠 있습니다.'):on?L('점검 카드가 렌즈에 닿지 않았습니다.'):why;
    else if(st.sent&&g.shown===st.sent.id)sub=g.ok?L('지금 카드가 렌즈에 떠 있습니다.'):on?L('지금 카드가 렌즈에 닿지 않았습니다.'):why;
    else if(st.app&&!g.hud)sub=L('Relay가 아직 렌즈 카드를 받지 못했습니다.');
    else if(st.app)sub=on?L('렌즈에 알림 같은 다른 카드가 떠 있습니다. 끝나면 렌즈 앱 카드로 돌아옵니다.'):why;
    else sub=on?L('렌즈 앱을 켜거나 연결 점검을 누르세요.'):why;}
  const fast=ck.res&&ck.res.ok&&ck.res.ms<1000;
  const out=ck.res?(ck.res.ok?(fast?L('1초 안에 렌즈까지 닿았습니다. 안경에 연결 점검 카드가 보이면 됩니다.'):L`렌즈까지 ${(ck.res.ms/1000).toFixed(1)}초 걸렸습니다. 안경에 연결 점검 카드가 보이면 됩니다.`):ck.res.why):ck.id?L('점검 카드를 보냈습니다. Relay의 답을 기다리는 중…'):'';
  /* 휴대폰 소식이 없으면 점검 대신 연결 QR로 이끕니다(데스크톱 앱에서만). */
  const pairable=!!(window.Desk&&Desk.pair)&&(!g||stale())&&!ck.id;
  const key=[tone,top,sub,out,!!ck.id,pairable].join('|');if(key===glassDrawn)return;glassDrawn=key;
  $('#ln-pair').hidden=!pairable;$('#ln-check').hidden=!g&&!ck.id;
  box.dataset.tone=tone;$('#ln-glass-t').textContent=top;$('#ln-glass-b').textContent=sub;
  const o=$('#ln-check-out');o.textContent=out;o.dataset.tone=ck.res?(ck.res.ok?'ok':'bad'):'';$('#ln-check').disabled=!!ck.id&&!ck.res;}

/* ---- 들어오는 것: 자막과 사진 ---- */
let lastCap=0,lastLookIn=0;
function inbound(topic,text,src,retained){if(src!=='live'||retained||(topic!==CAPTION&&topic!==LOOK&&topic!==GLASS))return;
  let j;try{j=JSON.parse(text);}catch(e){return;}
  if(topic===GLASS){if(j&&j.v===1)glassIn(j);return;}if(!j||j.v!==1||typeof j.text!=='string'&&topic===CAPTION)return;const t=Lab.now();
  if(topic===CAPTION){if(st.app!=='captions'){if(t-cap.warned>30000){cap.warned=t;Lab.note('lens','info',L('자막을 띄우려면'),L('PC의 안경 화면에서 자막·번역을 켜세요.'),{ttl:8,source:'broker'});}return;}
    if(t-lastCap<150&&!j.final)return;lastCap=t;onCaption(j);return;}
  if(st.app!=='look'){if(t-lastLookIn>10000){lastLookIn=t;Lab.note('lens','info',L('사진을 읽으려면'),L('PC의 안경 화면에서 보고 묻기를 켜세요.'),{ttl:8,source:'broker'});}return;}
  onLook(j);}

function wire(){if(!$('#v-lens'))return;const c=cfg();
  $('#ln-cards').addEventListener('click',e=>{const b=e.target.closest('button[data-app]');if(!b)return;if(st.app===b.dataset.app)stop();else start(b.dataset.app);});
  $('#ln-stop').addEventListener('click',stop);
  $('#ln-check').addEventListener('click',check);
  $('#ln-pair').addEventListener('click',()=>{if(window.Desk&&Desk.pair)Desk.pair();});
  for(const k of['links','people','led','nodes'])$('#ln-room-'+k).addEventListener('change',e=>{cfg().room[k]=e.target.checked;Lab.save();tick();});
  $('#ln-f-min').addEventListener('change',e=>{const v=Math.round(+e.target.value);cfg().focus.min=v>=1&&v<=180?v:25;e.target.value=cfg().focus.min;Lab.save();if(!focus.run){focus.left=0;focus.total=0;focus.done=false;}tick();});
  $('#ln-f-label').addEventListener('input',e=>{cfg().focus.label=cut(e.target.value,LIM.title);Lab.save();tick();});
  $('#ln-f-go').addEventListener('click',focusGo);$('#ln-f-reset').addEventListener('click',focusReset);
  $('#ln-p-text').addEventListener('input',e=>{cfg().prompter.text=String(e.target.value).slice(0,20000);Lab.save();tick();drawPanel();});
  $('#ln-p-wpm').addEventListener('change',e=>{const v=Math.round(+e.target.value);cfg().prompter.wpm=v>=40&&v<=300?v:130;e.target.value=cfg().prompter.wpm;Lab.save();tick();});
  $('#ln-p-lines').addEventListener('change',e=>{const v=Math.round(+e.target.value);cfg().prompter.lines=v>=2&&v<=6?v:4;e.target.value=cfg().prompter.lines;Lab.save();tick();});
  $('#ln-p-go').addEventListener('click',prGo);$('#ln-p-back').addEventListener('click',()=>prMove(-1));$('#ln-p-next').addEventListener('click',()=>prMove(1));$('#ln-p-home').addEventListener('click',()=>{pr.i=0;prMove(0);});
  $('#ln-a-form').addEventListener('submit',e=>{e.preventDefault();const q=cut($('#ln-a-q').value,300);if(!q||!window.Models)return;
    Models.onAsk(Models.ASK,JSON.stringify({v:1,id:'l'+Date.now().toString(36),text:q,lang:I18N.lang}),'live',false);$('#ln-a-q').value='';});
  $('#ln-c-to').addEventListener('change',e=>{cfg().captions.to=TO[e.target.value]?e.target.value:'';Lab.save();tick();drawPanel();});
  $('#ln-c-model').addEventListener('change',e=>{cfg().captions.model=e.target.value;Lab.save();tick();});
  $('#ln-c-lines').addEventListener('change',e=>{const v=Math.round(+e.target.value);cfg().captions.lines=v>=1&&v<=4?v:3;e.target.value=cfg().captions.lines;Lab.save();tick();});
  $('#ln-l-model').addEventListener('change',e=>{cfg().look.model=e.target.value;Lab.save();tick();});
  // 프롬프터 단축키: 안경 화면이 보이고 글 칸에 있지 않을 때만
  window.addEventListener('keydown',e=>{if(st.app!=='prompter'||$('#v-lens').hidden||e.target.closest('input,textarea,select,[contenteditable]')||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key===' '){e.preventDefault();prGo();}else if(e.key==='ArrowRight'){e.preventDefault();prMove(1);}else if(e.key==='ArrowLeft'){e.preventDefault();prMove(-1);}});
  Lab.on(inbound);
  setInterval(()=>{if(st.app)tick();else draw();checkStep();drawGlass();},250);
  drawCards();drawPanel();draw();drawGlass();
  if(c.app&&APPS[c.app]&&c.app!=='focus')start(c.app); // 껐다 켜도 상황판 같은 앱은 이어서 띄웁니다(타이머는 새로 시작해야 하므로 빼고)
}
/* 모델 목록이 바뀌면 고르는 칸을 다시 채웁니다. */
function refreshModels(){if(st.app==='captions'||st.app==='look')drawPanel();}
return{wire,start,stop,tick,norm,chunk,colorName,current,head,inbound,refreshModels,check,checkStep,APPS,ORDER,TOPIC,GLASS,state:()=>({app:st.app,sent:st.sent,focus,pr,cap,look,glass:gl,check:ck})};
})();
