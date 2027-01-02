// An option's guide link explains that option only. A paper opened from a
// note uses the verified primary classification of each complete question.
export function pageThemes(catalog,subject,page,preferred){
  if(!['행정학','행정법'].includes(subject)||!Number.isInteger(page)||page<1)return [];
  return catalog.filter(t=>t?.subject===subject&&t.id&&t.enabled!==false&&t.start<=page&&page<=t.end)
    .sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred));
}
export function guideSet(rows,topic,review=false){
  const seen=new Set(),result=[];
  for(const r of rows){
    if(!topic?.id||r.subject!==topic.subject||!r.primaryVerified||r.ids[0]!==topic.id||r.conflict||
       !r.answers?.length||r.doc.deleted||r.doc.libraryHidden||r.textOnly||!r.stable||
       review&&!['오답','△'].includes(r.status))continue;
    if(r.copies?.some(c=>c.conflict||c.primaryVerified&&c.ids[0]!==topic.id))continue;
    if(seen.has(r.stable))continue;
    seen.add(r.stable);result.push(r);
  }
  const rank=r=>r.status===(review?'오답':'미풀이')?0:1;
  return result.sort((a,b)=>rank(a)-rank(b)).slice(0,5);
}
