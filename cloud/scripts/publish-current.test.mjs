import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {publishCurrent} from './publish-current.mjs';
test('embed current-only data in deploy copies without altering tracked archive records',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'undertag-publish-'));
 try{
  const archive={rows:[{id:'price',price:100}],history:[{price:100}]};
  const live={version:1,sources:[{name:'Test',count:1,rows:[{title:'Quote " and </script>'}]}]};
  await Promise.all([writeFile(path.join(dir,'deals.json'),JSON.stringify(archive)),writeFile(path.join(dir,'live-feeds.json'),JSON.stringify(live)),...['dashboard.js','live-feeds-ui.js'].map(file=>writeFile(path.join(dir,file),'console.log("base");'))]);
  await publishCurrent(dir);
  const {currentOffers,...records}=JSON.parse(await readFile(path.join(dir,'deals.json'),'utf8'));
  assert.deepEqual(records,archive);
  assert.deepEqual(currentOffers,live);
  for(const file of ['dashboard.js','live-feeds-ui.js']){
    const content=await readFile(path.join(dir,file),'utf8');
    assert.ok(content.startsWith('globalThis.__undertagCurrentSnapshot=JSON.parse('));
    assert.ok(content.endsWith('console.log("base");'));
  }
 }finally{await rm(dir,{recursive:true,force:true})}
});
