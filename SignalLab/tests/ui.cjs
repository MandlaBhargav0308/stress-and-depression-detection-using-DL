// Run with node tests/ui.cjs from the project root. DOM doubles exercise state, not layout.
const fs=require('node:fs'),assert=require('node:assert/strict');
const elements={};
function element(){
 return {focus(){},value:'',textContent:'',children:[],style:{setProperty(){}},append(x){this.children.push(x)},
 firstChild:{},lastChild:{},click(){this.onclick()},getContext(){return {setTransform(){},clearRect(){},beginPath(){},lineTo(){},stroke(){}}}};
}
const html=fs.readFileSync('web/index.html','utf8');
for(const m of html.matchAll(/id="([^"]+)"/g))elements[m[1]]=element();
global.document={getElementById:id=>elements[id],createElement:element,querySelector:element,addEventListener(){}};
global.window=global;global.addEventListener=()=>{};global.matchMedia=()=>({matches:true,addEventListener(){}});
global.IntersectionObserver=class{observe(){}};
global.devicePixelRatio=1;
global.fetch=async()=>({ok:true,json:async()=>({scores:{Neutral:80,Stress:10,Depression:10},label:'Neutral',model:'fixture',version:'test'})});
require('../web/lab.js');
(async()=>{
 const e=elements;
 assert(e.run.disabled);
 for(const i of [0,1,0]){
   e.examples.children[i].click();await e.run.onclick();
   assert.equal(e.bars.children[0].lastChild.value,80);
   if(i===0 && e.updates.textContent)assert.match(e.adapt.textContent,/Neutral/);
   e.choices.children[i].click();
   assert(e.choices.children[i].disabled);
 }
 e.reset.click();assert.equal(e.updates.textContent,'');
 global.fetch=async()=>({ok:false,status:429});
 await e.run.onclick();assert.match(e.status.textContent,/Busy/);
 global.fetch=async()=>({ok:false,status:503});
 await e.run.onclick();assert.match(e.status.textContent,/offline/);
 e.clear.click();assert(e.run.disabled);console.log('UI state tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
