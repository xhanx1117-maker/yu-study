import {gradeOf} from './exam-identity.js';
import {libraryExamCategory} from './library-labels.js';
import {inMockExamRange} from './mock-source-scope.js';
import {defaultSubjects} from './project-context.js';

export const sessionSubjects=defaultSubjects;

// Form, number and source PDF are not stable across the different booklets of one exam.
// Join only verified groups, complete-text signatures or identical positions in identical PDFs.
function groupRows(rows){
  const aliases=new Map(),buckets=new Set();
  for(const row of rows){
    const ids=[row.id,...(row.sourceIds||[])].filter(Boolean).map(id=>'id:'+id);
    if(row.detail?.group)ids.push('group:'+row.detail.group);
    if(row.signature)ids.push('text:'+row.signature);
    const hash=row.doc?.hash||row.paper?.pdfHash;
    if(hash)ids.push('pdf:'+hash+'#'+row.number);
    const matches=new Set(ids.map(id=>aliases.get(id)).filter(Boolean));
    const bucket=matches.values().next().value||{rows:[],keys:new Set()};
    buckets.add(bucket);
    for(const old of matches){
      if(old===bucket)continue;
      buckets.delete(old);
      for(const id of old.keys){bucket.keys.add(id);aliases.set(id,bucket)}
      bucket.rows.push(...old.rows);
    }
    for(const id of ids){aliases.set(id,bucket);bucket.keys.add(id)}
    bucket.rows.push(row);
  }
  return buckets;
}

function weakThemes(plan,subject){
  const targets=new Map();
  for(const topic of plan?.ranked||[]){
    if(topic.subject!==subject||!topic.theme||!topic.items.length)continue;
    const hit=targets.get(topic.theme)||{count:0,repeat:false,order:targets.size};
    hit.count+=topic.items.length;
    hit.repeat||=Boolean(topic.repeated);
    targets.set(topic.theme,hit);
  }
  return targets;
}

function primaryTheme(row,tags){
  if(row.review)return '';
  if(!tags)return row.themeIds[0]||'';
  // Never promote a secondary-only tag or a conflicting manual override to a primary match.
  const locals=(row.sourceIds||[]).filter(id=>id!==row.id||!row.paper).map(id=>tags.get(id)).filter(Boolean);
  const primary=new Set(locals.map(q=>q.theme).filter(Boolean));
  if(primary.size>1)return '';
  const theme=primary.size?[...primary][0]:locals.some(q=>q.editVersions?.theme)?'':tags.get(row.id)?.theme;
  return theme&&row.themeIds.includes(theme)?theme:'';
}

function candidate(row,options,targets,random){
  const {doc,paper,years}=row,year=Number(years.examYear);
  if(!Number.isInteger(year)||year<2015||year>Math.min(options.year,2026)||years.conflict||!row.mockEligible||
    !inMockExamRange(doc,paper)||doc?.deleted||doc?.libraryHidden||paper?.libraryHidden||
    options.blocked?.has(paper?.id)||options.blocked?.has(doc?.id))return;
  const source=doc||paper,category=libraryExamCategory(source,paper);
  const grade=gradeOf(source.grade||source.exam)||gradeOf(paper?.exam)||gradeOf(source.title);
  const primary=['국가직','지방직','서울시'].includes(category)&&grade==='9급';
  if(!primary&&!options.expanded)return;
  // A linked answer PDF does not prove machine-readable question answers.
  const confirmed=row.answer==='공개 정답'&&Boolean(row.detail?.answer);
  if(!confirmed&&(options.publicOnly||row.answer!=='정답 원본 연결'))return;
  if(row.ready==='missing'||options.readyOnly&&row.ready!=='ready')return;
  if(row.ready!=='ready'&&(!row.bankPdf&&!doc||doc?.scanned))return;
  const theme=primaryTheme(row,options.tags),weak=targets.get(theme);
  const key=paper?.examId||[category,grade,year,row.round].join('|');
  // Prefer printable, verifiable recent questions and the current target exam.
  const score=(row.ready==='ready'?4:0)+(confirmed?3:0)+(primary?4:0)+
    (primary&&category===options.target?1:0)+(row.explanation?1:0)+Math.max(0,6-(options.year-year))*.6+random()*3;
  return {row,theme,weak,key,score,confirmed,primary,year};
}

