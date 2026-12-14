import Papa from 'papaparse';
import {unzipSync} from 'fflate';
import {Decompress} from 'fzstd';
import initSQLite from '../node_modules/sql.js/dist/sql-wasm-browser.js';

const limit=16*1024*1024;
function check(value,message) { if(!value) throw Error(message); }
function readText(input,ext) {
  check(input.length<=limit,'粘贴内容过长，请分批导入');
  let text=input.replace(/^\uFEFF/,'').replace(/^\r?\n+|[\r\n]+$/g,'');
  check(text.trim() && !text.includes('\0'),'请选择 UTF-8 文本或表格');
  const anki=text.startsWith('#separator:');
  const table=anki || ['csv','tsv'].includes(ext);
  if (!table && /^##[ \t]+\S/m.test(text)) {
    return text.split(/^##[ \t]+/m).slice(1).map(part=>{
      const [front,...back]=part.trim().split(/\r?\n/);
      return [front,back.join('\n').replace(/\n---\s*$/,'')];
    });
  }
  const sep=anki && text.match(/^#separator:(\S+)/)?.[1];
  if(anki) text=text.replace(/^(?:#[^\n]*\n)+/,'');
  const lines=text.split(/\r?\n/).filter(x=>x.trim());
  if(!table && !text.includes('\t') && lines[0]?.includes('::'))return lines.map(line=>{
    const i=line.indexOf('::');
    return i<0 ? [line] : [line.slice(0,i),line.slice(i+2)];
  });
  const named={tab:'\t',comma:',',semicolon:';',pipe:'|',space:' '};
  const delimiter=Object.prototype.hasOwnProperty.call(named,sep)?named[sep]:
    ext==='tsv'||lines[0]?.includes('\t')?'\t':lines[0]?.includes(',')?',':';';
  const result=Papa.parse(text,{delimiter,skipEmptyLines:'greedy',preview:3002});
  check(!result.errors.length,'无法分列，请检查引号、逗号或制表符');
  return anki ? result.data.map(row=>row.slice(0,2).map(ankiText)) : result.data;
}
function unpack(bytes,match) {
  let total=0;
  return unzipSync(bytes,{filter:entry=>{
    if (!match.test(entry.name)) return false;
    total+=entry.originalSize;
    check(total<=limit,'解压后内容过大，请拆成小文件');
    return true;
  }});
}
function spreadsheet(bytes) {
  const files=unpack(bytes,/^xl\/((sharedStrings|workbook|worksheets\/sheet\d+)\.xml|_rels\/workbook\.xml\.rels)$/);
  function nodes(file,tag) {
    const xml=new DOMParser().parseFromString(new TextDecoder().decode(files[file]),'application/xml');
    check(!xml.querySelector('parsererror'),'工作表格式错误');
    return [...xml.getElementsByTagNameNS('*',tag)];
  }
  // Physical sheet numbers need not follow the order of the workbook tabs.
  let sheet='xl/worksheets/sheet1.xml';
  const rels='xl/_rels/workbook.xml.rels';
  if(files['xl/workbook.xml'] && files[rels]) {
    const first=nodes('xl/workbook.xml','sheet')[0]?.getAttribute('r:id');
    const rel=nodes(rels,'Relationship').find(n=>n.getAttribute('Id')===first);
    const path=rel?.getAttribute('Target');
    if(path)sheet=path.startsWith('/')?path.slice(1):'xl/'+path;
  }
  check(files[sheet],'工作表不可读，请另存为 CSV');
  const strings=files['xl/sharedStrings.xml'] ? nodes('xl/sharedStrings.xml','si').map(n=>n.textContent) : [];
  const rows=nodes(sheet,'row').map(r=>{
    const cells=Array(8).fill('');
    for (const c of r.getElementsByTagNameNS('*','c')) {
      const col=c.getAttribute('r')?.match(/^([A-H])\d+$/)?.[1];
      if(!col)continue;
      const v=c.getElementsByTagNameNS('*','v')[0]?.textContent ?? '';
      const type=c.getAttribute('t');
      cells[col.charCodeAt(0)-65]=type==='s'?(v?strings[+v]:''):type==='inlineStr'?c.textContent:v;
    }
    return cells;
  });
  const header=rows[0]||[];
  const columns=/^(类型|kind)$/i.test(header[4]?.trim())?8:/^(章节|chapter)$/i.test(header[3]?.trim())?4:3;
  return rows.map(row=>row.slice(0,columns));
}
function ankiText(raw) {
  return raw.replace(/<br\s*\/?>|<\/div>|<\/p>/gi,'\n').replace(/<\/?[a-z][a-z0-9-]*(?:\s+[^<>]*)?>|\[sound:[^\]]+\]/gi,'')
    .replace(/&nbsp;/gi,' ').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&amp;/gi,'&')
    .replace(/&quot;/gi,'"').trim();
}
async function anki(bytes) {
  const files=unpack(bytes,/^collection\.anki(21b|21|2)$/);
  let raw=files['collection.anki21']||files['collection.anki2'];
  if (files['collection.anki21b']) {
    const chunks=[];let size=0;
    const stream=new Decompress(chunk=>{
      size+=chunk.length;
      check(size<=limit,'Anki 集合过大，请分组导出');
      chunks.push(chunk.slice());
    });
    stream.push(files['collection.anki21b'],true);
    raw=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.length;}
  }
  check(raw,'未找到 Anki 集合');
  const sql=await initSQLite({locateFile:()=>new URL('cards-sql.wasm',document.baseURI).href});
  const db=new sql.Database(raw);
  try {
    db.run('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    const result=db.exec('SELECT flds FROM notes ORDER BY id LIMIT 3001');
    return (result[0]?.values||[]).map(([fields])=>String(fields).split('\x1f').slice(0,2).map(ankiText));
  } finally { db.close(); }
}
export async function readCards(file,text) {
  const ext=file?.name.split('.').pop().toLowerCase() || '';
  if (!file) return readText(text,'');
  check(file.size<=limit,'文件超过 16 MB，请分批导入');
  if(ext==='xlsx') return spreadsheet(new Uint8Array(await file.arrayBuffer()));
  if(ext==='apkg') return anki(new Uint8Array(await file.arrayBuffer()));
  check(['csv','tsv','txt','md','markdown'].includes(ext),'请选择 CSV、TSV、TXT、Markdown、XLSX 或 APKG');
  let content;
  try {content=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}
  catch {throw Error('文字编码无法识别，请另存为 UTF-8');}
  return readText(content,ext);
}
export function checkRows(rows,deck) {
  check(rows.length<=3001,'一次最多导入 3000 张，请分批导入');
  const F=window.Fangge,key=F.cardKey;
  const known=new Set(deck.cards.filter(c=>!c.frontImage && !c.backImage).map(key));
  const cards=[],invalid=[];
  let duplicate=0,withChapters=false,typed=false;
  rows.forEach((row,i)=>{
    const [front='',back='',source='']=row.map(v=>String(v??'').trim());
    if (!front && !back && !source) return;
    if(!i && /^(正面|问题|front|question|q)$/i.test(front) && /^(背面|答案|back|answer|a)$/i.test(back)){
      withChapters=/^(章节|chapter)$/i.test(row[3]?.trim());
      typed=withChapters && /^(类型|kind)$/i.test(row[4]?.trim());
      return;
    }
    try {
      check(!row.slice(typed?8:withChapters?4:3).some(s=>s.trim()),'多余的列');
      const [raw,detail,gap,verdict]=typed?row.slice(4).map(v=>String(v??'').trim()):[];
      const kind=Object.keys(F.KINDS).find(k=>F.KINDS[k]===raw) || raw ||
        (deck.id===F.SUPPLEMENT && F.wordHead(front)?'vocabulary':'qa');
      const card=F.cardFields({kind,front,back,source,detail,gap,verdict});
      if(withChapters && row[3]?.trim()) card.chapter=window.Fangge.chapterName(row[3]);
      if (known.has(key(card))) {duplicate++;return;}
      known.add(key(card)); cards.push(card);
    } catch {invalid.push(i+1);}
  });
  check(cards.length<=3000,'一次最多导入 3000 张');
  return {cards,invalid,duplicate};
}
