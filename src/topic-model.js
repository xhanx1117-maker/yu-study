import {analysisArchive} from './analysis-policy.js';
import {covers} from './subject-grading.js';
import {versioned} from './replica.js';
const levels=['기본','표준','고난도'];
export const topicLevels=levels;
export const tagKey=(subject,group)=>JSON.stringify([subject,group]);
export function tagIndex(s){
  const exact=new Map(),groups=new Map();
  for(const t of s.bankTags||[]){exact.set(t.id,t);if(t.group&&!groups.has(tagKey(t.subject,t.group)))groups.set(tagKey(t.subject,t.group),t)}
  return (p,q)=>exact.get(q.id)||(q.group?groups.get(tagKey(p.subject,q.group)):null);
}
export function validateTags(s){
  if(!Array.isArray(s.bankTags)||new Set(s.bankTags.map(v=>v?.id)).size!==s.bankTags.length)throw Error('문항 분류 ID 오류');
  const papers=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  for(const t of s.bankTags){
    const p=papers.get(t?.paperId);
    if(!p||t.id!==p.id+'-Q'+t.number||t.subject!==p.subject||!Number.isInteger(t.number)||t.number<1||t.number>p.count||
      (t.secondary!==undefined&&(!Array.isArray(t.secondary)||t.secondary.some(id=>typeof id!=='string')))||typeof t.group!=='string'||typeof t.concept!=='string'||t.concept.length>100||!['',...levels].includes(t.difficulty)||typeof t.theme!=='string'||typeof t.revision!=='string'||!t.revision||
      !Array.isArray(t.parents)||t.parents.some(v=>typeof v!=='string')||t.parents.includes(t.revision))
      throw Error('공식 문항의 테마·개념 연결 오류');
  }
}
export function mergeTags(existing,incoming,choices){
  const byId=new Map(existing.map(t=>[t.id,t]));
  for(const t of incoming){
    const prior=byId.get(t.id);
    byId.set(t.id,versioned(prior,t,t.subject+' '+t.number+'번 분류',choices));
  }
  return [...byId.values()];
}

export function coverage(s,index,today=new Date()){
  s=analysisArchive(s);
  const docs=index.docs,qs=new Map(s.questions.map(q=>[q.id,q])),tags=new Map((s.bankTags||[]).map(t=>[t.id,t]));
  const papers=new Map((s.officialPapers||[]).map(p=>[p.id,p])),groups=new Map(),age=date=>(today-Date.parse(date))/86400000;
  function group(subject,theme='',concept=''){
    const key=JSON.stringify([subject,theme,concept]);
    if(!groups.has(key))groups.set(key,{subject,theme,concept,label:concept||index.themeMap.get(theme)?.title||'미분류',tested:0,correct:0,
      answered:new Set(),sources:new Set(),editions:new Set(),years:new Map(),recent7:0,recent30:0,wrong:0,reviews:0,reviewCorrect:0,reasons:new Map(),last:''});
    return groups.get(key);
  }
  const subjectsFor=(d,n)=>{
    if(!d||d.deleted)return [];
    const q=qs.get(d.id+'#'+n),tag=tags.get(d.officialPaperId+'-Q'+n),theme=q?.theme||tag?.theme||'';
    return [group(d.subject,theme),...(tag?.concept?[group(d.subject,theme,tag.concept)]:[])];
  };
  function touch(g,when){if(when>g.last)g.last=when}
  for(const t of index.catalog)group(t.subject,t.id);
  for(const t of tags.values()){
    const p=papers.get(t.paperId);if(!p||(!t.theme&&!t.concept))continue;
    for(const g of [group(t.subject,t.theme),...(t.concept?[group(t.subject,t.theme,t.concept)]:[])]){
      g.sources.add(t.group||t.id);g.editions.add(p.examId);
      if(!g.years.has(p.year))g.years.set(p.year,new Set());g.years.get(p.year).add(p.examId);
    }
  }
  const sessions=new Map(s.sessions.map(a=>[a.id,a]));
  for(const e of s.events){
    const a=sessions.get(e.session),d=docs.get(a?.doc);
    for(const g of subjectsFor(d,e.number)){
      g.wrong++;g.answered.add(e.q);touch(g,e.date);
      const days=age(e.date);if(days>=0&&days<=7)g.recent7++;if(days>=0&&days<=30)g.recent30++;
      const reason=a.grading?.details?.[e.number]?.reason;if(reason)g.reasons.set(reason,(g.reasons.get(reason)||0)+1);
    }
  }
  function marked(d,n,correct,date){
    for(const g of subjectsFor(d,n)){g.tested++;if(correct)g.correct++;g.answered.add(d.id+'#'+n);touch(g,date)}
  }
  for(const a of s.sessions)if(a.grading){
    if(a.grading.confirmed){const wrong=new Set(a.grading.wrong);for(let n=1;n<=a.grading.total;n++)marked(docs.get(a.doc),n,!wrong.has(n),a.grading.updated)}
    else for(const [n,value] of Object.entries(a.grading.details||{}))if(value.state==='정답')for(const g of subjectsFor(docs.get(a.doc),Number(n)))g.answered.add(a.doc+'#'+n);
  }
  for(const w of s.worksheets||[])for(const a of w.attempts)if(a.confirmed){
    const wrong=new Set(a.wrong);w.refs.forEach((r,i)=>covers(w,a,i+1)&&marked(docs.get(r.doc),r.number,!wrong.has(i+1),a.updated));
  }
  for(const r of s.reviews){
    const q=qs.get(r.q);if(!q||!['오답','정답'].includes(r.outcome))continue;
    for(const g of subjectsFor(docs.get(q.doc),q.number)){g.reviews++;if(r.outcome==='정답')g.reviewCorrect++;touch(g,r.date)}
  }
  return [...groups.values()].sort((a,b)=>b.recent7-a.recent7||b.wrong-a.wrong||b.editions.size-a.editions.size||a.label.localeCompare(b.label,'ko'));
}
