'use strict';
const el=id=>document.getElementById(id), all=s=>Array.from(document.querySelectorAll(s));
const labels=['Neutral','Stress','Depression'], colors=['var(--neutral)','var(--stress)','var(--dep)'];
const samples=['The library opens at nine and I am returning two books.',
  'Three deadlines are coming up and I feel overwhelmed by the workload.',
  'For weeks I have felt empty and lost interest in things I used to enjoy.'];
const input=el('passage'), pick=el('model'), run=el('run'), statusLine=el('status');
const preview=location.protocol==='file:';
const motion=matchMedia('(prefers-reduced-motion: reduce)');
let current='',latest=null,historyEdits=[],lastEdit=null,loading=true,running=false,state,models={},job=0,engine,answer,approved=false;
const choices=[],bars=[];
const pages={
 screen:['Signal screener','Explore patterns of stress and depression in English text.'],
 research:['Research results','Explore results and review voluntary contributions.'],
 manage:['Lab setup','Manage your private models and research inbox.'],methods:['Study guide','Explore the models, datasets and limits of the study.']
};
function route(){
  const key=Object.keys(pages).find(k=>'#'+k===location.hash)||'screen';
  for(const page of Object.keys(pages))el(page+'View').hidden=page!==key;
  for(const link of all('nav a')){
    if(link.hash==='#'+key)link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  const [title,description]=pages[key];
  el('headline').firstChild.nodeValue=title;
  el('subtitle').textContent=description;
  document.title='Signal Lab · '+title;
  document.querySelectorAll('dialog[open]').forEach(d=>d.close());scrollTo(0,0);if(key==='research'&&state)inbox();
}
route();addEventListener('hashchange',route);
function theme(dark){
  document.documentElement.classList.toggle('dark',dark);
  el('theme').querySelector('use').setAttribute('href',dark?'#sun':'#moon');
  el('theme').title=dark?'Switch to light mode':'Switch to OLED black';
  el('theme').setAttribute('aria-label',el('theme').title);
  dispatchEvent(new Event('palette'));
}
try{theme(localStorage.getItem('lab-oled')!=='light')}catch{theme(false)}
el('theme').onclick=()=>{
  const dark=!document.documentElement.classList.contains('dark');
  theme(dark);
  try{localStorage.setItem('lab-oled',dark?'dark':'light')}catch{}
};
function chip(parent,i,action){
  const b=document.createElement('button');
  b.textContent=labels[i];b.onclick=action;b.style.setProperty('--tone',colors[i]);
  el(parent).append(b);return b;
}
function bar(parent,name,color){
  const row=document.createElement('div');
  row.className='score';row.style.setProperty('--tone',color);
  row.innerHTML='<div class="row"><b></b><span>—</span></div><div class="track"><i></i></div>';
  row.querySelector('b').textContent=name;el(parent).append(row);
  return (value,width)=>{row.querySelector('span').textContent=value;row.querySelector('i').style.width=width+'%'};
}
labels.forEach((name,i)=>{
  chip('examples',i,()=>{input.value=samples[i];edit();input.focus()});

  bars.push(bar('bars',name,colors[i]));
});

const names={svm:'Tuned SVM',bilstm:'Tuned BiLSTM',distilbert:'Tuned DistilBERT',pilot:'Pilot SVM',logit:'Pilot Logistic'};
const mobile=()=>innerWidth<1000;
function jump(n){
 flipCards.reveal(n);
 const tile=n.closest('.turn-slot')||n;
 let top=0;
 for(let p=tile;p;p=p.offsetParent)top+=p.offsetTop;
 window.scrollTo({top:top-20,behavior:motion.matches||el('pause').getAttribute('aria-label')==='Play motion'?'instant':'smooth'});
}
async function api(path,data){
 const binary=data instanceof Blob;
 const r=await fetch(path,data===undefined?{cache:'no-store'}:{method:'POST',headers:{'X-Lab':'1','Content-Type':binary?'application/octet-stream':'application/json'},body:binary?data:JSON.stringify(data)});
 if(!r.headers.get('content-type')?.includes('application/json'))throw Error('Please sign in again and refresh.');
 const value=await r.json();if(!r.ok)throw Error(value.message||'Please try again.');return value
}
const msg=(id,v)=>{el(id).textContent=v};
function table(id,headers,rows){
 const t=el(id);t.textContent='';
 [headers,...rows].forEach((r,i)=>{const tr=t.insertRow();r.forEach((v,j)=>{const td=document.createElement(!i||!j?'th':'td');td.textContent=v;if(i&&j===i&&id==='matrix')td.className='diag';tr.append(td)})});
}
function info(tag,title,note,scores){
 msg('tag',tag);msg('result',title);msg('status',note);bars.forEach((f,i)=>f(scores?scores[i].toFixed(1)+'%':'—',scores?scores[i]:0));
}
function sync(){
 run.disabled=loading||running||!pick.value||!input.value.trim();el('compareAll').disabled=run.disabled||Object.keys(models).length<2;
 el('clear').disabled=!input.value;el('online').disabled=running;
 el('donate').hidden=!latest||running;
 el('tryLearn').disabled=!latest||!approved;
 el('save').disabled=!el('agree').checked||!answer||!el('target').value||running;
 el('rescore').disabled=running;el('undo').disabled=running||!historyEdits.length;
}
function closeShare(){
 answer=null;el('share').hidden=true;el('agree').checked=false;el('target').value='';el('cleaned').value='';
 for(let id of ['scrubMsg','saveMsg','donationResult'])msg(id,'');
}
function edit(){
 if(running&&engine){engine.terminate();engine=null}
 running=false;job++;latest=null;current='';historyEdits=[];lastEdit=null;
 closeShare();msg('tokens','');msg('difference','');msg('learnResult','');msg('comparison','');msg('compareMsg','');
 el('counter').hidden=true;
 msg('count',input.value.length+' / 1,500');
 all('#examples button').forEach((b,i)=>b.setAttribute('aria-pressed',String(samples[i]===input.value)));
 info(input.value.trim()?'Ready':'Idle',input.value.trim()?'Ready to analyze':'Awaiting input',pick.value==='distilbert'?'First load is about 265 MB. Use Wi-Fi.':'Scores appear here after analysis.');
 sync();
}
function infer(key,text,token,report){
 return new Promise((resolve,reject)=>{
  if(!engine)engine=new Worker('/owner-engine.js');
  const w=engine;
  w.onmessage=({data:d})=>{
   if(token!==job)return;
   if(d.progress)report(d.progress);
   else if(d.error)reject(Error(d.error));
   else resolve(d.result)
  };
  w.onerror=()=>{w.terminate();engine=null;reject(Error('Could not load this model. Try the lightweight SVM.'))};
  w.postMessage({key,text,bundle:state.bundle});
 });
}
function show(key,r,text){
 current=text;latest={key,...r};
 info('Complete',labels[r.index],models[key]+' · Relative scores',r.scores);
 msg('difference',lastEdit?'Last edit · '+labels[lastEdit.index]+' to '+labels[r.index]:'');
 const words=text.split(/\s+/);
 el('counter').hidden=words.length<2&&!historyEdits.length;
 msg('tokens','');
 words.forEach((word,i)=>{
  const b=document.createElement('button');b.textContent=word;b.disabled=words.length===1;b.title='Remove and reanalyze';
  b.onclick=()=>{if(!running)replace(words.filter((_,j)=>j!==i).join(' '),false)};
  el('tokens').append(b)
 });
}
async function analyze(compare=false){
 if(run.disabled)return;
 const text=input.value.trim(),key=pick.value,token=++job;
 const jobs=compare?[key,...Object.keys(models).filter(k=>k!==key)]:[key];
 running=true;latest=null;closeShare();sync();el('counter').hidden=true;msg('comparison','');msg('compareMsg','');
 info('Running','Analyzing…',models[key]);dispatchEvent(new Event('fire'));
 if(!compare&&mobile()){input.blur();jump(el('output'))}
 const rows=[];
 try{
  for(const k of jobs){
   const progress=v=>msg(compare?'compareMsg':'status',v);
   progress('Running '+models[k]+'…');
   const r=await infer(k,text,token,progress);
   if(token!==job)return;
   if(k===key)show(key,r,text);
   rows.push([models[k],labels[r.index],...r.scores.map(x=>x+'%')]);
   if(compare)table('comparison',['Model','Label',...labels],rows);
  }
  if(compare)msg('compareMsg',new Set(rows.map(r=>r[1])).size===1?'All models agree.':'Models disagree on this passage.');
 }catch(e){if(token===job){if(!latest)info('Retry','Analysis unavailable',e.message);if(compare)msg('compareMsg',e.message)}}
 finally{if(token===job){running=false;sync()}}
}
function replace(text,undo){
 const stack=undo?historyEdits.slice(0,-1):historyEdits.concat(input.value).slice(-15),old=latest;
 input.value=text;edit();historyEdits=stack;lastEdit=old;analyze();
}
el('undo').onclick=()=>replace(historyEdits[historyEdits.length-1],true);
input.oninput=edit;
input.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();run.click()}};
el('clear').onclick=()=>{input.value='';edit();input.focus()};
run.onclick=()=>analyze();el('compareAll').onclick=()=>analyze(true);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
window.addEventListener('pagehide',()=>{input.value='';edit();msg('queue','');el('receipt').value=''});
const forbidden=t=>/@|https?:|www\.|(?:\d[\s().+-]*){5,}|\b(?:my name is|i live at|my address is|call me at|my number is)\b/i.test(t);
const scrub=t=>t.replace(/https?:\/\/\S+|www\.\S+|\S*@\S+|(?:\d[\s().+-]*){5,}/gi,' [removed] ').replace(/\s+/g,' ').trim();
el('donate').onclick=()=>{
 if(!latest)return;
 if(!state.admin){location.hash='manage';return}
 closeShare();el('share').hidden=false;el('cleaned').value=scrub(current);el('cleaned').oninput();jump(el('share'));
};
el('cleaned').oninput=()=>{
 answer=null;el('agree').checked=false;msg('donationResult','');msg('saveMsg','');
 msg('scrubMsg',forbidden(el('cleaned').value)?'Please remove possible identifiers.':'Check this version carefully, then recheck the scores.');sync()
};
el('rescore').onclick=async()=>{
 const text=el('cleaned').value.trim();
 if(forbidden(text)||text.length<5){msg('scrubMsg','Use at least five characters and remove identifying details.');return}
 const token=++job;running=true;sync();answer=null;
 try{
  const result=await infer(latest.key,text,token,v=>msg('donationResult',v));
  if(text!==el('cleaned').value.trim()||token!==job||el('share').hidden)return;
  answer={text,scores:result.scores};
  msg('donationResult',models[latest.key]+' · '+labels.map((l,i)=>l+' '+result.scores[i]+'%').join(' / '));
 }catch(e){msg('donationResult',e.message)}
 finally{if(token===job){running=false;sync()}}
};
el('target').onchange=el('agree').onchange=sync;
el('cancel').onclick=()=>{closeShare();sync()};
el('save').onclick=async()=>{
 if(!answer||el('save').disabled)return;
 el('save').disabled=true;
 try{
  const r=await api('/contribute',{...answer,run:state.bundle.id,model:latest.key,label:+el('target').value,consent:true,protocol:1});
  closeShare();el('share').hidden=false;el('receipt').value=r.receipt;
  msg('saveMsg','Saved for review. Save this private withdrawal receipt before leaving this page. '+r.receipt);jump(el('saveMsg'));
 }catch(e){msg('saveMsg',e.message)}finally{sync()}
};
el('withdraw').onclick=async()=>{
 try{await api('/revoke',{receipt:el('receipt').value.trim()});msg('withdrawResult','Example removed.');el('receipt').value='';inbox()}catch(e){msg('withdrawResult',e.message)}
};
async function inbox(){
 if(!state?.admin)return;
 try{
  const r=await api('/review');
  el('fits').replaceChildren();
  for(const c of r.calibration){
   const p=document.createElement('p');
   p.textContent=names[c.model]+' · '+labels.map((l,i)=>l+' '+c.counts[i]).join(' / ')+(c.eligible?
    ' · '+c.n+' train, '+c.holdout+' held out · F1 '+(c.baseline*100).toFixed(1)+'% → '+(c.candidate*100).toFixed(1)+'% · '+(c.passed&&!r.paused?'Adjustment live':'Original active'):' · Waiting for approved examples');
   el('fits').append(p);
  }
  const control=el('pauseFit');control.disabled=state.bundle.id==='pilot';
  control.textContent=r.paused?'Resume qualified adjustments':'Pause adjustments and use original scores';
  control.onclick=async()=>{control.disabled=true;try{await api('/review/automatic',{paused:!r.paused});await inbox()}catch(e){msg('queueNote',e.message);control.disabled=false}};
msg('queue','');el('learning').hidden=false;
  msg('queueNote',r.rows.length?'Check for personal details and label quality. Delete unsuitable examples.':'No contributions yet. Submit a fictional example from the screener to test the workflow.');
  approved=r.ready;sync();msg('learnResult','');
  msg('learnStatus','Approved for this run · '+labels.map((l,i)=>l+' '+r.counts[i]).join(' / '));
  for(const x of r.rows){
   const box=document.createElement('article');box.className='submission';
   const title=document.createElement('b'),body=document.createElement('p'),scores=document.createElement('small');
   title.textContent=(x.protocol===2?'Public study · ':'Owner test · ')+(x.approved?'Approved':'Pending')+' · '+labels[x.target]+' · '+names[x.kind]+(x.run===state.bundle.id?'':' · earlier run');
   body.textContent=x.passage;scores.textContent=labels.map((l,i)=>l+' '+[x.a,x.b,x.c][i]/10+'%').join(' · ');
   box.append(title,body,scores);
   for(const action of x.approved?['delete']:['approve','delete']){
    const b=document.createElement('button');b.className='outline';b.textContent=action==='approve'?'Approve for training':'Delete';
    b.onclick=async()=>{if(action==='delete'&&!confirm('Remove this contribution permanently?'))return;
     b.disabled=true;try{await api('/review',{id:x.id,action});await inbox()}catch(e){msg('queueNote',e.message);b.disabled=false}};
    box.append(b)
   }
   el('queue').append(box);
  }
 }catch(e){msg('queueNote',e.message)}
}
el('refresh').onclick=inbox;
el('tryLearn').onclick=async()=>{
 if(!latest||!confirm('Send the last passage to the private server for a one-time comparison? The passage will not be saved.'))return;
 const prev=latest;
 try{const r=await api('/review/predict',{text:current,scores:prev.scores});
 if(prev===latest)msg('learnResult','Experiment · '+labels[r.index]+' / Screener · '+labels[prev.index])}catch(e){msg('learnResult',e.message)}
};
function evaluate(){
 const k=el('evalModel').value,s=el('evalSet').value;
 const data=k==='pilot'?{macro_f1:.9114,accuracy:41/45,matrix:[[15,0,0],[2,13,0],[1,1,13]],recall:[1,13/15,13/15],n:45}:k==='logit'?{"n": 45, "matched": 40, "accuracy": 0.88889, "macro_f1": 0.88926, "recall": [1.0, 0.86667, 0.8], "support": [15, 15, 15], "matrix": [[15, 0, 0], [2, 13, 0], [2, 1, 12]]}:state.bundle.summary[k][s];
 const pct=x=>x==null?'Unavailable':(x*100).toFixed(1)+'%';
 msg('studyMetric',data.n+' passages · Macro F1 '+pct(data.macro_f1)+' · Accuracy '+pct(data.accuracy));
 table('matrix',['Actual',...labels],data.matrix.map((v,i)=>[labels[i],...v]));
 msg('support','Recall · '+labels.map((l,i)=>l+' '+pct(data.recall[i])).join(' / '));
}
el('evalModel').onchange=el('evalSet').onchange=evaluate;
async function connect(){
 try{
  state=await api('/owner/state');
  const pilot=state.bundle.id==='pilot';
  models=pilot?{pilot:names.pilot,logit:names.logit}:{svm:names.svm,bilstm:names.bilstm,distilbert:names.distilbert};
  for(const [k,v] of Object.entries(models))el('evalModel').add(new Option(v,k));
  pick.value=Object.keys(models)[0];
  el('modelButton').disabled=false;renderModels();
  const options=pilot?{challenge:'Fictional challenge'}:{review:'Project review',short_review:'Short review',challenge:'Fictional challenge',probes:'Prior examples'};
  for(const [k,v] of Object.entries(options))el('evalSet').add(new Option(v,k));
  msg('studyInfo',pilot?'Two pilot models tuned on 150 fictional messages. The figures below use 45 other fictional messages. They do not measure real-world performance.':'Scores from your imported tuned run. Project validation data was used previously. Fictional examples are diagnostic only.');
  evaluate();loading=false;msg('online',pilot?'2 pilots':'3 tuned models');el('online').className='ready';
  if(pilot){
   el('importLink').hidden=false;
   msg('compareHelp','Run both pilots on the same text. Their scores are relative and can differ.');
   msg('compareAll','Compare both pilots');
  }else msg('compareHelp','This loads all three models. Allow about 280 MB on the first comparison. Wi-Fi is recommended.');
  el('install').hidden=el('refresh').hidden=!state.admin;
  msg('owner',state.admin?(pilot?'Your private workspace is ready.':'Your three tuned models are active. You can replace this run below.'):state.canSetup?'Enable model import and consent review with your signed-in owner account.':'Sign in as the site owner to manage your research.');
  edit();if(location.hash==='#research')inbox()
 }catch(e){msg('online','Retry');info('Offline','Reconnect to Signal Lab',e.message)}
}
el('online').onclick=()=>{if(loading)location.reload();else openModels()};el('online').title='Choose a model';
el('pack').onchange=()=>el('import').disabled=!el('pack').files.length;
function testPack(file,bundle){
 return new Promise((resolve,reject)=>{
  const w=new Worker('/owner-engine.js');
  w.onmessage=({data})=>{if(data.progress){msg('uploadState',data.progress);return}
    w.terminate();data.ready?resolve():reject(Error(data.error||'Invalid model bundle.'))};
  w.onerror=()=>{w.terminate();reject(Error('Verification failed. Use the Surface for import.'))};
  w.postMessage({file,bundle});
 });
}
el('import').onclick=async()=>{
 const f=el('pack').files[0];if(!f)return;
 const button=el('import'),progress=el('uploadProgress');
 button.disabled=el('pack').disabled=true;
 try{
  if(f.size>350000000||f.size<65536)throw Error('Choose a valid .slpack file.');
  const header=await f.slice(0,65536).arrayBuffer();
  const data=JSON.parse(new TextDecoder().decode(header.slice(4,4+new DataView(header).getUint32(0,true))));
  if(data.format!=='SLP1'||data.size!==f.size)throw Error('The export is damaged.');
  msg('uploadState','Testing all three models on this device before upload…');await testPack(f,data);
  data.id=(await api('/begin',data)).stage;
  progress.hidden=false;progress.value=0;
  const chunk=8388608;
  for(let i=0;i*chunk<f.size;i++){
   msg('uploadState','Uploading privately · '+Math.floor(progress.value)+'%');
   for(let attempt=0;attempt<3;attempt++){
    try{await api('/upload?stage='+data.id+'&n='+i,f.slice(i*chunk,(i+1)*chunk));break}
    catch(e){if(attempt===2)throw e;await new Promise(r=>setTimeout(r,1250))}
   }
   progress.value=Math.min(100,(i+1)*chunk/f.size*100);
  }
  await api('/activate',data);msg('uploadState','Models activated. Reloading…');location.reload()
 }catch(e){msg('uploadState',e.message);button.disabled=el('pack').disabled=false}
};
el('copyLink').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin+'/');msg('copied','Public link copied.')}catch{msg('copied',location.origin+'/')}};
addEventListener('beforeinstallprompt',e=>{e.preventDefault();el('addPhone').hidden=false;el('addPhone').onclick=async()=>{await e.prompt();el('addPhone').hidden=true}});
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
const chooser=el('chooser'),phoneDialog=el('getApp');
const desc={
 pilot:'Support vector machine using words and character patterns.',
 logit:'Logistic regression with the same text features. Compare how it weighs the words.',
 svm:'Lightweight word and character classifier. Recommended on phones.',
 bilstm:'Bidirectional sequence features and a tuned classification layer. About 10 MB.',
 distilbert:'Contextual features and a tuned classification layer. Allow about 265 MB and use Wi-Fi.'
};
function renderModels(){
 const pilot=state.bundle.id==='pilot';
 msg('chosen',models[pick.value]);
 el('modelButton').setAttribute('aria-label','Change active model, currently '+models[pick.value]);
 msg('choiceInfo',pilot?'Both pilots use fictional examples. Your three Surface models are available after import.':'Your private Surface run. Each model loads on demand.');
 msg('modelHint',pilot?'Pilot models use fictional training examples.':pick.value==='distilbert'?'Use Wi-Fi for the first DistilBERT download.':'Runs on this device.');
 el('moreModels').hidden=!pilot;
 msg('modelList','');
 for(const [key,title] of Object.entries(models)){
   const b=document.createElement('button');
   b.className='modelOption';b.setAttribute('aria-pressed',String(pick.value===key));
   const label=document.createElement('strong'),detail=document.createElement('span'),dot=document.createElement('i');
   label.textContent=title;detail.textContent=desc[key];dot.setAttribute('aria-hidden','true');
   b.append(label,detail,dot);
   b.onclick=()=>{
     chooser.close();
     if(!el('screenView').hidden)flipCards.reveal(input);
     if(key===pick.value)return;
     const rerun=!!latest&&current===input.value.trim();
     pick.value=key;el('evalModel').value=key;evaluate();edit();renderModels();
     if(rerun)analyze()
   };
   el('modelList').append(b)
 }
}
function openModels(){
 if(loading||running)return;
 chooser.showModal();chooser.querySelector('[aria-pressed=true]')?.focus();
}
el('modelButton').onclick=openModels;
el('moreModels').onclick=()=>chooser.close();
for(const dialog of [chooser,phoneDialog]){
 dialog.querySelector('.dismiss').onclick=()=>dialog.close();
 dialog.addEventListener('click',e=>{
   const rect=dialog.getBoundingClientRect();
   if(e.target===dialog&&(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom))dialog.close()
 });
}
function openPhone(){
 msg('copied','');
 if(mobile())msg('phoneNote',matchMedia('(display-mode: standalone)').matches||navigator.standalone?'You’re already using the home-screen app.':'Add the public screener to your home screen. No account is required.');
 phoneDialog.showModal();
}
el('phone').onclick=el('phoneSetup').onclick=openPhone;
const themeColor=()=>document.querySelector('meta[name=theme-color]').setAttribute('content',document.documentElement.classList.contains('dark')?'#000000':'#f6f7fc');
addEventListener('palette',themeColor);themeColor();
if(mobile()&&navigator.virtualKeyboard)navigator.virtualKeyboard.overlaysContent=false;


