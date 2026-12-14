import MarkdownIt from 'markdown-it/browser';
import katex from 'katex';
import {readCards,checkRows} from './imports.js';

// All input is local text. Even a pasted illustration can only come from
// the editor's JPEG field. Do not turn remote URLs or HTML into active content.
const md = new MarkdownIt({html:false,breaks:true,linkify:false})
  .disable(['image','link','autolink','reference']);
md.inline.ruler.before('escape','math',(state,silent)=>{
  const s=state.src,i=state.pos;
  const open=['$$','$','\\(','\\['].find(x=>s.startsWith(x,i));
  if (!open) return false;
  const close=open==='\\('?'\\)':open==='\\['?'\\]':open;
  const start=i+open.length;
  let end=s.indexOf(close,start);
  while(end>=0 && s[end-1]==='\\') end=s.indexOf(close,end+1);
  if(end<=start || end+close.length>state.posMax) return false;
  if (!silent) {
    const t=state.push('math','',0);
    t.content=s.slice(start,end).trim();
    t.blockMath=open==='$$' || open==='\\[';
  }
  state.pos=end+close.length;
  return true;
});
md.renderer.rules.math=(tokens,i)=>{
  const t=tokens[i];
  try {
    return katex.renderToString(t.content,{trust:false,strict:'ignore',throwOnError:true,
      maxExpand:500,maxSize:12,displayMode:t.blockMath,output:'htmlAndMathml'});
  } catch {
    return '<code class="math-error" title="请检查公式">'+md.utils.escapeHtml(t.content)+'</code>';
  }
};
function side(card,key) {
  const block=document.createElement('div');
  block.className='rich';
  block.innerHTML=md.render(card[key]||'');
  const src=card[key+'Image'];
  if (src?.startsWith('data:image/jpeg;base64,')) {
    const img=document.createElement('img');
    img.alt=key==='front'?'正面配图':'背面配图'; img.src=src;
    block.append(img);
  }
  return block;
}
window.FanggeContent={side,readCards,checkRows};
