'use strict';
const $=id=>document.getElementById(id);
const labels=['Neutral','Stress','Depression'];
const names={svm:'SVM',bilstm:'BiLSTM',distilbert:'DistilBERT'};
const ink=['#46d6c1','#ff9c6b','#b399ff'];
const pct=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—';
const sum=a=>a.reduce((n,v)=>n+v,0);
let data,download,seq=0;
function element(type,content){
 const e=document.createElement(type);e.textContent=content;return e;
}
function table(id,rows){
 const t=$(id);t.replaceChildren();
 rows.forEach((row,i)=>{
  const tr=t.insertRow();
  row.forEach((v,j)=>{
   const c=element(i&&j?'td':'th',v);
   if(i&&i===j&&id==='matrix')c.className='hit';
   tr.append(c);
  });
 });
}
function describe({matrix,pending}){
 const distribution=matrix.map(sum),approved=sum(distribution),tie=sum(matrix.map(r=>r[3]));
 const matched=sum(matrix.map((r,i)=>r[i]));
 return {pending,distribution,approved,tie,matched,total:approved+pending,agreement:pct(matched,approved-tie)};
}
function render(){
 if(!data)return;
 const key=$('model').value,keys=key==='all'?Object.keys(names):[key];
 const counts=keys.map(k=>data.counts[k]);
 const matrix=labels.map((_,i)=>[0,1,2,3].map(j=>sum(counts.map(c=>c.matrix[i][j]))));
 const summary=describe({matrix,pending:sum(counts.map(c=>c.pending))});
 const {total,pending,approved,distribution,tie,matched,agreement}=summary;
 const group=names[key]||'All tuned models',scope=data.scope==='active'?'Current run':'All runs';
 $('range').textContent=data.from+' – '+data.to+' UTC · '+group+' · '+scope;
 for(const [id,n] of Object.entries({total,pending,approved,agreement}))$(id).textContent=n;
 $('empty').hidden=approved>0;
 $('empty').textContent=total?'Submissions are awaiting review. Label charts include only approved examples.':'No submissions for this selection. Running an analysis alone does not create a research record.';
 $('bars').replaceChildren();
 labels.forEach((label,i)=>{
  const row=element('div','');row.className='barrow';
  row.append(element('b',label),element('span',distribution[i]+' · '+pct(distribution[i],approved)));
  const rail=element('div','');rail.className='rail';
  const fill=element('div','');fill.style.width=(approved?100*distribution[i]/approved:0)+'%';fill.style.setProperty('--color',ink[i]);
  rail.append(fill);$('bars').append(row,rail);
 });
 table('matrix',[['Label',...labels,'Tie'],...matrix.map((row,i)=>[labels[i],...row])]);
 const results=keys.map(k=>{const d=describe(data.counts[k]);return [names[k],d.total,d.pending,d.approved,d.matched,d.approved-d.tie-d.matched,d.tie,d.agreement]});
 const columns=['Model','Submitted','Pending','Approved','Match','Mismatch','Tie','Agreement'];
 table('byModel',[columns,...results]);
 $('math').textContent=approved>tie?matched+' matches out of '+(approved-tie)+' approved examples with a single highest score.':'Agreement will appear after approval of an example with a single highest score.';
 const header=['From UTC','To UTC','Run filter',...columns,...labels.flatMap(l=>[...labels,'Tie'].map(p=>l+' predicted '+p))];
 const csv=[header,...results.map((r,i)=>[data.from,data.to,scope,...r.slice(0,-1),r.at(-1)==='—'?'':r.at(-1),...counts[i].matrix.flat()])];
 download={name:'SignalLab-'+key+'-'+data.from+'-'+data.to+'.csv',text:csv.map(r=>r.join(',')).join('\r\n')+'\r\n'};
 $('results').hidden=false;$('print').disabled=$('csv').disabled=false;
}
async function refresh(){
 const ticket=++seq;
 $('results').hidden=$('error').hidden=true;$('print').disabled=$('csv').disabled=true;
 data=download=null;$('range').textContent='Refreshing…';
 try{
  const res=await fetch('/report/data?days='+$('days').value+'&scope='+$('scope').value,{cache:'no-store'});
  if(!res.ok)throw Error();
  const values=await res.json();if(ticket!==seq)return;
  data=values;render();
 }catch{
  if(ticket===seq){$('error').hidden=false;$('range').textContent='Report unavailable'}
 }
}
$('days').onchange=$('scope').onchange=$('refresh').onclick=refresh;
$('model').onchange=render;
$('print').onclick=()=>window.print();
$('csv').onclick=()=>{
 if(!download)return;
 const url=URL.createObjectURL(new Blob([download.text],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=download.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
};
$('invite').onclick=()=>{$('copy').textContent='Copy public link';$('invitation').showModal()};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(location.origin+'/');$('copy').textContent='Copied'}catch{$('publicLink').textContent=location.origin+'/'}};
$('close').onclick=()=>$('invitation').close();
window.addEventListener('pagehide',()=>{seq++;data=download=null;$('results').hidden=true});
window.addEventListener('pageshow',event=>{if(event.persisted)refresh()});
refresh();
