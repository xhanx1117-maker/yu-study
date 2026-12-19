import {sheetPosition} from './session-format.js';
import {gradeOf} from './exam-identity.js';
import {topicLevels} from './topic-model.js';

const unique=values=>[...new Set(values.filter(Boolean))];
// Printed papers stay whole. A shelf edition can be opened per subject.
export function roundFolders(subjects,rounds,editions){
  const folders=new Map([['',{rounds,editions}]]);
  for(const name of subjects){
    const saved=rounds.filter(r=>r.subjects.includes(name));
    const books=editions.filter(e=>e.papers.has(name)).map(e=>({
      ...e,papers:new Map([[name,e.papers.get(name)]])
    }));
    if(saved.length||books.length)folders.set(name,{rounds:saved,editions:books});
  }
  return folders;
}

export function storedRounds(s,index){
  const docs=new Map(s.documents.map(d=>[d.id,d]));
  const questions=new Map((s.questions||[]).map(q=>[q.doc+'#'+q.number,q]));
  const tags=new Map((s.bankTags||[]).map(t=>[t.id,t]));
  const plans=new Map((s.collectionPlans||[]).map(p=>[p.id,p]));
  const bySource=new Map();
  function metadata(source){
    if(!bySource.has(source))bySource.set(source,{paper:index.paperFor(source)});
    return bySource.get(source);
  }
  function summarize(item,refs,doc,plan){
    const rows=refs.map(ref=>{
      const source=docs.get(ref.doc),meta=source&&metadata(source),paper=meta?.paper,q=questions.get(ref.doc+'#'+ref.number);
      const tag=tags.get((paper?.id||source?.officialPaperId)+'-Q'+ref.number);
      const level=q?.difficulty||tag?.difficulty;
      const detail=source?.generatedItem;
      const hasExplanation=Boolean(source&&!source.deleted&&(source.practicePaper||detail?.solution||
        q?.solution?.text?.trim()||(meta.notes??=index.notesFor(source)).has(ref.number)));
      return {ref,source,paper,question:q,themeIds:unique([q?.theme||tag?.theme,...(q?.secondary||[]),...(tag?.secondary||[])]),
        level:topicLevels.includes(level)?level:'',hasExplanation};
    });
    const subjects=unique([doc?.subject,...rows.map((r,i)=>sheetPosition(doc?null:item,i+1)?.subject||r.source?.subject)]);
    const kinds=rows.map(r=>r.source?.generatedItem?.variant||'');
    const anyGenerated=kinds.some(Boolean),allGenerated=kinds.length&&kinds.every(Boolean);
    const personal=rows.filter(r=>r.source?.practicePaper).length;
    const kind=item.training?'취약 유형 집중':personal?personal===rows.length?'창작 모의고사':'창작·기출 혼합':doc?'등록 모의고사':allGenerated?kinds.every(k=>k==='신규')?'AI 신규 문항':'신규·변형 문항':
      anyGenerated?'기출·신규 혼합':item.numbering||plan?.mode==='mock'||item.title.includes('기출 재구성 모의고사')?'기출 재구성':
      plan?.mode==='all'?'테마별 기출':'맞춤 문제지';
    const rated=rows.filter(r=>r.level),levels=unique(rated.map(r=>r.level));
    const level=rows.length&&rated.length===rows.length?(levels.length===1?levels[0]:'혼합'):'';
    const sources=unique(rows.map(r=>r.paper?.exam||(!r.source?.generatedItem&&r.source?.exam))).filter(Boolean);
    const grades=unique([doc?.grade||gradeOf(doc?.exam||doc?.title||''),...sources.map(gradeOf)]);
    const count=doc?(rows.length||null):refs.length;
    const label=String(item.round||'').trim();
    const round=label?(/^\d+$/u.test(label)?'제'+label+'회':label):item.title.match(/제\s*\d+\s*회/u)?.[0]||'';
    return {id:item.id,title:item.title,created:item.created||'',count,subjects,kind,level,rated:rated.length,grades,
      sources,round,volume:item.volumeNumber||0,rows,sheet:doc?null:item,doc,
      target:typeof item.targetExam==='string'?item.targetExam:'',explanations:rows.filter(r=>r.hasExplanation).length};
  }
  const sheets=(s.worksheets||[]).map(w=>summarize(w,w.refs,null,plans.get(w.planId)));
  const originals=s.documents.filter(d=>!d.deleted&&!d.generatedItem&&!d.practicePaper&&d.type==='모의고사').map(doc=>{
    const count=metadata(doc).paper?.count||(doc.countKnown||doc.countLocked?doc.count:0);
    return summarize(doc,Array.from({length:count},(_,i)=>({doc:doc.id,number:i+1})),doc);
  });
  return [...sheets,...originals].sort((a,b)=>b.created.localeCompare(a.created)||a.title.localeCompare(b.title,'ko')||a.id.localeCompare(b.id));
}
