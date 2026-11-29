// Only explicit question-answer pairs and aligned two-row number tables are accepted.
const value='[①-⑤1-5]';
const digit=v=>String(v).normalize('NFKC');
export function numberedAnswers(lines,count){
  const known=new Map(),conflict=new Set();
  function add(n,v){if(n<1||n>count)return;const answer=digit(v);if(known.has(n)&&known.get(n)!==answer)conflict.add(n);else known.set(n,answer)}
  for(let i=0;i<lines.length;i++){
    const line=lines[i].trim();
    const pairs=[...line.matchAll(/(?:^|\s)(?:문(?:항|제)?\s*)?(\d{1,3})\s*번\s*(?:정답\s*)?[:：.)-]?\s*([①-⑤1-5])(?=\s|$)/g)];
    if(pairs.length&&line.replace(/(?:문(?:항|제)?\s*)?\d{1,3}\s*번\s*(?:정답\s*)?[:：.)-]?\s*[①-⑤1-5]/g,'').trim()===''){
      for(const m of pairs)add(Number(m[1]),m[2]);continue;
    }
    if(!/^(?:문항|문제)?\s*번호\s/.test(line))continue;
    const nums=line.replace(/^(?:문항|문제)?\s*번호\s*/,'').trim().split(/\s+/);
    const next=lines[i+1]?.trim()||'';
    if(!/^정답\s/.test(next)||nums.length<2||!nums.every(x=>/^\d{1,3}$/.test(x))||nums.some((n,j)=>j&&+n!==+nums[j-1]+1))continue;
    const vals=next.replace(/^정답\s*/,'').trim().split(/\s+/);
    if(vals.length===nums.length&&vals.every(v=>new RegExp('^'+value+'$').test(v)))nums.forEach((n,j)=>add(+n,vals[j]));
  }
  for(const n of conflict)known.delete(n);return known;
}
export async function answerLines(blob,count){
  const {openPdf}=await import('./pdf.js'),pdf=await openPdf(blob);
  try{
    const lines=[];
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i);
      try{
        const text=await page.getTextContent(),rows=[];
        for(const item of text.items){
          if(!item.str?.trim()||!item.transform)continue;
          const x=item.transform[4],y=item.transform[5];const row=rows.find(r=>Math.abs(r.y-y)<2);
          if(row)row.words.push([x,item.str]);else rows.push({y,words:[[x,item.str]]});
        }
        for(const row of rows.sort((a,b)=>b.y-a.y))lines.push(row.words.sort((a,b)=>a[0]-b[0]).map(v=>v[1]).join(' '));
        lines.push('');
      }finally{page.cleanup()}
    }
    return numberedAnswers(lines,count);
  }finally{await pdf.destroy()}
}
