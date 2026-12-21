import {covers} from './subject-grading.js';
import {isPsatVerbal} from './psat-scope.js';
const clean=s=>String(s||'').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,'');
export function reviewGenerated(n){
  if(!n||n.kind!=='mockQuestion'||!n.subjects||n.subjects.length!==1)return '원문 한 과목에서 출제한 문항을 선택하세요.';
  if(!n.body?.trim()||!Array.isArray(n.choices)||n.choices.length<2||n.choices.length>5||n.choices.some(c=>!c.trim())||
    new Set(n.choices.map(clean)).size!==n.choices.length||!Number.isInteger(Number(n.answer))||Number(n.answer)<1||Number(n.answer)>n.choices.length)return '중복되지 않는 선지와 한 개의 정답이 필요합니다.';
  if(!n.solution?.trim()||!Array.isArray(n.optionReasons)||n.optionReasons.length!==n.choices.length||n.optionReasons.some(t=>!t.trim()))return '정답 근거와 모든 선지의 해설을 입력하세요.';
  if(n.subjects.includes('행정법')&&(!n.asOf||!n.sources?.length))return '행정법 문항은 확인한 법령·판례 출처와 기준일이 필요합니다.';
  return '';
}
export function selectGenerated(s,{subjects,per,unseen,excludePrinted,query='',difficulty='',theme='',weakTopics,examFamily,exam},random=Math.random){
  const docs=new Map(s.documents.map(d=>[d.id,d])),known=new Map(s.documents.filter(d=>d.generatedItem).map(d=>[d.generatedItem.noteId,d]));
  const attempted=new Set(),recent=new Set();
  for(const a of s.sessions)if(a.grading?.confirmed||a.grading?.wrong?.length||Object.values(a.grading?.details||{}).some(v=>['정답','오답'].includes(v.state)))attempted.add(docs.get(a.doc)?.generatedItem?.noteId);
  for(const e of s.events){const i=e.q.lastIndexOf('#');attempted.add(docs.get(e.q.slice(0,i))?.generatedItem?.noteId)}
  for(const w of s.worksheets||[])for(const [i,r] of w.refs.entries()){
    const id=docs.get(r.doc)?.generatedItem?.noteId;if(!id)continue;
    if(Date.now()-Date.parse(w.created)<=30*86400000)recent.add(id);
    if(w.attempts.some(a=>covers(w,a,i+1)&&(a.confirmed||a.wrong.includes(i+1))))attempted.add(id);
  }
  const papers=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  const topics=new Map((s.bankTags||[]).map(t=>[t.id,t])),qs=new Map(s.questions.map(q=>[q.id,q])),pool=new Map();
  for(const n of s.studyNotes||[]){
    if(n.drill||n.hiddenAt||!n.verified||reviewGenerated(n)||known.get(n.id)?.deleted||unseen&&attempted.has(n.id)||excludePrinted&&recent.has(n.id))continue;
    const subject=n.subjects[0];if(!subjects.includes(subject))continue;
    const refs=[...(n.officialIds||[]),...n.questionIds],tags=refs.map(id=>topics.get(id)).filter(Boolean);
    const psatSources=refs.map(id=>{
      const d=docs.get(qs.get(id)?.doc||id.split('#')[0]);
      return papers.get(d?.officialPaperId)||d||papers.get(id.split('-Q')[0]);
    }).filter(isPsatVerbal);
    if(psatSources.length?!psatSources.some(p=>p.exam===exam):isPsatVerbal({exam}))continue;
    if(weakTopics&&!tags.some(t=>weakTopics.has(t.theme)||weakTopics.has(t.concept))&&!refs.some(id=>weakTopics.has(qs.get(id)?.theme)))continue;
    if(examFamily&&!tags.some(t=>(s.officialPapers||[]).some(p=>p.id===t.paperId&&p.exam.includes(examFamily))))continue;
    if(difficulty&&!tags.some(t=>t.difficulty===difficulty)||theme&&!refs.some(id=>qs.get(id)?.theme===theme)&&!tags.some(t=>t.theme===theme))continue;
    if(query&&!clean([n.title,n.body,...n.choices,...tags.map(t=>t.concept)].join(' ')).includes(clean(query)))continue;
    const key=subject+'|'+clean([n.body,...n.choices].join('|'));
    if(!pool.has(key))pool.set(key,{note:n,p:{subject,title:n.title},number:1,id:n.id,key,rank:random()});
  }
  const all=[...pool.values()].sort((a,b)=>a.rank-b.rank),selected=[],counts={};
  for(const sub of subjects){const rows=all.filter(r=>r.p.subject===sub);counts[sub]=rows.length;selected.push(...rows.slice(0,per))}
  return {selected,counts};
}
