import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

// Only deploy copies are touched. The root price archive and Git tree are not modified.
export async function publishCurrent(dir){
  const currentFile=path.join(dir,'live-feeds.json');
  const snapshot=JSON.parse(await readFile(currentFile,'utf8'));
  if(snapshot.version!==1||!Array.isArray(snapshot.sources))throw Error('Invalid current feed snapshot');
  const archivePath=path.join(dir,'deals.json');
  const archive=JSON.parse(await readFile(archivePath,'utf8'));
  await writeFile(archivePath,JSON.stringify({...archive,currentOffers:snapshot})+'\n');
  // Some static hosting layers may refuse a newly generated asset path.
  // Embed the same public, expiring snapshot into already-served script assets as a fallback.
  const prefix='globalThis.__undertagCurrentSnapshot=JSON.parse('+JSON.stringify(JSON.stringify(snapshot))+');\n';
  for(const file of ['dashboard.js','live-feeds-ui.js']){
    const target=path.join(dir,file);
    const content=await readFile(target,'utf8');
    await writeFile(target,prefix+content);
  }
  console.log('Current-only snapshot attached to deployment payload:',snapshot.sources.reduce((n,s)=>n+(s.count||0),0),'offers');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.argv[2])throw Error('Pass the Pages deployment directory');
  await publishCurrent(process.argv[2]);
}
