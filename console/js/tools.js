/* 말로 기기 다루기(도구 호출): 모델에 도구 두 가지(set_led, read_room)를 알려 주고, 모델이 부르면 앱이 확인한 뒤에만 실행합니다.
   모델은 아무것도 직접 하지 못합니다. 이름이 정해진 도구만, 값이 허용 범위일 때만, '실행 전에 묻기'를 켜 두면 사람이 '실행'을 누른 뒤에만 움직입니다.
   도구 설명과 인자 모양은 데스크톱 앱(desktop/main/models.mjs TOOLS)에 고정되어 있고, 여기서는 이름만 고릅니다. */
window.Tools=(()=>{'use strict';
const $=s=>document.querySelector(s),D=window.desktop||null;
const NAMES=['set_led','read_room'];
/* 도구 설명이 영어 색 이름이나 #rrggbb만 쓰라고 하므로, 한국어로 시켜도 모델은 이 이름으로 부릅니다. */
const COLORS={red:'#ff3b30',green:'#34c759',blue:'#2f7bff',yellow:'#ffd60a',white:'#ffffff',purple:'#af52de',orange:'#ff9500'};
const SYS={ko:'너는 집 기기를 다루는 도우미다. 방 상태가 궁금하면 read_room을 부르고, LED를 바꾸라고 하면 set_led를 부른다. 도구 결과를 보고 한국어로 한두 문장으로 답한다. 도구로 할 수 없는 일은 못 한다고 말한다.',
  en:'You help control home devices. Call read_room to learn the state of the room, and set_led when asked to change the LED. Read the tool results and answer in English in one or two sentences. Say so when a tool cannot do what was asked.'};
const lang=()=>window.I18N&&I18N.lang==='en'?'en':'ko';
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};

/** 모델이 낸 호출 하나를 확인합니다. 허용되면 {ok:true,...}, 아니면 {ok:false,why}. */
function check(c){if(!c||!NAMES.includes(c.name))return{ok:false,why:L('알 수 없는 도구입니다')};
  if(!c.args)return{ok:false,why:L('값을 읽을 수 없습니다')};
  if(c.name==='read_room')return{ok:true};
  const raw=String(c.args.color==null?'':c.args.color).trim().toLowerCase(),color=/^#[0-9a-f]{6}$/.test(raw)?raw:COLORS[raw];
  if(!color)return{ok:false,why:L`'${raw||'-'}'은(는) 쓸 수 있는 색이 아닙니다`};
  const sec=c.args.seconds==null?8:Number(c.args.seconds);
  if(!Number.isInteger(sec)||sec<1||sec>60)return{ok:false,why:L`${c.args.seconds}초는 허용 범위(1~60초)를 벗어납니다`};
  return{ok:true,color,sec};}
/** 모델에게 돌려줄 방 상태: 최근 기록 몇 줄과 출처. 주소는 Lab.mask로 가려진 기록만 씁니다. */
function room(){const S=Lab.S,src=S.source==='live'?(S.simEver||S.simMixed?'hub, mixed with simulator':'hub, real sensors'):S.source==='replay'?'replay':'simulator';
  const lines=S.feed.slice(0,12).reverse().map(f=>new Date(f.t).toTimeString().slice(0,8)+' '+f.txt);
  const led=S.led&&S.led.color?'LED on':'LED off';
  return (`source: ${src}; ${led}\n`+(lines.length?lines.join('\n'):'no events yet')).slice(0,1500);}
const show=c=>c.name+'('+(c.args?Object.entries(c.args).map(([k,v])=>`${k}: ${v}`).join(', '):'?')+')';

const st={busy:false,log:[],wait:null};
function draw(){const ol=$('#tl-log');if(!ol)return;ol.textContent='';
  if(!st.log.length){ol.append(el('li','none',L('모델에게 말로 시켜 보세요. 예: "LED를 파랗게 10초 켜 줘", "지금 방 상태 어때?"')));return;}
  st.log.forEach((x,i)=>{const li=el('li','tl-'+x.k);
    if(x.k==='you')li.append(el('b',null,L('나')),el('span',null,x.text));
    else if(x.k==='call'){li.append(el('b',null,L('모델이 요청')),el('code',null,show(x.call)));
      const s=el('span','tl-state',x.state==='done'?L('실행함'):x.state==='read'?L('읽어 줌'):x.state==='refused'?L`막음: ${x.why}`:x.state==='denied'?L('사람이 막음'):L('확인 기다림'));li.append(s);
      if(x.state==='wait'){const ok=el('button','btn sm primary',L('실행'));ok.type='button';ok.dataset.ok=i;const no=el('button','btn sm',L('막기'));no.type='button';no.dataset.no=i;li.append(ok,no);}}
    else if(x.k==='answer')li.append(el('b',null,L('모델')),el('span',null,x.text));
    else li.append(el('span','tl-err',x.text));
    ol.append(li);});}
function ask(i){return new Promise(res=>{st.wait={i,res};draw();});}
function answer(i,ok){if(!st.wait||st.wait.i!==i)return;const r=st.wait.res;st.wait=null;r(ok);}

async function go(e){if(e)e.preventDefault();if(!D||st.busy)return;const text=$('#tl-q').value.trim(),model=$('#tl-model').value;if(!text||!model)return;
  st.busy=true;$('#tl-go').disabled=true;st.log.push({k:'you',text});draw();
  const msgs=[{role:'system',content:SYS[lang()]},{role:'user',content:text}];
  try{for(let step=0;step<3;step++){const r=await D.chat(model,msgs,{tools:NAMES,maxTokens:256});
      if(!r.ok){st.log.push({k:'err',text:window.Models?Models.errText(r.error,r.detail):r.error});return;}
      if(!r.calls.length){st.log.push({k:'answer',text:r.text||L('(빈 답)')});return;}
      const good=r.calls.filter(c=>c.args);
      msgs.push({role:'assistant',content:r.text||'',tool_calls:good.map(c=>({function:{name:c.name,arguments:c.args}}))});
      for(const c of r.calls){const v=check(c),x={k:'call',call:c,state:'wait'};st.log.push(x);const i=st.log.length-1;
        let result;
        if(!v.ok){x.state='refused';x.why=v.why;result='refused: '+v.why;}
        else if(c.name==='read_room'){x.state='read';result=room();}
        else{const okd=$('#tl-confirm').checked?await ask(i):true;
          if(okd){Lab.led(v.color,v.sec);x.state='done';result=`done: LED ${v.color} for ${v.sec} s`;}else{x.state='denied';result='refused by the person';}}
        draw();if(c.args)msgs.push({role:'tool',tool_name:c.name,content:result});}}
    st.log.push({k:'err',text:L('도구를 세 번 넘게 불러서 멈췄습니다.')});}
  finally{st.busy=false;$('#tl-go').disabled=false;if(st.log.length>40)st.log.splice(0,st.log.length-40);draw();}}

/** 받은 모델 목록이 바뀌면 고르는 칸을 채웁니다. 도구를 지원하지 않는 모델은 서버가 오류로 알려 줍니다. */
function models(){const sel=$('#tl-model');if(!sel||!window.Models)return;const list=Models.list(),c=Models.cfg(),keep=sel.value||c.tmodel;sel.textContent='';
  for(const m of list){const o=el('option',null,m.name);o.value=m.name;sel.append(o);}
  sel.value=list.some(m=>m.name===keep)?keep:(list[0]?list[0].name:'');$('#tl-go').disabled=!D||!sel.value||st.busy;}
function wire(){if(!$('#tl-form'))return;
  $('#tl-form').addEventListener('submit',go);
  $('#tl-model').addEventListener('change',e=>{Models.cfg().tmodel=e.target.value;Lab.save();});
  $('#tl-log').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.ok!=null)answer(+b.dataset.ok,true);if(b.dataset.no!=null)answer(+b.dataset.no,false);});
  for(const id of['#tl-model','#tl-q','#tl-go','#tl-confirm'])$(id).disabled=!D;
  if(!D)$('#tl-note').textContent=L('브라우저 데모에서는 모델을 돌리지 않습니다. 데스크톱 앱에서 Ollama 모델로 해 보세요.');
  draw();models();}
return{wire,models,check,room,NAMES,COLORS};
})();
