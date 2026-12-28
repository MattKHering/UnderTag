import {build} from 'esbuild';
const client=(await build({entryPoints:['./worker/app.js'],bundle:true,write:false,minify:true,platform:'browser',target:'es2022'})).outputFiles[0].text;
await build({entryPoints:['./worker/index.js'],bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:'dist/server/index.js',loader:{'.html':'text','.css':'text'},plugins:[{
 name:'client',setup(b){b.onLoad({filter:/[\\/](app|sw)\.js$/},async({path})=>({contents:path.endsWith("app.js")?client:await (await import('node:fs/promises')).readFile(path,'utf8'),loader:'text'}))}
}]});


if(process.argv.includes('--pages'))(await import('node:fs')).writeFileSync('../dashboard.js',client);
