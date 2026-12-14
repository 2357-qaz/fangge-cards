import {build} from 'esbuild';
import {chmodSync,readFileSync,writeFileSync,copyFileSync,existsSync} from 'node:fs';
const read=f=>readFileSync(f,'utf8');
const out=await build({
  entryPoints:['_cards/content.js'],bundle:true,format:'iife',platform:'browser',
  target:'es2020',minify:true,metafile:true,outfile:'content.js',legalComments:'inline'
});
const packages=new Set(Object.keys(out.metafile.inputs)
  .filter(k=>k.includes('node_modules/')).map(k=>k.split('node_modules/').at(-1).split('/')[0]));
let notices=[];
for (const name of packages) {
  const dir='node_modules/'+name;
  const path=['LICENSE','LICENSE.md','LICENSE.txt','LICENSE-MIT.txt'].find(n=>existsSync(dir+'/'+n));
  if (!path) throw Error('Check license for '+name);
  notices.push(name+' '+JSON.parse(read(dir+'/package.json')).version+'\n'+read(dir+'/'+path));
}
writeFileSync('CONTENT-LICENSES.txt', notices.join('\n\n').split('\n').map(s=>s.trimEnd()).join('\n').trimEnd()+'\n');
const css=read('node_modules/katex/dist/katex.min.css').replace(/src:url\((fonts\/[^)]+\.woff2)\)[^}]+/g,
  (_,f)=>'src:url(data:font/woff2;base64,'+readFileSync('node_modules/katex/dist/'+f).toString('base64')+') format("woff2")');
if (css.includes('url(fonts/')) throw Error('Unbundled math fonts');
writeFileSync('math.css',css);
copyFileSync('node_modules/sql.js/dist/sql-wasm-browser.wasm','cards-sql.wasm');
chmodSync('cards-sql.wasm',0o644);
