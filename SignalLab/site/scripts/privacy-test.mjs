import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import server from '../dist/worker.js';
const db=new DatabaseSync(':memory:');
db.exec(fs.readFileSync('drizzle/0000_lab.sql','utf8'));
const bucket=new Map();
const env={DB:{prepare(s){const q=db.prepare(s);let a=[];return {bind(...args){a=args;return this},run(){return {meta:q.run(...a)}},first(){return q.get(...a)},all(){return {results:q.all(...a)}}}}},BUCKET:{put:(k,b)=>bucket.set(k,{size:b.byteLength,body:b}),get:k=>bucket.get(k),head:k=>bucket.get(k),delete:ks=>ks.forEach(k=>bucket.delete(k))}};
async function call(p,obj,code=200,id='owner'){
 const r=await server.fetch(new Request('https://example.org'+p,{method:obj?'POST':'GET',body:obj instanceof ArrayBuffer?obj:obj?JSON.stringify(obj):undefined,headers:{'x-lab':'1',...(id?{'oai-authenticated-user-id':id}:{}),'content-type':'application/json'}}),env);
 assert.equal(r.status,code,p);
 return r.headers.get('content-type').includes('json')?r.json():r.arrayBuffer()
}
const publicState={admin:false,canSetup:false,bundle:{id:'pilot'}};
const blocked=async (stage='trial')=>{
 for(const who of ['', 'second']){
   for(const path of ['/owner','/owner.js','/owner/state','/SignalLab-Transfer.zip','/private/'+stage+'/0','/review','/review/predict','/models/'+stage+'/0','/settings','/feedback']){
    await call(path,null,403,who);
   }
   for(const path of ['/setup','/contribute','/revoke','/upload','/begin','/activate','/review','/review/predict']){
    await call(path,{},403,who);
   }
   assert.deepEqual(await call('/state',null,200,who),publicState);
 }
};
await blocked();
const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('signed:owner'))).toString('hex');
db.prepare('INSERT INTO settings(id,manager) VALUES(1,?)').run(digest);
await call('/setup',{},403);
await blocked();
for(const key of ['/owner','/owner.js','/owner-engine.js','/SignalLab-Transfer.zip'])await call(key);
assert.equal((await call('/owner/state')).admin,true);
const reject=await server.fetch(new Request('https://example.org/review',{method:'POST',headers:{'x-lab':'1','oai-authenticated-user-id':'owner',origin:'https://other.example'}}),env);
assert.equal(reject.status,403);
await call('/setup',{},403,'second');
await call('/review',null,403,'second');
let sample={text:'Fictional bus test',run:'pilot',model:'pilot',label:0,protocol:1,scores:[23,67,10],consent:true};
await call('/contribute',{...sample,consent:false},400);
await call('/contribute',{...sample,text:'example@example.com'},400);
const seen=await call('/contribute',sample);await call('/contribute',sample,409);
await call('/revoke',{receipt:seen.receipt});assert.equal((await call('/review')).rows.length,0);
for(let i=0;i<15;i++)await call('/contribute',{...sample,text:'Fictional example '+i,label:i%3});
for(const r of (await call('/review')).rows)await call('/review',{id:r.id,action:'approve'});
assert.equal((await call('/review')).ready,true);
await call('/review/predict',sample);
const summary={};for(let k of ['svm','bilstm','distilbert'])summary[k]={review:{matrix:[[1],[2],[3]]}};
const b={format:'SLP1',size:65560,summary,sections:{bilstm:[65536,8],distilbert:[65544,8],main:[65552,8]}};
const {stage}=await call('/begin',b);b.id=stage;await call('/activate',b,409);
await call('/upload?n=0&stage='+stage,new ArrayBuffer(65560));await call('/activate',b);
await call('/private/'+stage+'/0',null,403,'another');await call('/private/'+stage+'/0');
assert.equal((await call('/review')).ready,false);
await blocked(stage);
assert.equal((await call('/owner/state')).bundle.id,stage);
assert.equal((await call('/review')).rows.length,15);
for(const path of ['/','/manifest.webmanifest','/engine.js','/style.css','/lab.js','/sw.js','/pilot.json','/phone.svg','/icon-192.png','/icon-512.png','/DMSans_400Regular.woff','/DMSans_700Bold.woff','/DM-Sans-LICENSE.txt','/state']){
 const r=await server.fetch(new Request('https://example.org'+path),{});
 if(path==='/pilot.json'&&r.status===503){
  assert.deepEqual(await r.json(),{error:'Public pilot not included in this build.'});
  continue;
 }
 assert.equal(r.status,200,path);
 assert.equal(r.headers.get('cache-control'),'no-store');
 const text=await r.text();
 for(const secret of [stage,digest,seen.receipt,'Fictional example 1','/contribute','/review/predict','/owner/state','/upload?stage','/SignalLab-Transfer.zip'])assert(!text.includes(secret),path);
}
console.log('Public resources independent of storage. Owners retain private access. Visitors denied with empty and populated settings.');
db.exec('UPDATE feedback SET day=0');assert.equal((await call('/review')).rows.length,0);
console.log('Passed database, access, feedback, batch learning, removal, model transfer and expiration checks.');

