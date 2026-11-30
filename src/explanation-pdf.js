import {compact} from './exam-identity.js';

// Require an ordered question block with a distinctive stem and the printed
// alternatives, then an explicit commentary boundary. Other layouts need review.
export function extractCommentary(text,rows){
  const marks=[...text.matchAll(/(?:^|\n)[ \t]*(?:문제\s*|문항\s*)?(\d{1,3})[ \t]*(?:[.．)]|번|(?=\s+[’']?\d{2}\s*(?:국가|지방)9))[^\n]*/gm)];
  const result=[],repeated=new Set(),seen=new Set();
  for(const m of marks){const n=Number(m[1]);if(seen.has(n))repeated.add(n);seen.add(n)}
  const byNumber=new Map(rows.map(q=>[q.number,q]));
  for(const [i,m] of marks.entries()){
    const n=Number(m[1]),q=byNumber.get(n);
    if(!q||repeated.has(n)||q.visual)continue;
    const block=text.slice(m.index,marks[i+1]?.index??text.length);
    const boundary=/(?:^|\n)\s*(?:\[\s*해설\s*\]|【해설】|해설\s*[:：]|해설[ \t]*\n)/m.exec(block);
    if(!boundary)continue;
    const printed=compact(block.slice(0,boundary.index)),parts=q.parts?.filter(Boolean)||[q.text];
    if(compact(q.parts?.[1]||q.text).length<10)continue;
    let pos=0,match=true;
    for(const part of parts){const needle=compact(part);if(!needle)continue;const at=printed.indexOf(needle,pos);if(at<0){match=false;break}pos=at+needle.length}
    const body=block.slice(boundary.index+boundary[0].length).trim();
    if(match&&body.length>=12&&body.length<=25000)result.push({q,body});
  }
  return result;
}
