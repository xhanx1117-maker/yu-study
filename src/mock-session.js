import {covers,gradeCount} from './subject-grading.js';
import {policySubject,reviewInfo} from './source-review.js';
import {gradeOf} from './exam-identity.js';
import {libraryExamCategory} from './library-labels.js';
import {passageBlocks} from './session-passages.js';
import {languageType,typeBalance} from './session-language.js';
import {inMockExamRange,isLanguage,modernLanguageSource} from './mock-source-scope.js';
import {sessionSubjects,sheetPosition} from './session-format.js';

export {sessionSubjects};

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
  const {doc,paper,years}=row,year=Number(years.examYear),language=isLanguage(row.subject);
  if(!Number.isInteger(year)||year<2015||year>(language?options.year:Math.min(options.year,2026))||years.conflict||!row.mockEligible||
    !inMockExamRange(doc,paper)||doc?.deleted||doc?.libraryHidden||paper?.libraryHidden||
    options.blocked?.has(paper?.id)||options.blocked?.has(doc?.id))return;
  const source=doc||paper,category=libraryExamCategory(source,paper);
  const grade=gradeOf(source.grade||source.exam)||gradeOf(paper?.exam)||gradeOf(source.title);
  if(language&&!modernLanguageSource(row,category))return;
  const primary=language||['국가직','지방직','서울시'].includes(category)&&grade==='9급';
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
  const review=!language&&(row.sourceReview||reviewInfo(options.tags?.get(row.id),row.doc));
  return {row,theme,weak,key,score,confirmed,primary,year,category,review,kind:language?languageType(row):''};
}

// Keep the best complete original of a connected set. Alternate forms share
// evidence (solved/printed), but their stems and page crops cannot be mixed.
function sectionPool(rows,options,targets,random){
  const byRow=new Map(),required=new Map(),blocked=new Set();
  const reason=new Map(),solved=new Set(),recent=new Set(),held=new Set();
  let id=0;
  for(const bucket of groupRows(rows)){
    const key=++id;
    for(const r of bucket.rows)byRow.set(r,key);
    if(options.reserved?.size&&bucket.rows.some(r=>options.reserved.has(r.doc?.id)||options.reserved.has(r.paper?.id)))blocked.add(key);
    const checks=policySubject(options.subject)?bucket.rows.map(r=>r.sourceReview||reviewInfo(options.tags?.get(r.id),r.doc)):[];
    if(checks.length&&options.policy!=='all'&&(checks.some(r=>r.blocked)||options.policy==='checked'&&!checks.some(r=>r.checked)))reason.set(key,held);
    else if(options.unseen&&bucket.rows.some(r=>r.done))reason.set(key,solved);
    else if(options.unprinted&&bucket.rows.some(r=>r.printed))reason.set(key,recent);
  }
  const blocks=passageBlocks(rows),best=new Map();
  for(const block of blocks){
    const keys=block.rows.map(row=>byRow.get(row));
    block.keys=new Set(keys);
    if(block.incomplete||block.keys.size!==keys.length){
      for(const k of keys)blocked.add(k);
      continue;
    }
    if(keys.length===1)continue;
    for(const key of keys){
      if(!required.has(key))required.set(key,new Set());
      for(const other of keys)required.get(key).add(other);
    }
  }
  for(const {rows:members,keys} of blocks){
    if(members.some(r=>blocked.has(byRow.get(r))))continue;
    if([...keys].some(k=>required.has(k)&&required.get(k).size!==keys.size))continue;
    // Only offer to relax a history filter when the complete block can
    // otherwise be used. An old language paper cannot resolve a shortage.
    const excluded=[...keys].filter(k=>reason.has(k));
    const items=members.map(row=>candidate(row,options,targets,excluded.length?()=>0:random));
    if(items.some(item=>!item))continue;
    if(excluded.length){
      for(const k of excluded)reason.get(k).add(k);
      continue;
    }
    const score=items.reduce((v,item)=>v+item.score,0)/items.length;
    const key=Math.min(...keys);
    if(!best.has(key)||score>best.get(key).score)best.set(key,{items,score});
  }
  return {pool:[...best.values()],solved:solved.size,recent:recent.size,held:held.size};
}

// With a maximum of 25 slots a bit set covers every reachable length. Never
// break up a reading passage or strand a slot if an exact fill is possible.
function reachable(pool,limit,omit=-1){
  const mask=(1<<(limit+1))-1;
  let bits=1;
  for(const {items} of pool){
    if(items.length===omit){omit=-1;continue}
    if(items.length<=limit)bits=(bits|bits<<items.length)&mask;
    if(bits===mask)break;
  }
  return bits;
}

