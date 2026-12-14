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
const css=read('node_modules/katex/dist/katex.min.css').replace(/src:url\((fonts\/[^)]+\.woff2)\)[^}]+/g,
  (_,f)=>'src:url(data:font/woff2;base64,'+readFileSync('node_modules/katex/dist/'+f).toString('base64')+') format("woff2")');
if (css.includes('url(fonts/')) throw Error('Unbundled math fonts');
writeFileSync('math.css',css);
copyFileSync('node_modules/sql.js/dist/sql-wasm-browser.wasm','cards-sql.wasm');
chmodSync('cards-sql.wasm',0o644);

// Document readers ship separately so normal study never starts PDF.js.
const {readdirSync}=await import('node:fs');
const {zipSync}=await import('fflate');
for(const [src,dest] of [['documents','materials'],['legacy','legacy-office']]){
  const built=await build({entryPoints:['_cards/'+src+'.js'],bundle:true,format:'iife',
    platform:'browser',target:'es2020',external:['./pdf-reader.js'],minify:true,metafile:true,
    outfile:dest+'.js',legalComments:'inline'});
  for(const path of Object.keys(built.metafile.inputs)){
    const name=path.match(/^node_modules\/([^/]+)\//)?.[1];
    if(!name || packages.has(name))continue;
    const dir='node_modules/'+name;packages.add(name);
    notices.push(name+' '+JSON.parse(read(dir+'/package.json')).version+'\n'+read(dir+'/LICENSE'));
  }
}
const pdf='node_modules/pdfjs-dist/';
const version=JSON.parse(read(pdf+'package.json')).version;
notices.push('pdfjs-dist '+version+'\n'+read(pdf+'LICENSE'));
for(const [src,dest] of [['pdf','pdf-reader'],['pdf.worker','pdf-worker']]){
  const code=read(pdf+'legacy/build/'+src+'.min.mjs').trimEnd();
  writeFileSync(dest+'.js',code+'\n');
}
const data={};
for(const folder of ['cmaps','standard_fonts','wasm']){
  for(const name of readdirSync(pdf+folder).sort()){
    const path=pdf+folder+'/'+name;
    if(name.startsWith('LICENSE')&&!name.includes('QUICKJS'))notices.push(folder+'/'+name+'\n'+read(path));
    if(/\.(?:bcmap|ttf|pfb|wasm)$/.test(name)&&!name.startsWith('quickjs'))
      data[name]=[readFileSync(path),{mtime:new Date(2000,0,1)}];
  }
}
writeFileSync('pdf-data.zip',zipSync(data));
writeFileSync('CONTENT-LICENSES.txt',notices.join('\n\n').split('\n').map(s=>s.trimEnd()).join('\n').trimEnd()+'\n');
