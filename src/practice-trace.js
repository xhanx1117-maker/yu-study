// A narrowly scoped observation of this app's first, in-board submission.
// We never infer certainty from a missing flag or independence from a theme.
export function stampPractice(page,rows){
  if(!page.grade||page.firstPicks?.tracked!==true||page.count!==rows.length)return;
  const sources={};
  for(const [i,row] of rows.entries()){
    const n=i+1,{doc,number}=row;
    if(!page.firstPicks.first?.[n]||!page.marks[n]?.choice||page.manual?.includes(n)||
      page.answerExposure?.[n]||page.pace?.items?.[n]?.assisted||!doc?.hash||!doc.subject)continue;
    sources[n]=[doc.id,doc.subject,doc.hash,String(doc.form||''),number];
  }
  if(Object.keys(sources).length)page.practiceTrace={v:1,grade:page.grade,sources};
}