export function chooseSection(rows,plan,options,random=Math.random){
  const {subject,per,focus}=options;
  if(!sessionSubjects.includes(subject)||!Number.isInteger(per)||per<1||per>25||!Number.isInteger(options.year))
    throw Error('실전 구성의 과목, 연도, 문항 수를 확인하세요.');
  const {pool,solved,recent,held}=sectionPool(rows.filter(r=>r.subject===subject),options,weakThemes(plan,subject),random);
  const candidates=pool.flatMap(g=>g.items),balance=typeBalance(candidates);
  const selected=[],themes=new Map(),papers=new Map(),available=candidates.length;
  const quota=Math.ceil(per*(focus ? .5 : .25));
  let targeted=0,filled=0;
  const possible=reachable(pool,per),limit=31-Math.clz32(possible);
  const weight=({theme,key,weak,score,kind})=>{
    const priority=weak&&filled<quota?22+(weak.repeat||weak.count>=2?6:0)+4/(1+weak.order):0;
    return score+priority+balance.priority(kind,filled)-(papers.get(key)||0)*1.8-(theme?(themes.get(theme)||0)*5:0);
  };
  while(filled<limit){
    const room=limit-filled,allowed=new Map();
    let index=-1,top=-Infinity;
    for(const [j,{items}] of pool.entries()){
      const size=items.length;
      if(size>room)continue;
      if(!allowed.has(size))allowed.set(size,Boolean(reachable(pool,room-size,size)&1<<(room-size)));
      if(!allowed.get(size))continue;
      const value=items.reduce((sum,item)=>sum+weight(item),0)/size;
      if(value>top){top=value;index=j}
    }
    if(index<0)throw Error('공통 지문을 포함한 문항 수를 확인하세요.');
    const [{items}]=pool.splice(index,1);
    for(const row of items){
      if(filled++<quota&&row.weak)targeted++;
      if(row.theme)themes.set(row.theme,(themes.get(row.theme)||0)+1);
      papers.set(row.key,(papers.get(row.key)||0)+1);balance.record(row.kind);
    }
    selected.push(items);
  }
  // Keep weak items anonymous while preserving the source order inside each passage.
  for(let i=selected.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));[selected[i],selected[j]]=[selected[j],selected[i]];
  }
  const section={subject,available,solved,recent,held,deficit:per-filled,targeted,possible};
  updateSection(section,selected);
  if(options.editable&&filled===per)section.editor=sectionEditor(section,selected,pool.map(g=>g.items));
  return section;
}

function updateSection(section,selected){
  const picked=selected.flat(),origins=new Map(),types=new Map();
  for(const {year,category,kind} of picked){
    const label=year+' '+category;
    origins.set(label,(origins.get(label)||0)+1);
    if(kind)types.set(kind,(types.get(kind)||0)+1);
  }
  Object.assign(section,{topics:new Set(picked.map(i=>i.theme).filter(Boolean)).size,types,origins,
    passages:selected.filter(block=>block.length>1).length,checked:picked.filter(i=>i.review?.checked).length,
    flagged:picked.filter(i=>i.review?.blocked).length,
    weak:picked.filter(i=>i.weak).length,publicKeys:picked.filter(i=>i.confirmed).length,
    basic:picked.filter(i=>i.primary).length,pending:picked.filter(i=>i.row.ready!=='ready').length,
    items:selected.flatMap(group=>group.map(({row:r},i)=>({docId:r.doc?.id,p:r.paper||r.doc,number:r.number,
      ...(i===0&&group.length>1?{passageLength:group.length}:{}),themeIds:r.review?[]:r.themeIds})))});
}

// The reserve contains only unused, already filtered, disjoint source groups.
// A passage is a unit. Never trade a passage for unrelated single questions.
function sectionEditor(section,selected,reserve){
  const history=selected.map(()=>[]);
  const available=group=>reserve.some(g=>g.length===group.length);
  function change(index,undo=false){
    const group=selected[index];
    if(!group)return false;
    if(undo){
      if(!history[index].length)return false;
      reserve.push(group);selected[index]=history[index].pop();
    }else{
      let best=-1,weight=-Infinity;
      for(const [i,g] of reserve.entries()){
        if(group.length!==g.length)continue;
        const value=g.reduce((v,r,j)=>v+r.score+(r.theme&&r.theme===group[j].theme?30:0)+
          (r.kind&&r.kind===group[j].kind?30:0)+(r.weak&&group[j].weak?5:0),0);
        if(value>weight){best=i;weight=value}
      }
      if(best<0)return false;
      history[index].push(group);selected[index]=reserve.splice(best,1)[0];
    }
    updateSection(section,selected);
    return true;
  }
  function list(){
    let pos=1;
    return selected.map((group,i)=>{
      const start=pos;pos+=group.length;
      const first=group[0],last=group.at(-1);
      return {start,end:pos-1,canReplace:available(group),canUndo:history[i].length>0,
        description:[first.year+' '+first.category,first.row.number+(group.length>1?'~'+last.row.number:'')+'번',
          first.kind||first.review?.label].filter(Boolean).join(' · '),
        excerpt:String(first.row.excerpt||'').replace(/\s+/gu,' ').trim().slice(0,92)};
    });
  }
  return {list,change};
}

export function roundOutcome(round){
  const history=round.sheet?.attempts||[],latest=history.at(-1);
  const attempts=history.filter(a=>a.gradedSubject===latest?.gradedSubject);
  if(!latest||!round.rows.length)return null;
  const subjects=new Map(),wrong=new Set(latest.wrong),flags=new Set(latest.uncertain);
  round.rows.forEach((row,i)=>{
    if(!covers(round.sheet,latest,i+1))return;
    const key=sheetPosition(round.sheet,i+1)?.subject||row.source?.subject||'기타';
    if(!subjects.has(key))subjects.set(key,{subject:key,total:0,wrong:[],flags:0,...(latest.minutes?.[key]?{minutes:latest.minutes[key]}:{})});
    const result=subjects.get(key);result.total++;
    if(wrong.has(i+1))result.wrong.push(i+1);
    if(flags.has(i+1))result.flags++;
  });
  const score=a=>Math.round(1000*(1-a.wrong.length/(a.gradedSubject?gradeCount(round.sheet,a):round.rows.length)))/10;
  const confirmed=attempts.filter(a=>a.confirmed);
  return {subjects:[...subjects.values()],wrong:[...wrong],flags:[...flags],attempt:attempts.length,
    score:latest.confirmed?score(latest):null,first:latest.confirmed&&confirmed.length>1?score(confirmed[0]):null};
}
