import {practicePolicies} from './exam-sittings.js';
import {originalArchive} from './analysis-policy.js';
import {covers} from './subject-grading.js';
import {isPsatVerbal,inPracticeScope} from './psat-scope.js';
import {tagIndex} from './topic-model.js';
import {resourceIndex} from './study-resources.js';
import {inMockExamRange} from './mock-source-scope.js';
// A booklet question can occur in another form under a different number.
export function contentKey(p,q){
  return (isPsatVerbal(p)?'psat|':'')+p.subject+'|'+(q.group?'group:'+q.group:'text:'+q.parts.join('|').normalize('NFKC').replace(/\s+/g,''));
}

export function attemptEvidence(s,resources){
  s=s[originalArchive]||s;
  const {reserved,solved}=practicePolicies(s,resources);
  const done=new Set(),printed=new Set(),now=Date.now(),documents=new Map(s.documents.map(d=>[d.id,d]));
  const mark=(set,doc,n)=>{const d=documents.get(doc);const p=d&&!d.deleted&&(resources?.paperFor(d)?.id||d.officialPaperId);if(d&&!d.deleted)set.add(doc+'#'+n);if(p)set.add(p+'-Q'+n)};
  for(const event of s.events){const i=event.q.lastIndexOf('#');if(i>0)mark(done,event.q.slice(0,i),event.number)}
  for(const a of s.sessions){
    const grade=a.grading;if(!grade)continue;
    if(grade.confirmed)for(let n=1;n<=grade.total;n++)mark(done,a.doc,n);
    else for(const [n,v] of Object.entries(grade.details||{}))if(['정답','오답'].includes(v.state))mark(done,a.doc,n);
  }
  for(const sheet of s.worksheets||[])for(const [i,r] of sheet.refs.entries()){
    if(now-Date.parse(sheet.created)<=30*86400000)mark(printed,r.doc,r.number);
    if(sheet.attempts.some(a=>covers(sheet,a,i+1)&&(a.confirmed||a.wrong.includes(i+1))))mark(done,r.doc,r.number);
  }
  for(const e of s.outputLog||[])if(now-Date.parse(e.at)<=30*86400000)for(const id of e.questions||[])printed.add(id);
  for(const d of [...s.documents,...(resources?.virtual||[])])if(solved.has(d.id)){
    const p=resources?.paperFor?.(d)?.id||d.officialPaperId;
    for(let n=1;n<=d.count&&n<=300;n++){
      done.add(d.id+'#'+n);if(p)done.add(p+'-Q'+n);
    }
  }
  return {done,printed,reserved};
}

export async function selectMock(s,filters,read,progress=()=>{},random=Math.random){
  const {subjects,exam,from,to,per,unseen,excludePrinted,query}=filters;
  if(!Number.isInteger(per)||per<1||per>50||!subjects.length||from>to)throw Error('과목별 문항 수와 연도 범위를 확인하세요.');
  const resources=filters.resources||resourceIndex(s);
  const evidence=attemptEvidence(s,resources),blocked=new Set(),candidates=new Map(),trend=new Map(),seenTrend=new Set();
  const papers=(s.officialPapers||[]).filter(p=>!filters.mockExamOnly||inMockExamRange(p));
  const wanted=p=>inPracticeScope(p,exam)&&subjects.includes(p.subject)&&(!exam||p.exam===exam)&&(!filters.examFamily||p.exam?.includes(filters.examFamily))&&p.year>=from&&p.year<=to&&p.pdfHash;
  const norm=v=>v.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,'');
  const needle=norm(query||''),tagFor=tagIndex(s);
  const knownPapers=new Set([...evidence.done,...evidence.printed].map(id=>id.slice(0,id.lastIndexOf('-Q'))));
  const examined=papers.filter(p=>wanted(p)||inPracticeScope(p,exam)&&(knownPapers.has(p.id)||evidence.reserved.has(p.id)));
  for(const [i,p] of examined.entries()){
    progress(i+1,examined.length);const rows=await read(p),d=resources.originalFor(p);
    const scoped=wanted(p)&&(!filters.mockExamOnly||inMockExamRange(p,d));
    const candidate=scoped&&(d||!resources.trashedPapers.has(p.id));
    for(const q of rows){
      const key=contentKey(p,q);
      const tag=tagFor(p,q);
      if(scoped&&!seenTrend.has(key)){
        seenTrend.add(key);
        if(!trend.has(p.subject))trend.set(p.subject,{subject:p.subject,total:0,classified:0,choiceCount:0,withChoices:0,stemLength:0,withStem:0,topics:new Map()});
        const g=trend.get(p.subject),choices=q.parts.slice(3).filter(Boolean).length,stem=q.parts.slice(0,3).filter(Boolean).join(' ');
        g.total++;if(choices){g.withChoices++;g.choiceCount+=choices}if(stem){g.withStem++;g.stemLength+=[...stem].length}
        if(tag?.theme||tag?.concept){g.classified++;const k=tag.theme||tag.concept;g.topics.set(k,(g.topics.get(k)||0)+1)}
      }
      if(evidence.reserved.has(p.id)||evidence.reserved.has(d?.id)||filters.excludeIds?.has(q.id)||unseen&&evidence.done.has(q.id)||excludePrinted&&evidence.printed.has(q.id))blocked.add(key);
      if(!candidate||q.status!=='공개 정답')continue;
      const t=tag;
      if(filters.concept&&filters.concept!==t?.concept||filters.weakTopics&&!filters.weakTopics.has(t?.theme)&&!filters.weakTopics.has(t?.concept)||filters.theme&&filters.theme!==t?.theme||filters.difficulty&&filters.difficulty!==t?.difficulty||
        needle&&!norm(q.parts.join(' ')+' '+(t?.concept||'')).includes(needle))continue;
      const old=candidates.get(key);
      if(!old||d?.officialPaperId===p.id&&!old.local)candidates.set(key,{p,number:q.number,id:q.id,key,topic:t?.theme||t?.concept||'',local:d?.officialPaperId===p.id,rank:random()});
    }
  }
  const pool=[...candidates.values()].filter(c=>!blocked.has(c.key)).sort((a,b)=>a.rank-b.rank);
  const selected=[],counts={};
  for(const subject of subjects){
    const rows=pool.filter(r=>r.p.subject===subject);counts[subject]=rows.length;
    if(!filters.weightTopics||rows.length<=per){selected.push(...rows.slice(0,per));continue}
    const grouped=new Map();
    for(const r of rows){if(!grouped.has(r.topic))grouped.set(r.topic,[]);grouped.get(r.topic).push(r)}
    const g=trend.get(subject),weight=k=>k?g?.topics.get(k)||0:(g?.total||0)-(g?.classified||0);
    const bands=[...grouped].map(([key,items])=>({items,weight:weight(key),used:0}));
    for(let i=0;i<per;i++){
      const band=bands.filter(b=>b.used<b.items.length).sort((a,b)=>b.weight/(b.used+1)-a.weight/(a.used+1)||a.items[a.used].rank-b.items[b.used].rank)[0];
      selected.push(band.items[band.used++]);
    }
  }
  return {selected,counts,trend:[...trend.values()]};
}
