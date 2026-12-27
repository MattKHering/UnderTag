import {build} from 'esbuild';
await build({entryPoints:['worker/index.js'],bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:'dist/server/index.js',loader:{'.html':'text','.css':'text'},plugins:[{
 name:'client',setup(b){b.onLoad({filter:/\/(app|sw)\.js$/},async({path})=>({contents:await (await import('node:fs/promises')).readFile(path,'utf8'),loader:'text'}))}
}]});
