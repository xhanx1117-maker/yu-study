import {tagIndex} from './topic-model.js';
// A booklet question can occur in another form under a different number.
export function contentKey(p,q){
  return p.subject+'|'+(q.group?'group:'+q.group:'text:'+q.parts.join('|').normalize('NFKC').replace(/\s+/g,''));
}

export function attemptEvidence(s){
  const done=new Set(),printed=new Set(),now=Date.now(),documents=new Map(s.documents.map(d=>[d.id,d]));
  const mark=(set,doc,n)=>{const d=documents.get(doc);if(d?.officialPaperId)set.add(d.officialPaperId+'-Q'+n)};
  for(const event of s.events){const i=event.q.lastIndexOf('#');if(i>0)mark(done,event.q.slice(0,i),event.number)}
  for(const a of s.sessions){
    const grade=a.grading;if(!grade)continue;
    if(grade.confirmed)for(let n=1;n<=grade.total;n++)mark(done,a.doc,n);
    else for(const [n,v] of Object.entries(grade.details||{}))if(['정답','오답'].includes(v.state))mark(done,a.doc,n);
  }
  for(const sheet of s.worksheets||[])for(const [i,r] of sheet.refs.entries()){
    if(now-Date.parse(sheet.created)<=30*86400000)mark(printed,r.doc,r.number);
    if(sheet.attempts.some(a=>a.confirmed||a.wrong.includes(i+1)))mark(done,r.doc,r.number);
  }
  return {done,printed};
}

export async function selectMock(s,filters,read,progress=()=>{},random=Math.random){
  const {subjects,exam,from,to,per,unseen,excludePrinted,query}=filters;
  if(!Number.isInteger(per)||per<1||per>50||!subjects.length||from>to)throw Error('과목별 문항 수와 연도 범위를 확인하세요.');
  const evidence=attemptEvidence(s),blocked=new Set(),candidates=new Map();
  const docs=new Map(s.documents.map(d=>[d.hash,d])),papers=(s.officialPapers||[]);
  const wanted=p=>subjects.includes(p.subject)&&(!exam||p.exam===exam)&&p.year>=from&&p.year<=to&&p.pdfHash;
  const norm=v=>v.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,'');
  const needle=norm(query||''),tagFor=tagIndex(s);
  const knownPapers=new Set([...evidence.done,...evidence.printed].map(id=>id.slice(0,id.lastIndexOf('-Q'))));
  const examined=papers.filter(p=>wanted(p)||knownPapers.has(p.id));
  for(const [i,p] of examined.entries()){
    progress(i+1,examined.length);const rows=await read(p),d=docs.get(p.pdfHash),candidate=wanted(p)&&(!d||!d.deleted&&(!d.officialPaperId||d.officialPaperId===p.id));
    for(const q of rows){
      const key=contentKey(p,q);
      if(unseen&&evidence.done.has(q.id)||excludePrinted&&evidence.printed.has(q.id))blocked.add(key);
      if(!candidate||q.status!=='공개 정답')continue;
      const t=tagFor(p,q);
      if(filters.theme&&filters.theme!==t?.theme||filters.difficulty&&filters.difficulty!==t?.difficulty||
        needle&&!norm(q.parts.join(' ')+' '+(t?.concept||'')).includes(needle))continue;
      const old=candidates.get(key);
      if(!old||d?.officialPaperId===p.id&&!old.local)candidates.set(key,{p,number:q.number,id:q.id,key,local:d?.officialPaperId===p.id,rank:random()});
    }
  }
  const pool=[...candidates.values()].filter(c=>!blocked.has(c.key)).sort((a,b)=>a.rank-b.rank);
  const selected=[],counts={};
  for(const subject of subjects){
    const rows=pool.filter(r=>r.p.subject===subject);counts[subject]=rows.length;
    selected.push(...rows.slice(0,per));
  }
  return {selected,counts};
}