connect();
// Procedural microscope scene. Sample the axons in world space, then project
// every point through the same camera so impulses stay on the moving fibres.
(function(){
 const g=el('neurons').getContext('2d'), haze=el('field').getContext('2d');
 if(!g||!haze)return;
 const tau=2*Math.PI, {sin,cos,exp,abs,min,max}=Math;
 let width,height,ratio,phone,dark,seed,clock=0,last=0,frame,resizeFrame;
 let cells=[],fibres=[],dust=[],lights=[],palette,energy=0;
 let x=0,y=0,tx=0,ty=0,scroll=0,active=false,px=0,py=0;
 let paused=motion.matches;
 try{paused=paused||localStorage.getItem('lab-motion')==='paused'}catch{}
 const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const jitter=()=>random()*2-1;
 const color=(ink,alpha)=>'rgba('+ink+','+alpha+')';
 const mix=(a,b,t)=>a+(b-a)*t;
 function spot(c,x,y,r,tint){
   c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=tint;c.fill();
 }
 function glow(c,x,y,r,ink,a){
   const light=c.createRadialGradient(x,y,0,x,y,r);
   for(const [u,power] of [[0,1],[.13,.7],[.35,.31],[.65,.078],[1,0]])
     light.addColorStop(u,color(ink,a*power));
   c.fillStyle=light;c.fillRect(x-r,y-r,r*2,r*2);
 }
 function image(size,d){
   const canvas=document.createElement('canvas');
   canvas.width=canvas.height=Math.ceil(size*2*d);
   const c=canvas.getContext('2d');
   c.translate(canvas.width/2,canvas.height/2);c.scale(d,d);return c;
 }
 // Render the taper, edge light and granules once per cell. Smaller texture
 // resolutions gently defocus cells outside the focal plane.
 function cellTexture(ink,detail){
   const c=image(238,detail),pearl=dark?'229,225,255':ink;
   c.lineCap='round';c.lineJoin='round';
   function dendrite(x,y,a,length,thickness,level,opacity){
     let angle=a,turn=jitter()*.09;
     const count=level===2?22:11;
     for(let i=0;i<count;i++){
       const u=i/count, w=thickness*(.095+.905*(1-u)**(level===2?5:2));
       turn=turn*.65+jitter()*.085;
       angle+=turn+jitter()*.105+(a-angle)*.1;
       const r=length/count*(1+jitter()*.24);
       const nx=x+cos(angle)*r,ny=y+sin(angle)*r;
       const alpha=opacity*(1-u**3);
       c.beginPath();c.moveTo(x,y);c.lineTo(nx,ny);
       c.lineWidth=w*2.3;c.strokeStyle=color(ink,alpha*.10);c.stroke();
       c.lineWidth=w;c.strokeStyle=color(ink,alpha*.75);c.stroke();
       c.lineWidth=max(.32,w*.29);c.strokeStyle=color(pearl,alpha*.46);c.stroke();
       if(random()<.4)spot(c,nx,ny,.4+random()*.98,color(pearl,alpha*.7));
       if(level&&i>2&&i<count-1&&random()<.22)
         dendrite(nx,ny,angle+(random()<.5?1:-1)*(.39+random()*.62),length*(.18+.31*random()),min(2.5,w*.6+.5),level-1,opacity*.76);
       x=nx;y=ny;
     }
   }
   glow(c,0,0,226,ink,.24);
   for(let j=0;j<13;j++){
     const a=j*tau/13+jitter()*.17;
     dendrite(0,0,a,82+random()*92,j%2?3+random()*2:6+random()*4,2,.48+random()*.49);
   }
   for(let j=0;j<380;j++){
     const a=random()*tau,r=13+random()**1.5*161;
     spot(c,cos(a)*r,sin(a)*r,.22+random()*.8,color(ink,(1-r/190)*random()*.9));
   }
   glow(c,0,0,64,ink,.87);
   // Slightly irregular backlit membrane, with a recessed core.
   c.beginPath();
   for(let j=0;j<100;j++){
     const a=j*tau/100,r=12.5+2.2*sin(a*5)+1.5*cos(a*3)+sin(a*8);
     c.lineTo(r*cos(a)*1.14,r*sin(a));
   }
   c.closePath();
   const gel=c.createRadialGradient(3,3,1,0,0,17);
   gel.addColorStop(0,color(dark?'46,39,102':ink,.96));
   gel.addColorStop(.52,color(ink,.88));gel.addColorStop(.82,color(pearl,.85));
   gel.addColorStop(1,color(ink,.62));
   c.fillStyle=gel;c.fill();c.lineWidth=1;c.strokeStyle=color(pearl,.63);c.stroke();
   glow(c,-4,-5,12,pearl,.96);
   for(let j=0;j<56;j++){
     const a=random()*tau,r=random()*13;
     spot(c,cos(a)*r,sin(a)*r,random()*.94,color(pearl,random()*.77));
   }
   return c.canvas;
 }
 // Positions are composed in screen space at rest, then unprojected. A
 // positive z is closer to the viewer. Scale changes during camera travel.
 function world(u,v,z){
   return {a:(u-width*.5)*(1-z),b:(v-height*.5)*(1-z),z};
 }
 function connect(i,j,bend,lift,strength){
   const a=cells[i],b=cells[j],pts=[],dx=b.u-a.u,dy=b.v-a.v;
   const len=Math.hypot(dx,dy),n=max(20,min(66,Math.ceil(len/8)));
   let noise=0;
   for(let k=0;k<=n;k++){
     const t=k/n,s=sin(Math.PI*t);
     noise=noise*.8+jitter()*1.25;
     const off=s*(bend*(.72+.28*cos(6*t))+noise+sin(16*t)*1.45);
     pts.push(world(mix(a.u,b.u,t)-dy*off/len,mix(a.v,b.v,t)+dx*off/len,mix(a.z,b.z,t)+lift*s));
   }
   fibres.push({a,b,pts,n,strength,period:6+random()*7,phase:random(),duration:min(5,max(2,len/76))});
 }
 function layout(){
   width=g.canvas.clientWidth;height=g.canvas.clientHeight;
   if(!width||!height)return;
   phone=width<=790;dark=document.documentElement.classList.contains('dark');
   ratio=min(devicePixelRatio||1,phone?1.6:1.5,Math.sqrt(3200000/(width*height)));
   for(const ctx of [g,haze]){
     const d=ctx===g?ratio:ratio*.5;
     ctx.canvas.width=Math.ceil(width*d);ctx.canvas.height=Math.ceil(height*d);
     ctx.setTransform(d,0,0,d,0,0);
   }
   palette=dark?['155,133,255','98,200,226','121,149,246']:['107,78,208','27,139,174','65,95,183'];
   seed=8604;cells=[];fibres=[];dust=[];
   const focus=min(height*.38,phone?138:175),h=height,w=width;
   const size=phone?min(.79,w/525):min(1.12,.74+w/4500);
   function cell(u,v,z,r,index,opacity){
     const ink=palette[index],detail=z<-.32?.23:z>.27?.32:r>.83?min(1.65,ratio+.25):.72;
     cells.push({...world(u*w,v,z),u:u*w,v,r:r*size,ink,opacity,phase:random()*tau,texture:cellTexture(ink,detail)});
   }
   // Leave a quiet pocket around the page title. The main chain crosses
   // the opening at an angle, with another softer chain behind it.
   cell(phone?.928:.747,focus,.072,1.07,0,.98);
   cell(phone?.64:.535,focus+67,-.14,.65,1,phone?.37:.72);
   cell(phone?1.24:.956,focus-43,-.08,.72,1,.78);
   cell(phone?.745:.609,focus-102,-.51,.68,2,.44);
   cell(phone?1.04:.864,focus+91,.31,.92,0,.38);
   cell(.033,focus+68,-.32,.64,0,.32);
   cell(.24,focus-93,-.62,.47,2,.22);
   cell(.013,h*.60,.12,.95,1,.54);
   cell(.32,h*.85,-.48,.73,0,.39);
   cell(.981,h*.64,-.08,.82,0,.57);
   cell(.79,h*.94,.08,.74,1,.54);
   cell(.069,h*.97,.32,1.2,0,.36);
   cell(.54,h*.52,-.39,.81,2,.42);
   cell(1.024,focus+157,.33,1.21,2,.34);
   cell(.815,focus-149,-.27,.86,1,.53);
   for(const edge of [[1,0,-39,.075,.85],[0,2,48,-.12,.92],[0,3,13,-.11,.55],[0,4,-7,.1,.62],
      [0,14,24,.04,.65],[3,2,-37,.05,.42],[2,13,15,-.13,.55],[5,6,-39,0,.27],[6,3,41,-.19,.17],
      [5,7,28,.1,.45],[7,8,41,.03,.43],[11,7,54,.08,.44],[11,8,19,-.1,.42],[8,10,34,.12,.5],
      [10,9,-47,.12,.58],[9,13,27,-.06,.46],[1,12,49,-.11,.36],[12,8,12,.06,.33],[4,9,39,.1,.44],
      [12,9,-40,0,.29],[12,10,49,-.09,.35],[4,12,37,0,.4]])connect(...edge);
   cells.sort((a,b)=>a.z-b.z);
   for(let i=0;i<min(510,w*h/2700);i++){
     const z=random()*.93-.60;
     dust.push({...world(random()*w,random()*h,z),phase:random()*tau,r:.38+random()**3*1.18,ink:palette[i%3]});
   }
   lights=palette.map(ink=>{const c=image(140,.65);glow(c,0,0,140,ink,1);return c.canvas});
   paint();
 }
 function project(p){
   // Camera tracks a point just behind the focal plane. The far plane
   // barely drifts, while closer structures move through a wider arc.
   const dz=1-p.z-zoom, k=1/dz;
   p.x=width*.5+(p.a+camX)*k-camX*.52;
   p.y=height*.5+(p.b+camY)*k-camY*.52;
   p.scale=k;
 }
 let zoom=0,camX=0,camY=0;
 function drawFibre(f){
   const {a,b,pts,n,strength}=f;
   for(const p of pts)project(p);
   const gradient=g.createLinearGradient(a.x,a.y,b.x,b.y);
   gradient.addColorStop(0,color(a.ink,.95));gradient.addColorStop(.46,color(a.ink,.57));gradient.addColorStop(1,color(b.ink,.9));
   g.beginPath();g.moveTo(a.x,a.y);
   for(let i=1;i<n;i++){
     const p=pts[i],q=pts[i+1];
     g.quadraticCurveTo(p.x,p.y,(p.x+q.x)*.5,(p.y+q.y)*.5);
   }
   g.lineTo(b.x,b.y);g.strokeStyle=gradient;
   for(const [w,alpha] of [[9,.065],[3.4,.16],[1.12,.8]]){
     g.lineWidth=w*(phone?.83:1);g.globalAlpha=alpha*strength;g.stroke();
   }
   // One soft impulse, followed by a rest. No flashing or cursor tether.
   const t=((clock+f.phase*f.period)%f.period)/f.duration;
   if(t>=1)return;
   const fade=sin(Math.PI*t)**.65*strength;
   for(let i=7;i>=0;i--){
     const u=(t-i*.012)*n;if(u<0)continue;
     const k=Math.floor(u),p=pts[k],q=pts[k+1];
     const X=mix(p.x,q.x,u-k),Y=mix(p.y,q.y,u-k);
     g.globalAlpha=fade*(1-i/8);
     if(!i)g.drawImage(lights[palette.indexOf(a.ink)],X-13,Y-13,26,26);
     spot(g,X,Y,(1.72+energy*.4)*(1-i/10),i?color(a.ink,.92):dark?'#f3f4ff':color(a.ink,.94));
   }
 }
 function paint(){
   const drift=sin(clock*.23);
   camX=(phone?17:27)*x+drift*5+sin(clock*.43)*1.8;
   camY=16*y-scroll*(phone?64:88)+sin(clock*.29)*3.4;
   zoom=.007*sin(clock*.32)+.016*scroll;
   for(const c of cells)project(c);
   g.clearRect(0,0,width,height);haze.clearRect(0,0,width,height);
   g.globalAlpha=1;g.globalCompositeOperation='source-over';
   for(const c of cells){
     const r=c.r*(c.r>.9?364:260);
     haze.globalAlpha=c.opacity*(dark?.38:.26);
     haze.drawImage(lights[palette.indexOf(c.ink)],c.x-r,c.y-r,2*r,2*r);
   }
   for(const p of dust){
     project(p);
     g.globalAlpha=(.23+.115*sin(clock*.49+p.phase))*p.scale;
     spot(g,p.x+sin(p.phase+clock*.156)*5,p.y+cos(p.phase+clock*.22)*5,p.r*p.scale,color(p.ink,.95));
   }
   g.lineCap='round';
   for(const fibre of fibres)drawFibre(fibre);
   for(const c of cells){
     const proximity=active?max(0,1-Math.hypot(px-c.x,py-c.y)/190):0;
     c.warm=mix(c.warm||0,proximity,ease);
     const r=238*c.r*c.scale*(1-c.z);
     g.globalAlpha=c.opacity;
     g.drawImage(c.texture,c.x-r,c.y-r,2*r,2*r);
     const breathe=.5+.5*sin(clock*.95+c.phase);
     const radius=c.r*(54+15*breathe+43*c.warm+energy*28);
     g.globalCompositeOperation=dark?'lighter':'source-over';
     g.globalAlpha=c.opacity*(.08+breathe*.09+c.warm*.24+energy*.16);
     g.drawImage(lights[palette.indexOf(c.ink)],c.x-radius,c.y-radius,radius*2,radius*2);
     g.globalCompositeOperation='source-over';
   }
 }
 let ease=0,nextFrame=0;
 function tick(t){
   frame=requestAnimationFrame(tick);
   const elapsed=t-last;
   const tracking=abs(x-tx)+abs(y-ty)>.008||abs(scroll-targetScroll)>.002;
   const interval=tracking?1000/60:1000/(phone?24:30);
   if(!tracking&&t<nextFrame-.7)return;
   if(tracking&&elapsed<interval-.7)return;
   nextFrame=tracking||t-nextFrame>=interval?t+interval:nextFrame+interval;
   const dt=min(.065,elapsed/1000);
   last=t;
   ease=1-exp(-dt*5.3);
   x+=ease*(tx-x);y+=ease*(ty-y);
   scroll+=(targetScroll-scroll)*(1-exp(-dt*7));
   energy*=exp(-dt*1.85);clock+=dt;paint();
 }
 function start(){
   cancelAnimationFrame(frame);
   const b=el('pause');b.title=paused?'Play motion':'Pause motion';b.setAttribute('aria-label',b.title);
   b.querySelector('path').setAttribute('d',paused?'M7 4l12 8-12 8z':'M8 5v14m8-14v14');
   if(!paused&&!document.hidden){last=performance.now();nextFrame=last;frame=requestAnimationFrame(tick)}
 }
 let targetScroll=0;
 function trackScroll(){targetScroll=Math.tanh(max(0,scrollY)/max(innerHeight*.69,340))}
 function leave(){active=false;tx=ty=0}
 el('pause').onclick=()=>{paused=!paused;try{localStorage.setItem('lab-motion',paused?'paused':'playing')}catch{}start()};
 addEventListener('pointermove',e=>{
   if(paused||e.pointerType==='touch')return;
   active=true;px=e.clientX;py=e.clientY;
   tx=2*px/width-1;ty=2*py/height-1;
 },{passive:true});
 document.addEventListener('pointerleave',leave);
 addEventListener('blur',leave);
 addEventListener('scroll',trackScroll,{passive:true});
 addEventListener('fire',()=>{if(!paused)energy=1});
 addEventListener('palette',layout);
 document.addEventListener('visibilitychange',start);
 motion.addEventListener('change',e=>{
   paused=e.matches;try{paused=paused||localStorage.getItem('lab-motion')==='paused'}catch{}
   start();
 });
 function resize(){
   trackScroll();
   cancelAnimationFrame(resizeFrame);
   resizeFrame=requestAnimationFrame(()=>{
     if(width!==g.canvas.clientWidth||height!==g.canvas.clientHeight)layout();
   });
 }
 addEventListener('resize',resize);
 if('ResizeObserver' in window)new ResizeObserver(resize).observe(g.canvas);
 trackScroll();layout();start();
})();