export function chooseSection(rows,plan,options,random=Math.random){
  const {subject,per,unseen,unprinted,focus}=options;
  if(!sessionSubjects.includes(subject)||!Number.isInteger(per)||per<1||per>25||!Number.isInteger(options.year))
    throw Error('실전 구성의 과목, 연도, 문항 수를 확인하세요.');
  const targets=weakThemes(plan,subject),pool=[];
  let solved=0,recent=0;
  for(const bucket of groupRows(rows.filter(r=>r.subject===subject))){
    let best;
    for(const row of bucket.rows){
      const item=candidate(row,options,targets,random);
      if(item&&(!best||item.score>best.score))best=item;
    }
    if(!best)continue;
    if(unseen&&bucket.rows.some(r=>r.done)){solved++;continue}
    if(unprinted&&bucket.rows.some(r=>r.printed)){recent++;continue}
    pool.push(best);
  }
  const selected=[],themes=new Map(),papers=new Map(),available=pool.length;
  const quota=Math.ceil(per*(focus ? .5 : .25));
  let targeted=0;
  for(let n=0;n<per&&pool.length;n++){
    let index=0,top=-Infinity;
    for(let j=0;j<pool.length;j++){
      const {theme,key,weak,score}=pool[j],topicCount=themes.get(theme)||0;
      const need=weak&&n<quota;
      const priority=need?22+(weak.repeat||weak.count>=2?6:0)+4/(1+weak.order):0;
      const value=score+priority-(papers.get(key)||0)*1.8-(theme?topicCount*5:0);
      if(value>top){top=value;index=j}
    }
    const [row]=pool.splice(index,1);
    if(n<quota&&row.weak)targeted++;
    if(row.theme)themes.set(row.theme,(themes.get(row.theme)||0)+1);
    papers.set(row.key,(papers.get(row.key)||0)+1);
    selected.push(row);
  }
  // Do not reveal which serial numbers are remediation items by placing them first.
  for(let i=selected.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));[selected[i],selected[j]]=[selected[j],selected[i]];
  }
  return {subject,available,solved,recent,deficit:per-selected.length,topics:themes.size,targeted,
    weak:selected.filter(i=>i.weak).length,publicKeys:selected.filter(i=>i.confirmed).length,
    basic:selected.filter(i=>i.primary).length,pending:selected.filter(i=>i.row.ready!=='ready').length,
    items:selected.map(({row:r})=>({docId:r.doc?.id,p:r.paper||r.doc,number:r.number,themeIds:r.review?[]:r.themeIds}))};
}

export function roundOutcome(round){
  const attempts=round.sheet?.attempts||[],latest=attempts.at(-1);
  if(!latest||!round.rows.length)return null;
  const subjects=new Map(),wrong=new Set(latest.wrong);
  round.rows.forEach((row,i)=>{
    const key=row.source?.subject||'기타';
    if(!subjects.has(key))subjects.set(key,{subject:key,total:0,wrong:[]});
    const result=subjects.get(key);result.total++;
    if(wrong.has(i+1))result.wrong.push(i+1);
  });
  const score=a=>Math.round(1000*(1-a.wrong.length/round.rows.length))/10;
  const confirmed=attempts.filter(a=>a.confirmed);
  return {subjects:[...subjects.values()],wrong:[...wrong],attempt:attempts.length,
    score:latest.confirmed?score(latest):null,first:latest.confirmed&&confirmed.length>1?score(confirmed[0]):null};
}
