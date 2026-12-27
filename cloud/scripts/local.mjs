import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import worker from '../dist/server/index.js';
export function localDB(path=':memory:'){
  const db=new DatabaseSync(path);
  return {prepare(sql){
    const stmt=()=>db.prepare(sql);let args=[];
    return {bind(...x){args=x;return this},async run(){return {meta:stmt().run(...args)}},async first(){return stmt().get(...args)},async all(){return {results:stmt().all(...args)}}};
  },async batch(ops){
    db.exec('BEGIN');
    try{const results=await Promise.all(ops.map(x=>x.all()));db.exec('COMMIT');return results}
    catch(e){db.exec('ROLLBACK');throw e}
  }};
}
if(process.argv[1]?.endsWith('local.mjs')){
 const env={DB:localDB()};
 createServer(async(req,res)=>{
   try{
     const headers=new Headers(req.headers);let body='';
     for await(const chunk of req)body+=chunk;
     const origin='http://'+req.headers.host;
     if(headers.has('origin'))headers.set('origin',origin);
     const response=await worker.fetch(new Request(origin+req.url,{method:req.method,headers,body:body||undefined}),env);
     res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
   }catch(e){console.error(e);res.writeHead(500);res.end()}
 }).listen(Number(process.argv.includes('--port')?process.argv[process.argv.indexOf('--port')+1]:process.env.PORT||5173),'127.0.0.1');
}
