'use strict';
const el=id=>document.getElementById(id);
const labels=['Neutral','Stress','Depression'];
const samples=['The library opens at nine and I am returning two books.',
  'Three deadlines are coming up and I feel overwhelmed by the workload.',
  'For weeks I have felt empty and lost interest in things I used to enjoy.'];
const input=el('passage'), run=el('run'), statusLine=el('status');
let request, current='', count=0;
const centers=labels.map(()=>new Map());
const choices=[], bars=[];
function button(parent,name,action){
  const b=document.createElement('button');
  b.textContent=name;b.onclick=action;el(parent).append(b);return b;
}
labels.forEach((name,i)=>{
  button('examples',name,()=>{input.value=samples[i];edit();input.focus()});
  choices.push(button('choices',name,()=>teach(i)));
  const row=document.createElement('div');
  row.innerHTML='<span>—</span>'+name+'<progress aria-label="'+name+'" max="100" value="0"></progress>';
  row.style.setProperty('--color',['#92f6d5','#ffbd77','#b8a0ff'][i]);
  el('bars').append(row);bars.push(row);
});
function vector(text){
  const v=new Map();
  for(const word of text.toLowerCase().match(/[a-z]+/g)||[]) v.set(word,(v.get(word)||0)+1);
  const norm=Math.hypot(...v.values());
  for(const [key,n] of v)v.set(key,n/norm);
  return v;
}
function teach(i){
  if(!current || count>=100)return;
  const v=vector(current);
  if(!v.size){el('adapt').textContent='Use English words for this experiment.';return}
  for(const [key,n] of v)centers[i].set(key,(centers[i].get(key)||0)+n);
  el('updates').textContent='· '+(++count)+' / 100';
  choices.forEach(b=>b.disabled=true);
  el('adapt').textContent='Learned one '+labels[i]+' example in this tab. '+(count===100?'Reset to start over.':'Analyze another passage to compare.');
}
function compare(){
  if(!count)return;
  const v=vector(current);
  const sims=centers.map(c=>{
    let dot=0,length=0;
    for(const [k,x] of c){dot+=x*(v.get(k)||0);length+=x*x}
    return dot/(Math.sqrt(length)||1);
  });
  const best=Math.max(...sims);
  el('adapt').textContent=centers.filter(c=>c.size).length<2?'Teach at least two different labels to compare.':
    best<0.2||sims.filter(x=>Math.abs(best-x)<0.0001).length>1?'No clear match in this tab.':
    'Experimental tab prediction · '+labels[sims.indexOf(best)]+' (similarity '+best.toFixed(2)+')';
}
el('reset').onclick=()=>{
  centers.forEach(c=>c.clear());count=0;el('updates').textContent='';
  el('adapt').textContent='All learned examples removed.';
  choices.forEach(b=>b.disabled=!current);
};
function edit(){
  request?.abort();request=null;current='';
  el('count').textContent=input.value.length+' / 1500';
  el('result').textContent='Waiting for text';
  statusLine.textContent=el('adapt').textContent='';
  bars.forEach(row=>{row.firstChild.textContent='—';row.lastChild.value=0});
  choices.forEach(b=>b.disabled=true);run.disabled=!input.value.trim();
}
input.oninput=edit;
el('model').onchange=edit;
el('clear').onclick=()=>{input.value='';edit();input.focus()};
window.addEventListener('pagehide',()=>{el('reset').click();input.value='';edit()});
edit();

