// Some transcriptions attach the next shared passage to the preceding final choice.
// Work on display copies only. Import verification continues to compare the raw parts.
export function readingBookletRows(rows){
  const byNumber=new Map(rows.map(row=>[row.number,row]));
  for(const original of rows){
    const row=byNumber.get(original.number),parts=row.parts;
    if(!Array.isArray(parts))continue;
    const index=parts.findLastIndex((text,i)=>i>=3&&typeof text==='string'&&text.trim());
    if(index<3)continue;
    const match=/\s+※\s*다음\s*글을\s*읽고\s*물음에\s*답하시오\.?\s*\[\s*문\s*(\d+)\.?\s*[~～–－-]\s*문\s*(\d+)\.?\s*\]\s*([\s\S]+)$/u.exec(parts[index]);
    if(!match)continue;
    const first=Number(match[1]),last=Number(match[2]),passage=match[3].trim();
    if(first!==row.number+1||last<=first||last-first>=rows.length||!passage||!parts[index].slice(0,match.index).trim())continue;
    const targets=Array.from({length:last-first+1},(_,i)=>byNumber.get(first+i));
    if(targets.some(q=>!Array.isArray(q?.parts)||q.parts[0]?.trim()&&q.parts[0].trim()!==passage))continue;
    const corrected=[...parts];corrected[index]=parts[index].slice(0,match.index).trimEnd();
    byNumber.set(row.number,{...row,parts:corrected});
    for(const q of targets)byNumber.set(q.number,{...q,parts:[passage,...q.parts.slice(1)]});
  }
  return rows.map(q=>byNumber.get(q.number));
}
