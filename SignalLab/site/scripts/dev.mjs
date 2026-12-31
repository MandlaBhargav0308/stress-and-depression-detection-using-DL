// Ephemeral test data only. The deployed Worker uses the platform D1 and R2 bindings.
import {DatabaseSync} from 'node:sqlite';
import http from 'node:http';
import fs from 'node:fs';
import handler from '../dist/worker.js';
const db=new DatabaseSync(':memory:');
db.exec(fs.readFileSync('drizzle/0000_lab.sql','utf8'));
const bucket=new Map();
const env={DB:{prepare(s){const q=db.prepare(s);let a=[];return {bind(...args){a=args;return this},run(){return {meta:q.run(...a)}},first(){return q.get(...a)},all(){return {results:q.all(...a)}}}}},BUCKET:{put:(k,b)=>bucket.set(k,{size:b.byteLength,body:b}),get:k=>bucket.get(k),head:k=>bucket.get(k),delete:ks=>ks.forEach(k=>bucket.delete(k))}};
const args=process.argv.slice(2);
const arg=(k,d)=>args.includes(k)?args[args.indexOf(k)+1]:d;
http.createServer(async(req,res)=>{
 try{
  const headers=new Headers(req.headers);
  headers.set('oai-authenticated-user-id','preview-user');
  const opts={method:req.method,headers};
  if(req.method==='POST'){opts.body=req;opts.duplex='half'}
  const out=await handler.fetch(new Request('http://localhost'+req.url,opts),env);
  res.writeHead(out.status,Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
 }catch{res.writeHead(500);res.end('Preview failed')}
}).listen(Number(arg('--port',process.env.PORT||5173)),arg('--host','127.0.0.1'));
