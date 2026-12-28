import {DatabaseSync} from 'node:sqlite';
import {writeFileSync} from 'node:fs';
const db=new DatabaseSync('archive.sqlite',{readOnly:true});
const sql=[];
for(const row of db.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND type IN ('table','index') ORDER BY type DESC").all()){
  sql.push(row.sql+';');
}
for(const table of ['offers','history','products','exposure','scans']){
  const columns=db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name);
  const query='SELECT '+columns.map(c=>'quote("'+c+'")').join(',')+' FROM '+table;
  const stmt=db.prepare(query);
  stmt.setReturnArrays(true);
  for(const values of stmt.iterate())sql.push('INSERT INTO '+table+' VALUES ('+values.join(',')+');');
}
const dump=sql.join('\n');
const check=new DatabaseSync(':memory:');
check.exec(dump);
for(const table of ['offers','history','products','exposure','scans']){
  const query='SELECT count(*) n FROM '+table;
  if(check.prepare(query).get().n!==db.prepare(query).get().n)throw Error(table);
}
writeFileSync('public.sql',dump);
console.log('Verified public SQL restore');