// End-to-end fixture covering public inference, explicit consent, review,
// retraining, rollback and withdrawal. No production data or credentials.
const fixture={features:[[['example'],[1]],[['exa'],[1]]],heads:{svm:{bias:[0,0,0],coef:[[.1],[0],[0]],scale:0,ratio:0}}};
const encoded=new TextEncoder().encode(JSON.stringify(fixture));
const testcfg={...b,size:65552+encoded.length,sections:{...b.sections,main:[65552,encoded.length]}};
db.prepare('UPDATE settings SET summary=? WHERE id=1').run(JSON.stringify(testcfg));
env.BUCKET.get=async(key,{range})=>{
 assert.equal(key,'models/'+stage+'/0');
 assert.equal(range.offset,65552);
 return new Response(encoded)
};
const prediction={model:'svm',text:'This example is fictional',process:true};
const payload={...prediction,label:1,adult:true,consent:true,protocol:2,scores:[80,10,10]};
const predict=()=>call('/predict',prediction,200,'');
for(const key of ['consent','adult','protocol','process','label']){
 const bad={...payload};delete bad[key];await call('/study/submit',bad,400,'');
}
await call('/study/submit',{...payload,text:'My name is Example and my number is 12345678'},400,'');
await call('/study/submit',{...payload,text:'Reach example@test.com today'},400,'');
await call('/predict',{...prediction,model:'other'},400,'');
await call('/review/automatic',{paused:true},403,'');
const initial=await predict();
assert.deepEqual(Object.keys(initial).sort(),['calibrated','index','model','scores']);
assert.equal(initial.calibrated,false);
assert.equal((await call('/review')).rows.length,0);
const {receipt}=await call('/study/submit',payload,200,'');
const pending=await call('/review');
assert.equal(pending.rows.length,1);assert.equal(pending.rows[0].approved,0);
assert.deepEqual(initial.scores,[pending.rows[0].a,pending.rows[0].b,pending.rows[0].c].map(v=>v/10));
assert.equal(pending.calibration[0].counts[1],0);
await call('/review',null,403,'');
await call('/review',{id:pending.rows[0].id,action:'approve'});
assert.deepEqual((await call('/review')).calibration[0].counts,[0,1,0]);
const now=Math.floor(Date.now()/86400000);
for(let i=0;i<30;i++){
 if(i===10)continue;
 const y=Math.floor(i/10);
 const scores=[[700,150,150],[445,440,115],[130,170,700]][y];
 db.prepare("INSERT INTO feedback(receipt,run,kind,a,b,c,target,day,protocol,passage,signature,approved) VALUES(?,?,'svm',?,?,?,?,?,2,?,?,1)").run('f'+i,stage,...scores,y,now,'Public fixture '+i,'s'+i)
}
const fit=(await call('/review')).calibration[0];
assert.deepEqual(fit.counts,[10,10,10]);assert.equal(fit.n,24);assert.equal(fit.holdout,6);
assert.equal(fit.passed,true);
assert.equal((await predict()).calibrated,true);
await call('/review/automatic',{paused:true});assert.equal((await predict()).calibrated,false);
await call('/review/automatic',{paused:false});assert.equal((await predict()).calibrated,true);
await call('/study/withdraw',{receipt},200,'');
await call('/study/withdraw',{receipt},404,'');
assert.equal((await predict()).calibrated,false);
assert.equal((await call('/review')).rows.length,29);
console.log('Consent, recomputed scores, held-out calibration, owner rollback and withdrawal passed.');

// Only the signed-in manager may see even the grouped counts.
for(const user of ['', 'second']){
 for(const path of ['/report','/report.css','/report.js','/report/data','/report/data?scope=active&days=7'])
  await call(path,null,403,user);
}
await call('/report');await call('/report.css');await call('/report.js');
await call('/report/data?days=180',null,400);
await call('/report/data?scope=other',null,400);
const report=await call('/report/data');
assert.deepEqual(report.counts.svm,{pending:0,matrix:[[10,0,0,0],[9,0,0,0],[0,0,10,0]]});
assert.deepEqual(Object.keys(report).sort(),['counts','from','scope','to']);
const testRow=db.prepare('INSERT INTO feedback(receipt,run,kind,a,b,c,target,day,protocol,passage,signature,approved) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
let serial=100;
function insert(run,ago,protocol,approved){
 const s='private-fixture-'+serial++;
 testRow.run(s,run,'bilstm',450,450,100,1,now-ago,protocol,s,s,approved);
}
insert(stage,0,2,0);insert(stage,6,2,1);insert(stage,29,2,1);insert(stage,90,2,1);
insert(stage,0,1,1);insert('older',0,2,1);
for(const [scope,days,n] of [['active',7,1],['active',30,2],['all',90,3]]){
 const o=await call('/report/data?days='+days+'&scope='+scope);
 assert.deepEqual(o.counts.bilstm,{pending:1,matrix:[[0,0,0,0],[0,0,0,n],[0,0,0,0]]});
 for(const token of ['private-fixture',stage,'receipt','passage','signature','target'])assert(!JSON.stringify(o).includes(token));
}
console.log('Report passed owner-only, scope, window boundaries, ties, pending, owner-test exclusion and privacy checks.');
