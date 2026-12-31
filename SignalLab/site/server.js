const secretHeaders={'Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
function json(value,status=200){return Response.json(value,{status,headers:secretHeaders})}
function fail(status,message){throw Object.assign(new Error(message),{statusCode:status})}
async function hash(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('')}
const chunk=8388608;
const privatePath=(id,n)=>'models/'+id+'/'+n;
async function parse(req,limit){
 if(!req.headers.get('content-type')?.startsWith('application/json'))fail(415,'Expected JSON.');
 const text=await req.text();if(text.length>limit)fail(413,'Request too large.');
 try{const value=JSON.parse(text);if(value&&typeof value==='object')return value}catch{}
 fail(400,'Invalid request.');
}
function bundleOK(b){
 if(b?.format!=='SLP1'||!Number.isInteger(b.size)||b.size<65536||b.size>350000000)return false;
 let off=65536;
 for(const name of ['bilstm','distilbert','main']){
  const a=b.sections?.[name];if(!a||a[0]!==off||!Number.isInteger(a[1])||a[1]<1)return false;
  off+=a[1];
 }
 return off===b.size&&['svm','bilstm','distilbert'].every(k=>b.summary?.[k]?.review?.matrix?.length===3)
}
const blocked=t=>/@|https?:|www\.|(?:\d[\s().+-]*){5,}|\b(?:my name is|i live at|my address is|call me at|my number is)\b/i.test(t);
const day=()=>Math.floor(Date.now()/86400000);
function words(s){return [...new Set(s.toLowerCase().match(/[a-z]{2,}/g)||[])].slice(0,120)}
// Rebuild an auxiliary multinomial classifier only from currently approved examples.
// Never send its vocabulary or underlying records to a participant.
function learn(rows){
 const n=[0,0,0],counts=[new Map(),new Map(),new Map()],tot=[0,0,0],vocab=new Set();
 for(const row of rows){
  const i=row.target;n[i]++;
  const tokens=words(row.passage);
  tokens.push('score_'+[row.a,row.b,row.c].indexOf(Math.max(row.a,row.b,row.c)));
  for(const w of tokens){counts[i].set(w,(counts[i].get(w)||0)+1);tot[i]++;vocab.add(w)}
 }
 const ready=n.every(x=>x>=5);
 function guess(row){
  const input=words(row.passage).filter(t=>vocab.has(t));
  input.push('score_'+[row.a,row.b,row.c].indexOf(Math.max(row.a,row.b,row.c)));
  const log=counts.map((m,i)=>input.reduce((s,t)=>s+Math.log(((m.get(t)||0)+1)/(tot[i]+vocab.size)),0));
  return log.indexOf(Math.max(...log));
 }
 return {n,ready,guess}
}
const publicFiles=new Set(['/','/style.css','/lab.js','/engine.js','/pilot.json','/manifest.webmanifest',
 '/icon-192.png','/icon-512.png','/phone.svg','/sw.js','/DM-Sans-LICENSE.txt','/DMSans_400Regular.woff','/DMSans_700Bold.woff']);
function asset(path){
 if(path==='/pilot.json'&&!assets[path])return json({error:'Public pilot not included in this build.'},503);
 const [mime,encoded]=assets[path];
 const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
 return new Response(data,{headers:{...secretHeaders,'Content-Type':mime,'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"}})
}
function clean(x){
 return x.normalize('NFKC').toLowerCase().replace(/ß/g,'ss').replace(/’/g,"'").replace(/https?:\/\/\S+|www\.\S+/gu,' ').replace(/([\p{L}\p{N}])'(?=[\p{L}\p{N}])/gu,'$1').match(/[\p{L}\p{N}]+/gu)?.join(' ')||'';
}
const f32=n=>new Float32Array(n);
function lexical(s,dict,idf,char){
 const counts=new Map(),words=s.split(' ');
 function add(word){
  const i=dict.get(word);if(i!==undefined)counts.set(i,(counts.get(i)||0)+1);
 }
 if(!char){
  words.forEach((w,i)=>{add(w);if(i)add(words[i-1]+' '+w)});
 }else{
  for(let w of words){
   const t=Array.from(' '+w+' ');
   for(let n=3;n<=5;n++){
    for(let j=0;j<=t.length-n;j++)add(t.slice(j,j+n).join(''));
    if(n>=t.length)break;
   }
  }
 }
 let a=0;
 for(const [k,n] of counts){const v=(1+Math.log(n))*idf[k];counts.set(k,v);a+=v*v}
 for(const [k,v] of counts)counts.set(k,v/Math.sqrt(a));
 return counts;
}
function dense(x,W,b,d){
 const m=b.length,out=f32(x.length/d*m);
 for(let j=0;j<m;j++){
  const k=j*d;
  for(let i=0,r=j;i<x.length;i+=d,r+=m){
   let z=b[j];
   for(let h=0;h<d;h+=4)z+=x[i+h]*W[k+h]+x[i+h+1]*W[k+h+1]+x[i+h+2]*W[k+h+2]+x[i+h+3]*W[k+h+3];
   out[r]=z;
  }
 }
 return out;
}
function bi(s,t,v){
 const ids=s.split(' ').slice(0,128).map(w=>Object.hasOwn(v,w)?v[w]:1);
 const sig=x=>1/(1+Math.exp(-x)),out=f32(256);
 for(let dir=0;dir<2;dir++){
  const get=k=>t['lstm.'+k+'_l0'+(dir?'_reverse':'')];
  const H=f32(128),C=f32(128);
  for(const i of dir?ids.slice().reverse():ids){
   const x=t['embedding.weight'].subarray(i*128,i*128+128);
   const z=dense(x,get('weight_ih'),get('bias_ih'),128);
   const y=dense(H,get('weight_hh'),get('bias_hh'),128);
   for(let j=0;j<512;j++)z[j]+=y[j];
   for(let j=0;j<128;j++){
    C[j]=sig(z[j+128])*C[j]+sig(z[j])*Math.tanh(z[j+256]);
    H[j]=sig(z[j+384])*Math.tanh(C[j]);
    out[dir*128+j]+=H[j]/ids.length;
   }
  }
 }
 return out;
}
function tokenize(s,v){
 const ids=[v['[CLS]']];
 for(let w of s.normalize('NFD').replace(/\p{Mn}/gu,'').split(' ')){
  let bits=[],a=0;
  if(w.length>100){ids.push(v['[UNK]']);continue}
  while(a<w.length){
   let b=w.length;
   while(b>a&&!Object.hasOwn(v,(a?'##':'')+w.slice(a,b)))b--;
   if(b===a){bits=[v['[UNK]']];break}
   bits.push(v[(a?'##':'')+w.slice(a,b)]);a=b;
  }
  ids.push(...bits);
 }
 return ids.slice(0,255).concat(v['[SEP]']);
}
async function bert(s,v,read){
 let t={};
 const ids=tokenize(s,v),n=ids.length,d=768;
 function layernorm(x,k){
  const W=t[k+'.weight'],B=t[k+'.bias'];
  for(let i=0;i<x.length;i+=d){
   let a=0,q=0;for(let j=i;j<i+d;j++){a+=x[j];q+=x[j]*x[j]}
   a/=d;const f=1/Math.sqrt(Math.max(0,q/d-a*a)+1e-12);
   for(let j=0;j<d;j++)x[i+j]=W[j]*(x[i+j]-a)*f+B[j];
  }
  return x;
 }
 function linear(x,k){const W=t[k+'.weight'],b=t[k+'.bias'];return dense(x,W,b,W.length/b.length)}
 let x=f32(n*d);
 t=await read("embeddings.",ids);
 ids.forEach((id,i)=>{for(let j=0;j<d;j++)x[i*d+j]=t['embeddings.word_embeddings.weight'][i*d+j]+t['embeddings.position_embeddings.weight'][i*d+j]});
 layernorm(x,'embeddings.LayerNorm');
 for(let l=0;l<6;l++){
  const p='transformer.layer.'+l+'.',a=p+'attention.';
  t=await read(p);
  const Q=linear(x,a+'q_lin'),K=linear(x,a+'k_lin'),V=linear(x,a+'v_lin');
  let y=f32(n*d),r=f32(n);
  for(let i=0;i<n;i++)for(let h=0;h<768;h+=64){
   let max=-Infinity;const I=i*d+h;
   for(let j=0;j<n;j++){
    const J=j*d+h;let sum=0;
    for(let k=0;k<64;k++)sum+=Q[I+k]*K[J+k];
    r[j]=sum/8;max=Math.max(max,r[j]);
   }
   let Z=0;for(let j=0;j<n;j++){r[j]=Math.exp(r[j]-max);Z+=r[j]}
   for(let j=0;j<n;j++){
    const J=j*d+h,w=r[j]/Z;
    for(let k=0;k<64;k++)y[I+k]+=w*V[J+k];
   }
  }
  y=linear(y,a+'out_lin');
  for(let i=0;i<y.length;i++)y[i]+=x[i];
  layernorm(y,p+'sa_layer_norm');
  let z=linear(y,p+'ffn.lin1');
  for(let i=0;i<z.length;i++){
   const u=z[i]/Math.SQRT2,m=1/(1+.3275911*Math.abs(u));
   const erf=1-(((((1.061405429*m-1.453152027)*m)+1.421413741)*m-.284496736)*m+.254829592)*m*Math.exp(-u*u);
   z[i]*=.5*(1+Math.sign(u)*erf);
  }
  x=linear(z,p+'ffn.lin2');
  for(let i=0;i<x.length;i++)x[i]+=y[i];
  layernorm(x,p+'output_layer_norm');
 }
 t=await read('pre_classifier.');
 return linear(x.subarray(0,d),'pre_classifier').map(x=>Math.max(0,x));
}
async function classify(key,text,model,read){
 const termMaps=model.termMaps;
 const name=key==='pilot'?'svm':key,s=clean(text);
 if(!s)fail(422,'Enter a passage with English words.');
 const h=model.heads[name],scores=h.bias.slice();
 let count=0,offset=0,norm=0;
 for(let i=0;i<2;i++){
  const weight=i?h.ratio:1;
  if(!weight)continue;
  const [v,idf]=model.features[i],vec=lexical(s,termMaps[i],idf,i);
  if(vec.size)norm+=weight*weight;
  count+=vec.size;
  for(const [j,x] of vec)for(let k=0;k<3;k++)scores[k]+=h.coef[k][offset+j]*x*weight;
  offset+=v.length;
 }
 if(!count)fail(422,'No familiar words. Try a longer English passage.');
 if(h.scale){
  const v=model[name].vocabulary;
  const hidden=name==='bilstm'?bi(s,await read(''),v):await bert(s,v,read);
  let d=0;for(let x of hidden)d+=x*x;
  if(d){norm+=h.scale*h.scale;for(let j=0;j<hidden.length;j++)for(let k=0;k<3;k++)scores[k]+=h.coef[k][offset+j]*hidden[j]*h.scale/Math.sqrt(d)}
 }
 const raw=scores.map((v,i)=>h.bias[i]+(v-h.bias[i])/Math.sqrt(norm));
 if(!raw.every(Number.isFinite))throw Error('Invalid model output.');
 const vals=raw.map(v=>Math.exp(v-Math.max(...raw))),sum=vals.reduce((a,b)=>a+b);
 return {raw,scores:vals.map(v=>Math.round(v/sum*1000)/10),index:raw.indexOf(Math.max(...raw))};
}

// Inference never returns the pack, features, hidden states, run ID or raw logits.
const tuned=['svm','bilstm','distilbert'];
let warm=null,busy=false;
async function copyRange(env,id,start,target){
 // Pack chunks are independent. Read at most four concurrently.
 if(target.length>chunk-(start%chunk)){
  const pieces=[];
  for(let i=0;i<target.length;){
   const n=Math.min(chunk-((start+i)%chunk),target.length-i);
   pieces.push([start+i,target.subarray(i,i+n)]);i+=n;
  }
  for(let i=0;i<pieces.length;i+=4)await Promise.all(pieces.slice(i,i+4).map(args=>copyRange(env,id,...args)));
  return;
 }
 let i=0;
 while(i<target.length){
  const index=Math.floor((start+i)/chunk),offset=(start+i)%chunk;
  const length=Math.min(chunk-offset,target.length-i);
  const obj=await env.BUCKET.get(privatePath(id,index),{range:{offset,length}});
  if(!obj)throw Error('Missing section');
  const reader=obj.body.getReader();
  const stop=i+length;
  for(;;){
   const part=await reader.read();if(part.done)break;
   if(i+part.value.length>stop)throw Error('Section overrun');
   target.set(part.value,i);i+=part.value.length;
  }
  if(i!==stop)throw Error('Truncated section');
 }
}
async function loadMain(env,cfg){
 if(warm?.run===cfg.id)return warm;
 warm=null;
 const [offset,size]=cfg.sections.main;
 if(size>24000000)throw Error('Export exceeds inference memory budget');
 const bytes=new Uint8Array(size);await copyRange(env,cfg.id,offset,bytes);
 const m=JSON.parse(new TextDecoder().decode(bytes));
 m.termMaps=m.features.map(([v])=>new Map(v.map((term,i)=>[term,i])));
 m.features=m.features.map(([v,idf])=>[{length:v.length},new Float64Array(idf)]);
 for(const h of Object.values(m.heads))h.coef=h.coef.map(row=>new Float64Array(row));
 m.run=cfg.id;warm=m;return m;
}
function readerFor(env,cfg,key,m){
 if(key==='svm')return null;
 const [base,total]=cfg.sections[key],dir=m[key].tensors;
 const buffer=new ArrayBuffer(key==='bilstm'?total:29*1024*1024);
 return async(prefix,ids)=>{
  const t=Object.create(null),word='embeddings.word_embeddings.weight';
  const items=Object.entries(dir).filter(([k])=>k.startsWith(prefix)&&k!==word);
  const first=Math.min(...items.map(([,v])=>v[0]));
  let end=first;
  for(const [k,[pos,shape]] of items){
   const n=shape.reduce((a,b)=>a*b,1);
   end=Math.max(end,pos+n*4);t[k]=new Float32Array(buffer,pos-first,n);
  }
  if(!items.length||first<0||end>total||end-first>buffer.byteLength)throw Error('Tensor bounds');
  // A single scratch buffer is reused after each transformer block.
  await copyRange(env,cfg.id,base+first,new Uint8Array(buffer,0,end-first));
  if(ids){
   const stride=768*4,rows=dir[word][1][0],table=base+dir[word][0];
   const vectors=new Map(),sorted=[...new Set(ids)].sort((a,b)=>a-b),groups=[];
   for(const i of sorted){
    if(!Number.isInteger(i)||i<0||i>=rows)throw Error('Token out of range');
    const last=groups.at(-1);
    if(last&&i-last[0]<256)last.push(i);else groups.push([i]);
   }
   for(let n=0;n<groups.length;n+=4)await Promise.all(groups.slice(n,n+4).map(async group=>{
    const start=group[0],buf=new Uint8Array((group.at(-1)-start+1)*stride);
    await copyRange(env,cfg.id,table+start*stride,buf);
    for(const i of group)vectors.set(i,new Float32Array(buf.buffer,(i-start)*stride,768).slice());
   }));
   t[word]=f32(ids.length*768);
   ids.forEach((id,i)=>t[word].set(vectors.get(id),i*768));
  }
  return t;
 };
}
async function predictBase(env,cfg,key,text){
 if(busy)fail(429,'The model is busy. Please retry in a moment.');
 busy=true;
 try{
  const m=await loadMain(env,cfg);
  const result=await classify(key,text,m,readerFor(env,cfg,key,m));
  if(text===m.probe&&result.raw.some((x,i)=>Math.abs(x-m.heads[key].expected[i])>=.006))
   fail(503,'Model verification failed. Use a local pilot.');
  return result;
 }catch(e){
  if(e.statusCode)throw e;
  fail(503,'This model could not finish. Try a local pilot or retry shortly.');
 }finally{busy=false}
}
function sameSite(request,url){
 if(request.headers.get('x-lab')!=='1'||(request.headers.has('origin')&&request.headers.get('origin')!==url.origin)
    ||(request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin'))fail(403,'Use this site.');
}
async function smallJSON(request){
 const mime=request.headers.get('content-type')?.split(';')[0];
 if(mime!=='application/json'||!request.body)fail(415,'Expected JSON.');
 const reader=request.body.getReader(),dec=new TextDecoder();let txt='',bytes=0;
 for(;;){
  const {value,done}=await reader.read();if(done)break;
  bytes+=value.length;if(bytes>8500)fail(413,'Use a shorter passage.');
  txt+=dec.decode(value,{stream:true});
 }
 try{const obj=JSON.parse(txt+dec.decode());if(obj&&!Array.isArray(obj)&&typeof obj==='object')return obj}catch{}
 fail(400,'Invalid request.');
}
const throttles=new Map();
const ephemeral=()=>crypto.randomUUID();
let rateSalt;
async function budget(req,kind,cost){
 rateSalt??=ephemeral();const group=await hash(rateSalt+kind+'|'+(req.headers.get('cf-connecting-ip')||'shared'));
 const now=Date.now(),bucket=throttles.get(group)||{t:now,n:60};
 bucket.n=Math.min(60,bucket.n+(now-bucket.t)/1600);bucket.t=now;
 if(bucket.n<cost)fail(429,'Too many requests. Please wait a minute.');
 bucket.n-=cost;
 if(throttles.size>1500)throttles.clear();
 throttles.set(group,bucket);
 if(throttles.size%16===0)for(const [k,v] of throttles)if(now-v.t>120000)throttles.delete(k);
}

// Protocol 2. Only a confirmed, edited example is stored. Research scores
// are always recomputed by the server from the original, uncorrected model.
function validateStudy(d,p){
 if(d.protocol!==2||d.adult!==true||d.consent!==true||!Number.isInteger(d.label)||d.label<0||d.label>2)
  fail(400,'Review the passage, confirm consent and choose a label.');
 const plain=p.normalize('NFKC');
 if(p.length<10||blocked(plain)||/\d{3}|[\u0000-\u0008\u000b-\u001f\u007f]|\b\w+\.(?:com|org|net|in|edu)\b/i.test(plain)||/\b(?:I am|I'm|I’m|called|name is) [A-Z][a-z]+ [A-Z][a-z]+/.test(plain))
  fail(400,'Use 10–1,500 characters and remove names, contact details, links and numbers.');
}
async function submitStudy(sql,cfg,model,p,result,d){
 const receipt=crypto.randomUUID(),today=day();
 const token=await hash('research:'+receipt);
 // Keep each receipt independent. A duplicate never discloses membership.
 await sql('DELETE FROM feedback WHERE day<=?',today-90).run();
 const z=result.scores.map(v=>Math.round(v*10));
 const res=await sql('INSERT INTO feedback(receipt,run,kind,a,b,c,target,day,protocol,passage,signature) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM feedback)<1000 AND (SELECT COUNT(*) FROM feedback WHERE protocol=2 AND day=?)<100 AND EXISTS(SELECT 1 FROM settings WHERE id=1 AND active=?)',
 token,cfg.id,model,...z,d.label,today,2,p,await hash('row:'+receipt),today,cfg.id).run();
 if(!res.meta.changes)fail(409,'The study cannot accept this example right now. Nothing was saved.');
 return json({receipt});
}
async function withdrawStudy(sql,d,request){
 await budget(request,'withdraw',3);
 if(typeof d.receipt!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(d.receipt))
   fail(400,'Paste your full withdrawal receipt.');
 const result=await sql('DELETE FROM feedback WHERE protocol=2 AND receipt=?',await hash('research:'+d.receipt)).run();
 if(!result.meta.changes)fail(404,'Receipt not found or already withdrawn.');
 return json({ok:true});
}
const best=a=>a.indexOf(Math.max(...a));
const soft=x=>{const a=x.map(v=>Math.exp(v-Math.max(...x))),sum=a.reduce((s,v)=>s+v,0);return a.map(v=>v/sum)};
function adjusted(scores,W){
 const f=[1,...scores.map(s=>s/100)];
 return soft(scores.map((q,k)=>Math.log((q+.05)/100)+W[k].reduce((v,w,j)=>v+w*f[j],0)));
}
function trainCalibration(rows){
 const W=Array.from({length:3},()=>[0,0,0,0]);
 for(let step=0;step<60;step++){
  const grad=W.map(row=>row.map(v=>v*.065));
  for(const row of rows){
   const q=adjusted(row.s,W),f=[1,...row.s.map(s=>s/100)];
   for(let k=0;k<3;k++)for(let j=0;j<4;j++)grad[k][j]+=(q[k]-(k===row.y?1:0))*f[j]/rows.length;
  }
  for(let i=0;i<3;i++)for(let j=0;j<4;j++)W[i][j]-=.7*grad[i][j];
 }
 return W;
}
function evaluateHead(rows,W){
 let loss=0;
 const cm=Array.from({length:3},()=>[0,0,0]);
 for(const row of rows){
  const p=W?adjusted(row.s,W):row.s.map(x=>x/100);
  loss-=Math.log(Math.max(.0001,p[row.y]));
  cm[row.y][best(p)]++;
 }
 const f1=cm.map((a,i)=>2*a[i]/(a.reduce((x,y)=>x+y)+cm.reduce((x,y)=>x+y[i],0)));
 return {macro:f1.reduce((a,b)=>a+b)/3,correct:cm.map((r,i)=>r[i]),loss:loss/rows.length};
}
// Immutable, per-run fit keyed solely by the approved label/score snapshot.
// Withdrawal, expiration and review invalidate it on the next request.
const fits=new Map();
async function trained(sql,id,model){
 // Group repeats before splitting so duplicates cannot inflate validation.
 const {results}=await sql('SELECT MIN(id) AS sample,a,b,c,target FROM feedback WHERE run=? AND kind=? AND protocol=2 AND approved=1 AND day>? GROUP BY lower(trim(passage)) HAVING MIN(target)=MAX(target) ORDER BY sample',id,model,day()-90).all();
 const fingerprint=await hash(id+JSON.stringify(results));
 if(fits.get(model)?.key===fingerprint)return fits.get(model);
 const groups=[[],[],[]];
 for(const r of results)groups[r.target].push({y:r.target,s:[r.a/10,r.b/10,r.c/10]});
 const counts=groups.map(g=>g.length);
 const fit={key:fingerprint,counts,weights:null,eligible:false};
 if(counts.every(n=>n>=10)){
  const train=[],test=[];
  groups.forEach(group=>group.forEach((r,i)=>(i%5===0?test:train).push(r)));
  const W=trainCalibration(train),base=evaluateHead(test,null),candidate=evaluateHead(test,W);
  const pass=candidate.macro>=base.macro+.01&&candidate.loss<base.loss&&candidate.correct.every((n,i)=>n>=base.correct[i]);
  Object.assign(fit,{eligible:true,n:train.length,holdout:test.length,baseline:base.macro,candidate:candidate.macro,weights:pass?W:null});
 }
 fits.set(model,fit);
 return fit;
}
async function publicResult(sql,cfg,model,result){
 const fit=cfg.calibrationPaused?null:await trained(sql,cfg.id,model);
 if(!fit?.weights)return json({model,index:result.index,scores:result.scores,calibrated:false});
 const p=adjusted(result.scores,fit.weights);
 return json({model,scores:p.map(v=>Math.round(v*1000)/10),index:best(p),calibrated:true});
}
async function overview(sql,id){
 const stats=[];
 for(const model of tuned){
  const {weights,key,...details}=await trained(sql,id,model);
  stats.push({model,...details,passed:!!weights});
 }
 return stats;
}

// No raw rows, timestamps, receipts, model IDs or free text leave this query.
async function studyReport(sql,url,active){
 const days=Number(url.searchParams.get('days')||90);
 const scope=url.searchParams.get('scope')||'all';
 if(![7,30,90].includes(days)||!['active','all'].includes(scope))fail(400,'Unknown report window.');
 const last=day(),first=last-days+1;
 const {results}=await sql(`SELECT kind, approved,
   CASE WHEN approved=1 THEN target ELSE -1 END AS label,
   CASE WHEN approved<>1 THEN -1 WHEN a>b AND a>c THEN 0 WHEN b>a AND b>c THEN 1 WHEN c>a AND c>b THEN 2 ELSE 3 END AS prediction,
   COUNT(*) AS n
   FROM feedback WHERE protocol=2 AND day BETWEEN ? AND ? AND (?='all' OR run=?)
   GROUP BY 1,2,3,4`,first,last,scope,active).all();
 const counts=Object.fromEntries(tuned.map(k=>[k,{pending:0,matrix:Array.from({length:3},()=>[0,0,0,0])}]));
 for(const row of results){
  if(!tuned.includes(row.kind))continue;
  if(row.approved===1)counts[row.kind].matrix[row.label][row.prediction]+=row.n;
  else counts[row.kind].pending+=row.n;
 }
 const date=n=>new Date(n*86400000).toISOString().slice(0,10);
 return json({from:date(first),to:date(last),scope,counts});
}

async function handle(request,env){
 const url=new URL(request.url),path=url.pathname,post=request.method==='POST';
 if(!post&&request.method!=='GET')fail(405,'Method not allowed.');
 if(!post&&publicFiles.has(path))return asset(path);
 if(!post&&path==='/state')return json({admin:false,canSetup:false,bundle:{id:'pilot'}});
 if(post&&['/predict','/study/submit','/study/withdraw'].includes(path)){
  sameSite(request,url);
  const d=await smallJSON(request),submit=path==='/study/submit';
  const sql=(s,...values)=>values.length?env.DB.prepare(s).bind(...values):env.DB.prepare(s);
  if(path==='/study/withdraw')return withdrawStudy(sql,d,request);
  const model=d.model,passage=typeof d.text==='string'?d.text.trim():'';
  if(!tuned.includes(model)||d.process!==true||!passage||passage.length>1500||!/[a-z]/i.test(passage))fail(400,'Choose a tuned model and use English text.');
  if(submit)validateStudy(d,passage);
  await budget(request,submit?'study':'analysis',submit?12:model==='distilbert'?5:1);
  const chosen=await sql('SELECT active,summary FROM settings WHERE id=1').first();
  if(!chosen?.active||!chosen.summary)fail(503,'No tuned run is available. Select a local pilot.');
  const cfg=JSON.parse(chosen.summary);
  if(cfg.id!==chosen.active||!bundleOK(cfg))fail(503,'No verified model is available.');
  const result=await predictBase(env,cfg,model,passage);
  if(submit)return submitStudy(sql,cfg,model,passage,result,d);
  return await publicResult(sql,cfg,model,result);
 }

 // The existing private installation already has an owner. Never bootstrap
 // a new one from public traffic, even when the settings row is missing.
 const identity=request.headers.get('oai-authenticated-user-id');
 const deny=()=>{
  if(!post&&path==='/owner')return new Response('<!doctype html><html lang="en" class="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Signal Lab | Owner access</title><link rel="stylesheet" href="/style.css"><main class="wrap"><h1>Owner access only</h1><p>Everyone can use the public screener without signing in.</p><a href="/">Open Signal Lab</a> · <a href="/signin-with-chatgpt?return_to=%2Fowner" target="_top">Owner sign-in</a></main></html>',{status:403,headers:{...secretHeaders,'Content-Type':'text/html;charset=utf-8'}});
  fail(403,'Owner access required.');
 };
 if(!identity||path==='/setup')return deny();
 if(post&&(request.headers.get('x-lab')!=='1'||(request.headers.has('origin')&&request.headers.get('origin')!==url.origin)
    ||(request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin')))fail(403,'Use this site.');
 const db=env.DB,sql=(s,...args)=>args.length?db.prepare(s).bind(...args):db.prepare(s);
 const actor=await hash('signed:'+identity);
 const state=await sql('SELECT * FROM settings WHERE id=1 AND manager=?',actor).first();
 if(!state)return deny();
 if(!post&&['/report','/report.js','/report.css'].includes(path))return asset(path);
 if(!post&&path==='/report/data')return studyReport(sql,url,state.active||'pilot');
 if(!post&&['/owner','/owner.js','/owner-engine.js','/SignalLab-Transfer.zip'].includes(path))return asset(path);
 if(path==='/owner/state'||path==='/review'||path==='/review/predict'||path==='/contribute'||path==='/revoke'){
  await sql('DELETE FROM feedback WHERE day<=?',day()-90).run();
 }
 const id=state.active||'pilot';
 const cfg=state.summary?JSON.parse(state.summary):{id:'pilot'};
 if(!post&&path==='/owner/state')return json({admin:true,canSetup:false,bundle:cfg});
 if(path.startsWith('/private/')&&!post){
  const [,_,run,index]=path.split('/');
  if(id==='pilot'||id!==run||!/^\d{1,2}$/.test(index)||+index>=Math.ceil(cfg.size/chunk))fail(404,'Unknown file.');
  const object=await env.BUCKET.get(privatePath(id,+index));
  if(!object)fail(404,'Missing model section.');
  return new Response(object.body,{headers:{...secretHeaders,'Content-Type':'application/octet-stream'}})
 }
 if(path==='/contribute'&&post){
  const d=await parse(request,6000),p=d.text?.trim(),z=d.scores;
  if(d.consent!==true||d.protocol!==1||!Number.isInteger(d.label)||d.label<0||d.label>2||d.run!==id||
     !(id==='pilot'?['pilot','logit']:['svm','bilstm','distilbert']).includes(d.model)||typeof p!=='string'||p.length<5||p.length>1500||blocked(p)||
     !Array.isArray(z)||z.length!==3||!z.every(q=>typeof q==='number'&&q>=0&&q<=100)||Math.abs(z.reduce((a,b)=>a+b,0)-100)>.22)
    fail(400,'Check the passage, consent, label and active model. Remove identifiers.');
  const receipt=crypto.randomUUID();
  const res=await sql('INSERT OR IGNORE INTO feedback(receipt,run,kind,a,b,c,target,day,protocol,passage,signature) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM feedback)<1000',
    await hash(receipt),id,d.model,...z.map(x=>Math.round(x*10)),d.label,day(),1,p,await hash(id+'|'+p.toLowerCase().replace(/\s+/g,' '))).run();
  if(!res.meta.changes)fail(409,'Duplicate passage or inbox full. Nothing added.');
  return json({receipt})
 }
 if(path==='/revoke'&&post){
  const {receipt}=await parse(request,200);
  if(typeof receipt!=='string'||receipt.length!==36)fail(400,'Enter a valid receipt.');
  const r=await sql('DELETE FROM feedback WHERE receipt=?',await hash(receipt)).run();
  if(!r.meta.changes)fail(404,'Receipt unknown or already removed.');
  return json({ok:true})
 }
 if(path==='/begin'&&post){
  const b=await parse(request,50000);if(!bundleOK(b))fail(400,'Not a Signal Lab export.');
  if(state.staged)await env.BUCKET.delete(Array.from({length:state.parts},(_,i)=>privatePath(state.staged,i)));
  const stage=crypto.randomUUID();
  await sql('UPDATE settings SET staged=?,parts=? WHERE id=1',stage,Math.ceil(b.size/chunk)).run();
  return json({stage})
 }
 if(path==='/upload'&&post){
  const index=Number(url.searchParams.get('n'));
  if(!state.staged||url.searchParams.get('stage')!==state.staged||!Number.isInteger(index)||index<0||index>=state.parts)fail(400,'Invalid upload.');
  const bytes=await request.arrayBuffer();
  if(bytes.byteLength>chunk||!bytes.byteLength)fail(413,'Chunk size exceeded.');
  await env.BUCKET.put(privatePath(state.staged,index),bytes);
  return json({ok:true})
 }
 if(path==='/activate'&&post){
  const b=await parse(request,50000);
  if(!state.staged||!bundleOK(b)||b.id!==state.staged||Math.ceil(b.size/chunk)!==state.parts)fail(400,'Invalid upload.');
  for(let i=0;i<state.parts;i++){
    const part=await env.BUCKET.head(privatePath(b.id,i));
    if(part?.size!==Math.min(chunk,b.size-i*chunk))fail(409,'Partial upload. Please retry.');
  }
  const swap=await sql('UPDATE settings SET active=?,summary=?,staged=NULL,parts=NULL WHERE id=1 AND staged=?',b.id,JSON.stringify(b),b.id).run();
  if(!swap.meta.changes)fail(409,'Another upload is active.');
  if(id!=='pilot')await env.BUCKET.delete(Array.from({length:Math.ceil(cfg.size/chunk)},(_,i)=>privatePath(id,i)));
  return json({ok:true})
 }
 if(path==='/review/automatic'&&post){
  const d=await parse(request,200);
  if(typeof d.paused!=='boolean'||id==='pilot')fail(400,'Choose the active run.');
  await sql("UPDATE settings SET summary=json_set(summary,'$.calibrationPaused',?) WHERE id=1 AND active=?",d.paused?1:0,id).run();
  return json({ok:true});
 }
 if(path==='/review'&&post){
  const d=await parse(request,300);
  if(!Number.isSafeInteger(d.id)||!['approve','delete'].includes(d.action))fail(400,'Invalid decision.');
  await sql(d.action==='approve'?'UPDATE feedback SET approved=1 WHERE id=?':'DELETE FROM feedback WHERE id=?',d.id).run();
  await overview(sql,id);
  return json({ok:true});
 }
 if(path==='/review'&&!post){
  const {results}=await sql('SELECT id,protocol,kind,passage,a,b,c,target,approved,day,run FROM feedback ORDER BY id DESC LIMIT 1000').all();
  const learner=learn(results.filter(r=>r.approved&&r.run===id&&r.protocol===1));
  return json({rows:results,counts:learner.n,ready:learner.ready,paused:!!cfg.calibrationPaused,calibration:await overview(sql,id)})
 }
 if(path==='/review/predict'&&post){
  const d=await parse(request,3000);
  if(typeof d.text!=='string'||d.text.length>1500||!Array.isArray(d.scores)||d.scores.length!==3)fail(400,'Invalid example.');
  const {results}=await sql('SELECT passage,a,b,c,target FROM feedback WHERE run=? AND approved=1 AND protocol=1',id).all();
  const learner=learn(results);
  if(!learner.ready)fail(409,'Five approved examples per label are needed.');
  const [a,b,c]=d.scores;
  return json({index:learner.guess({passage:d.text,a,b,c})})
 }
 return json({message:'Not found.'},404);
}
export default {async fetch(request,env){
 try{return await handle(request,env)}catch(e){return json({message:e.statusCode?e.message:'Could not complete this operation. Please retry.'},e.statusCode||500)}
}};