run.onclick=async()=>{
  const text=input.value.trim();
  if(!text)return;
  edit();
  const controller=request=new AbortController();
  const timer=setTimeout(()=>controller.abort(),15000);
  run.disabled=true;statusLine.textContent='Analyzing…';
  try{
    const response=await fetch('/predict',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({text,model:el('model').value||'svm'}),signal:controller.signal});
    if(!response.ok)throw Error(String(response.status));
    const data=await response.json();
    if(controller!==request)return;
    current=text;
    el('result').textContent='Closest label · '+data.label;
    bars.forEach((row,i)=>{const n=data.scores[labels[i]];row.firstChild.textContent=n+'%';row.lastChild.value=n});
    choices.forEach(b=>b.disabled=count>=100);compare();
    statusLine.textContent=data.model+' · '+data.version;
  }catch(err){
    if(controller===request)statusLine.textContent=err.message==='429'?'Busy. Retry in a few seconds.':
      err.message==='503'?'Model offline. Try again later.':'Analysis failed or timed out. Please retry.';
  }finally{
    clearTimeout(timer);
    if(controller===request){request=null;run.disabled=false}
  }
};
el('download').onclick=()=>{
  const csv=[...document.querySelectorAll('#research .metrics + .grid tr')].map(row=>[...row.cells].map(c=>c.textContent.replace('—','').replace(' ↓','')).join(',')).join('\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));
  a.download='baseline-errors.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};

// Draw a layered field of signal traces. Pause off screen or when motion is reduced.
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let w,h,x=0,y=0,dx=0,dy=0,visible=false,frame,last=0;
function draw(t){
  ctx.clearRect(0,0,w,h);
  const offset=reduced.matches?0:Math.min(scrollY,600)*.09;
  for(let i=0;i<80;i++){
    const a=i/79,phase=a*4.6+t*.0004;
    ctx.beginPath();
    for(let j=0;j<=180;j++){
      const u=j/180,s=(u-.55)*7;
      const envelope=Math.exp(-s*s*.27);
      const wave=Math.sin(s*1.65+phase)*.245+Math.cos(s*2.7-phase*.45)*.067;
      ctx.lineTo(u*w+x*(a-.5)*44,h*(.5+(a-.5)*.32+wave*envelope)+y*a*28+offset*(.2+a));
    }
    ctx.strokeStyle='hsla('+(260-a*100)+',88%,73%,'+(.3+.45*a)+')';
    ctx.lineWidth=.9;ctx.stroke();
  }
}
function tick(t){
  if(t-last>=32){x+=(dx-x)*.09;y+=(dy-y)*.09;draw(t);last=t}
  frame=requestAnimationFrame(tick);
}
function start(){
  cancelAnimationFrame(frame);
  if(reduced.matches){x=y=0;draw(0)}
  else if(visible&&!document.hidden)frame=requestAnimationFrame(tick);
}
function resize(){
  w=canvas.clientWidth;h=canvas.clientHeight;
  const r=Math.min(devicePixelRatio,1.5);
  canvas.width=w*r;canvas.height=h*r;ctx.setTransform(r,0,0,r,0,0);draw(0);
}
resize();addEventListener('resize',resize);
addEventListener('pointermove',e=>{dx=e.clientX/innerWidth*2-1;dy=e.clientY/innerHeight*2-1});
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;start()}).observe(canvas);
document.addEventListener('visibilitychange',start);reduced.addEventListener('change',start);

const names={svm:'TF-IDF + LinearSVC',bilstm:'BiLSTM',distilbert:'DistilBERT'};
function makeTable(id,headers,rows){
  const table=el(id);
  table.textContent='';
  [headers,...rows].forEach((values,i)=>{
    const tr=table.insertRow();
    values.forEach((v,j)=>{
      const cell=document.createElement(!i||!j?'th':'td');
      cell.textContent=v;
      if(i===j && i)cell.className='diag';
      tr.append(cell);
    });
  });
}
function showStudy(data){
  const inspect=el('inspect');
  const sum=arr=>arr.reduce((x,y)=>x+y,0);
  el('evalmeta').textContent=sum(data.sizes.test)+' held-out passages · Split ID '+data.split_id.slice(0,12)+' · Teaching examples excluded';
  makeTable('splits',['Split',...labels,'Total'],Object.entries(data.sizes).map(([s,a])=>[s,...a,sum(a)]));
  for(const [id,name] of Object.entries(names)){
    const result=data.models[id], row=document.createElement('div');
    const score=document.createElement('span');
    score.textContent=result?result.macro_f1.toFixed(4):'No report';
    row.append(score,name);
    if(result){
      const progress=document.createElement('progress');
      progress.value=result.macro_f1;progress.max=1;progress.setAttribute('aria-label',name+' macro F1');
      progress.style.setProperty('--color',{svm:'#92f6d5',bilstm:'#b8a0ff',distilbert:'#ffbd77'}[id]);
      row.append(progress);inspect.add(new Option(name,id));
      if(result.validation){
        const p=document.createElement('p');
        p.textContent=name+' · Validation macro F1 by epoch · '+result.validation.map(n=>n.toFixed(4)).join(' / ');
        el('history').append(p);
      }
    }
    el('comparison').append(row);
  }
  inspect.onchange=()=>{
    const record=data.models[inspect.value];
    el('evaltitle').textContent=(record.accuracy*100).toFixed(2)+'% accuracy';
    el('epoch').textContent='Macro recall '+record.macro_recall.toFixed(4)+(record.best_epoch?' · Best epoch '+record.best_epoch:' · Linear baseline');
    makeTable('evaltable',['Actual',...labels],record.matrix.map((row,i)=>[labels[i],...row]));
    makeTable('classmetrics',['Class','Precision','Recall','F1'],record.classes.map((c,i)=>
        [labels[i],c.precision.toFixed(3),c.recall.toFixed(3),c.f1.toFixed(3)]));
  };
  inspect.onchange();el('verified').hidden=false;
}
async function evaluation(){
  try{
    const state=await (await fetch('/health')).json();
    if(!state.ready&&!input.value)statusLine.textContent='Model offline. Research results are still available.';
    if(state.ready && state.models){
      const pick=el('model');
      pick.textContent='';
      for(const [id,name] of Object.entries(state.models))pick.add(new Option(name,id));
      pick.disabled=pick.options.length<2;
    }
    if(!state.evaluation)return;
    const data=await (await fetch('/web/study.json')).json();
    if(data.version===state.version)showStudy(data);
  }catch{if(!input.value)statusLine.textContent='Could not load the current study. The original report is below.'}
}
evaluation();