;
// Each cover and its original card share one slot. Keep all inputs and handlers alive.
const flipCards=(()=>{
 const records=new Map(),hover=matchMedia('(any-hover:hover) and (any-pointer:fine)');
 // The motion toggle starts paused for reduced motion. Users can explicitly play again.
 const canMove=()=>el('pause').getAttribute('aria-label')==='Pause motion';
 const make=(tag,cls)=>{const n=document.createElement(tag);n.className=cls;return n};
 const glyph='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 8c1.9-3 5.2-4.5 9-4.5 5.6 0 10 3.7 10 8.5s-4.4 8.5-10 8.5c-4.6 0-8.4-2.4-9.6-5.8M3 3v5h5"/></svg>';
 const symbols={screenView:['pencil','barsIcon','learnIcon','compare','test','shield'],
 researchView:['chart','test','shield','barsIcon','learnIcon','trash'],manageView:['stack','shield'],methodsView:['book','chart','shield','learnIcon']};
 function art(i){
  const s=document.createElementNS('http://www.w3.org/2000/svg','svg');
  s.setAttribute('viewBox','0 0 340 112');s.setAttribute('aria-hidden','true');
  s.setAttribute('class','turn-trace');
  for(let j=0;j<9;j++){
   const p=document.createElementNS(s.namespaceURI,'path');
   const k=j-4,f=[1,-1,.64,-.81][i%4];
   p.setAttribute('d','M0 '+(57+k*4)+' C75 '+(56+k*2)+' 86 '+(56-f*(54+k*6))+' '+(i%4===3?184:157)+' 56 S252 '+(56+f*(3+k*12))+' 340 '+(56-k*4));
   p.setAttribute('stroke-width',j===4?'1.4':'.85');
   p.setAttribute('opacity',j===4?'.9':String(.55-Math.abs(k)*.065));
   s.append(p);
  }
  return s;
 }
 function resetTilt(r){
  cancelAnimationFrame(r.raf);
  r.tilt.style.transform='';
  r.front.style.removeProperty('--spotX');r.front.style.removeProperty('--spotY');
 }
 // The previous two-column Screener and the other three pages share one responsive grid.
 const pair=el('screenView').querySelector('.grid');
 if(pair)pair.replaceWith(...pair.children);
 const shifts=new Map();
 function arrange(deck){
  const visible=Array.from(deck.children).filter(n=>n.matches('.turn-slot:not([hidden])'));
  // On phones a wide face takes the row of its pair. Keep unmatched
  // squares together immediately below it instead of leaving a hole.
  const rows=[];
  let waiting=null;
  for(const tile of visible){
   if(tile.classList.contains('unfolded'))rows.push(tile);
   else if(waiting){rows.push(waiting,tile);waiting=null}
   else waiting=tile;
  }
  if(waiting)rows.push(waiting);
  rows.forEach((n,i)=>n.style.setProperty('--phone-order',i));
  deck.dataset.cards=visible.length;
  deck.dataset.expanded=visible.filter(n=>n.classList.contains('unfolded')).length;
 }
 function cancelShifts(){
  for(const effect of shifts.values())effect.cancel();
  shifts.clear();
 }
 function glide(node,frames,duration){
  const effect=node.animate(frames,{duration,easing:'cubic-bezier(.35,.02,.22,1)'});
  shifts.set(node,effect);
  effect.onfinish=()=>{if(shifts.get(node)===effect)shifts.delete(node)};
 }
 function stop(r){
  for(const a of r.effects)a.cancel();
  r.effects=[];r.wrap.classList.remove('turning');
  for(const key of ['height','width','left'])r.wrap.style.removeProperty('--departing-'+key);
 }
 function flip(r,open,focus=false,animate=true){
  if(!r||r.open===open)return;
  const {wrap,rotor,front,back,close}=r;
  const deck=wrap.parentElement;
  const moving=animate&&canMove()&&wrap.offsetWidth&&wrap.animate;
  const old=new Map();
  if(moving){
   const peers=[...deck.children, ...deck.parentElement.querySelectorAll(':scope>aside,:scope>footer')];
   for(const n of peers)if(n.offsetWidth)old.set(n,n.getBoundingClientRect());
   cancelShifts();
  }
  stop(r);resetTilt(r);
  r.open=open;
  wrap.classList.toggle('unfolded',open);
  arrange(deck);
  front.setAttribute('aria-expanded',String(open));
  front.inert=open;back.inert=!open;
  const destination=focus?wrap.getBoundingClientRect().top:0;
  if(moving){
   // Measure once after grid placement, then animate transforms instead of layout.
   const before=old.get(wrap),after=wrap.getBoundingClientRect();
   const boxes=Array.from(old,([n,from])=>[n,from,n.getBoundingClientRect()]);
   wrap.style.setProperty('--departing-height',before.height+'px');
   wrap.style.setProperty('--departing-width',before.width+'px');
   wrap.style.setProperty('--departing-left',(after.width-before.width)/2+'px');
   wrap.classList.add('turning');
   const frame=(angle,scale,roll,offset)=>({
    transform:'rotateZ('+roll+'deg) rotateY('+angle+'deg) scale('+scale+')',offset
   });
   const timing={duration:880,direction:open?'normal':'reverse',easing:'cubic-bezier(.34,.06,.66,.94)',fill:'both'};
   const spin=rotor.animate([
    frame(0,1,0,0),frame(-42,.937,-1,.24),frame(-90,.89,-2,.5),
    frame(-138,.937,-1,.76),frame(-180,1,0,1)
   ],timing);
   // Hold each face at its own natural size so that text never stretches.
   const dx=before.left-after.left+(before.width-after.width)/2;
   const dy=before.top-after.top;
   const travel=wrap.animate([
    {transform:'translate('+dx+'px,'+dy+'px)'},
    {transform:'translate(0,0)'}
   ],{duration:timing.duration,easing:'cubic-bezier(.44,.02,.24,1)'});
   for(const [n,from,to] of boxes){
    if(n===wrap||!to.width||!to.height)continue;
    const x=from.left-to.left,y=from.top-to.top;
    const k=n.matches('.turn-slot:not(.unfolded)')?from.width/to.width:1;
    if(Math.abs(x)+Math.abs(y)<.5&&Math.abs(1-k)<.002)continue;
    glide(n,[{transformOrigin:'0 0',transform:'translate('+x+'px,'+y+'px) scale('+k+')'},
             {transformOrigin:'0 0',transform:'translate(0,0) scale(1)'}],730);
   }
   r.effects=[spin,travel];
   spin.onfinish=()=>{if(r.effects[0]===spin)stop(r)};
  }
  if(focus){
   (open?close:front).focus({preventScroll:true});
   const top=destination;
   if(top<0||top+Math.min(160,wrap.offsetHeight)>innerHeight-76)
    window.scrollBy({top:top-20,behavior:moving?'smooth':'instant'});
  }
 }
 function add(original,i,icon){
  let back=original;
  if(original.tagName==='DETAILS'){
   const heading=make('h2','');
   heading.textContent=original.querySelector('summary').textContent;
   original.querySelector('summary').remove();
   back=make('article','card');
   if(original.id)back.id=original.id==='compare'?'comparisonPanel':original.id;
   back.append(heading,...Array.from(original.childNodes));original.replaceWith(back);
  }
  const name=back.querySelector('h2').textContent.trim();
  const wrap=make('div','turn-slot'),tilt=make('div','turn-plane');
  const rotor=make('div','turn-rotor');
  const front=make('button','turn-cover'),close=make('button','turn-close');
  const title=make('span','turn-name'),mark=make('span','turn-mark');
  title.textContent=name;
  mark.innerHTML=glyph;
  front.innerHTML='<svg class="turn-icon" aria-hidden="true"><use href="#'+icon+'"/></svg>';
  front.append(title,art(i),mark);front.type=close.type='button';
  front.setAttribute('aria-expanded','false');front.title='Flip to open';
  if(!back.id)back.id='panel-'+records.size;
  front.setAttribute('aria-controls',back.id);
  close.innerHTML=glyph;close.title='Flip back';close.setAttribute('aria-label','Flip back: '+name);
  back.classList.add('turn-content');back.inert=true;
  back.before(wrap);wrap.append(tilt);tilt.append(rotor);rotor.append(front,back);back.prepend(close);
  const r={wrap,tilt,rotor,front,back,close,open:false,effects:[]};
  records.set(back,r);
  front.onclick=()=>{if(!r.effects.length)flip(r,true,true)};
  close.onclick=()=>{if(!r.effects.length)flip(r,false,true)};
  back.addEventListener('click',e=>{
   if(!r.open||r.effects.length||e.defaultPrevented||e.target.closest('a,button,input,label,select,textarea,summary,table,.scroll,.editor,.submission,[role="button"],code,progress,[contenteditable]'))return;
   if(window.getSelection()?.isCollapsed===false)return;
   flip(r,false,true);
  });
  wrap.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&r.open&&!r.effects.length&&!e.target.closest('input,textarea,select')&&!document.querySelector('dialog[open]')){
    e.preventDefault();flip(r,false,true);
   }
  });
  wrap.addEventListener('pointermove',e=>{
   if(e.pointerType!=='mouse'||!hover.matches||!canMove()||r.effects.length||e.buttons)return;
   if(back.matches(':focus-within')&&back.querySelector('input:focus,select:focus,textarea:focus'))return resetTilt(r);
   cancelAnimationFrame(r.raf);
   r.raf=requestAnimationFrame(()=>{
    const box=wrap.getBoundingClientRect();if(!box.width||!box.height)return;
    const X=Math.max(0,Math.min(1,(e.clientX-box.left)/box.width)),Y=Math.max(0,Math.min(1,(e.clientY-box.top)/box.height));
    const k=r.open ? .32 : 1;
    tilt.style.transform='rotateX('+((.5-Y)*4*k)+'deg) rotateY('+((X-.5)*Math.min(4,2200/box.width)*k)+'deg)';
    front.style.setProperty('--spotX',X*100+'%');front.style.setProperty('--spotY',Y*100+'%');
   });
  },{passive:true});
  for(const evt of ['pointerleave','pointercancel','focusin'])wrap.addEventListener(evt,()=>resetTilt(r));
  new MutationObserver(()=>{
   wrap.hidden=back.hidden;
   arrange(wrap.parentElement);
   if(back.hidden){stop(r);flip(r,false,false,false)}
  }).observe(back,{attributes:true,attributeFilter:['hidden']});
  wrap.hidden=back.hidden;
 }
 for(const [view,icons] of Object.entries(symbols)){
  el(view).classList.add('turn-deck');
  el(view).querySelectorAll('.card').forEach((card,i)=>{
   let icon=icons[i]||'stack';
   const h=card.querySelector('h2,summary').textContent;
   if(/phone/i.test(h))icon='wave';
   if(/workspace|privacy|withdraw|consent/i.test(h))icon='shield';
   if(/learn|retraining/i.test(h))icon='learnIcon';
   if(/report|evaluation/i.test(h))icon='chart';
   add(card,i,icon);
  });
  arrange(el(view));
 }
 function reveal(target){
  const card=target?.closest('.turn-content'),r=records.get(card);
  if(!r||card.hidden)return;
  r.wrap.hidden=false;flip(r,true);
 }
 function calm(){if(!canMove())cancelShifts();for(const r of records.values()){resetTilt(r);if(!canMove())stop(r)}}
 new MutationObserver(calm).observe(el('pause'),{attributes:true,attributeFilter:['aria-label']});
 motion.addEventListener('change',calm);
 addEventListener('hashchange',()=>{
  cancelShifts();
  for(const r of records.values()){stop(r);resetTilt(r);flip(r,false,false,false)}
 });
 addEventListener('fire',()=>reveal(el('output')));
 return {reveal};
})();

