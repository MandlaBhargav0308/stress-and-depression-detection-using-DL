'use strict';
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
function bert(s,t,v){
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
 ids.forEach((id,i)=>{for(let j=0;j<d;j++)x[i*d+j]=t['embeddings.word_embeddings.weight'][id*d+j]+t['embeddings.position_embeddings.weight'][i*d+j]});
 layernorm(x,'embeddings.LayerNorm');
 for(let l=0;l<6;l++){
  const p='transformer.layer.'+l+'.',a=p+'attention.';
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
 return linear(x.subarray(0,d),'pre_classifier').map(x=>Math.max(0,x));
}
let model,termMaps,enc={},config;
function init(m){
 model=m;termMaps=m.features.map(([v])=>new Map(v.map((s,i)=>[s,i])));
}
function attach(name,bytes){
 const t={};
 for(const [k,[offset,shape]] of Object.entries(model[name].tensors))t[k]=new Float32Array(bytes,offset,shape.reduce((a,b)=>a*b,1));
 enc[name]=t;
}
function classify(key,text){
 const name=key==='pilot'?'svm':key,s=clean(text);
 if(!s)throw Error('Enter a passage with English words.');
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
 if(!count)throw Error('No familiar words. Try a longer English passage.');
 if(h.scale){
  const hidden=(name==='bilstm'?bi:bert)(s,enc[name],model[name].vocabulary);
  let d=0;for(let x of hidden)d+=x*x;
  if(d){norm+=h.scale*h.scale;for(let j=0;j<hidden.length;j++)for(let k=0;k<3;k++)scores[k]+=h.coef[k][offset+j]*hidden[j]*h.scale/Math.sqrt(d)}
 }
 const raw=scores.map((v,i)=>h.bias[i]+(v-h.bias[i])/Math.sqrt(norm));
 if(!raw.every(Number.isFinite))throw Error('Invalid model output.');
 const vals=raw.map(v=>Math.exp(v-Math.max(...raw))),sum=vals.reduce((a,b)=>a+b);
 return {raw,scores:vals.map(v=>Math.round(v/sum*1000)/10),index:raw.indexOf(Math.max(...raw))};
}
function verify(name){
 const expected=model.heads[name].expected,raw=classify(name,model.probe).raw;
 if(expected.length!==3||raw.some((x,i)=>!(Math.abs(x-expected[i])<.006)))throw Error('Model check failed for '+name+'. Re-export the run from your Surface.');
}
async function readSection(name,source){
 const [start,size]=config.sections[name],end=start+size;
 if(source)return source.slice(start,end).arrayBuffer();
 const chunk=8388608,bytes=new Uint8Array(size);
 for(let n=Math.floor(start/chunk);n*chunk<end;n++){
   const response=await fetch('/private/'+config.id+'/'+n);
   if(!response.ok)throw Error('Model download failed. Refresh and retry.');
   const part=new Uint8Array(await response.arrayBuffer());
   bytes.set(part.subarray(Math.max(0,start-n*chunk),end-n*chunk),Math.max(0,n*chunk-start));
   self.postMessage({progress:'Loading '+name+' · '+Math.min(100,Math.round(((n+1)*chunk-start)/size*100))+'%'});
 }
 return bytes.buffer;
}
async function load(key,source){
 if(!model){
  if(config.id==='pilot')init(await (await fetch('/pilot.json')).json());
  else init(JSON.parse(new TextDecoder().decode(await readSection('main',source))));
  verify('svm');if(config.id==='pilot')verify('logit');
 }
 if(['bilstm','distilbert'].includes(key)&&!enc[key]){
  attach(key,await readSection(key,source));
  self.postMessage({progress:'Checking '+key+' against the Surface export…'});
  try{verify(key)}catch(e){delete enc[key];throw e}
 }
}
if(typeof self!=='undefined')self.onmessage=async e=>{
 try{
  const {bundle,key,text,file}=e.data;
  config=bundle;
  if(file){
   for(const name of ['svm','bilstm','distilbert'])await load(name,file);
   self.postMessage({ready:true});return;
  }
  await load(key);
  self.postMessage({result:classify(key,text)});
 }catch(err){self.postMessage({error:err.message})}
};
