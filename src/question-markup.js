// The official catalogue encodes underlines, line breaks and tables in text.
// Interpret only these documented shapes; arbitrary source text stays escaped.
const escape = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);

function inline(value){
  return escape(value)
    .replace(/\[\[밑줄\]\]([\s\S]*?)\[\[\/밑줄\]\]/g,'<u>$1</u>')
    .replace(/\[\[기울임\]\]([\s\S]*?)\[\[\/기울임\]\]/g,'<em>$1</em>')
    .replace(/\[\[아래\]\]([^\[\]\n]+)\[\[\/아래\]\]/g,'<sub>$1</sub>')
    .replace(/\[\[위\]\]([^\[\]\n]+)\[\[\/위\]\]/g,'<sup>$1</sup>')
    .replace(/(?:\[\[줄\]\])+/g,'<br>')
    .replace(/\[\[상자:([^\]\n]+)\]\]/g,'<b>$1</b>')
    .replace(/\[\[\/상자\]\]/g,'').replace(/\[\[빈칸\]\]/g,'________')
    .replace(/\[\[IMG:\d+\]\]/g,'[원문 그림]').replace(/\n/g,'<br>');
}
export function sourceHtml(value,hasOriginal=false){
  const text=String(value||'');
  if(hasOriginal&&/[\uE000-\uF8FF]/u.test(text))return '옛글자 표기는 함께 수록된 원본에서 확인하세요.';
  if(!/^\s*\|.*\|\s*$/m.test(text))return inline(text);
  const lines=text.split(/\r?\n/), chunks=[];
  let rows=[], plain=[];
  const flushText=()=>{if(plain.length)chunks.push(inline(plain.join('\n')));plain=[]};
  const flushTable=()=>{
    if(rows.length)chunks.push('<table class="question-table"><tbody>'+rows.join('')+'</tbody></table>');
    rows=[];
  };
  for(const line of lines){
    if(!/^\s*\|.*\|\s*$/.test(line)){flushTable();plain.push(line);continue}
    flushText();
    const cells=line.trim().slice(1,-1).split('|');
    if(cells.every(c=>/^\s*:?-{2,}:?\s*$/.test(c)))continue;
    const clean=cells.map(c=>c.replace(/\[\[가로\d+\]\]/g,'').trim());
    if(!clean.some(Boolean))continue;
    rows.push('<tr>'+clean.map(v=>'<td>'+inline(v)+'</td>').join('')+'</tr>');
  }
  flushTable();flushText();return chunks.join('');
}
