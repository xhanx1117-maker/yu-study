import {effectiveQuestion,guideSubject} from './b5-types.js';
import {automaticReason,recommendationFilter} from './question-scope.js';
import {analysisArchive,gradeWeight,paperOmissions,evidenceSample} from './analysis-policy.js';
import {covers} from './subject-grading.js';
import {challengeSignal,structuralChallenge,themeSimilarity} from './challenge.js';
import {recommendationSource} from './recommendation-outcomes.js';
import {practiceProfile} from './recommendation-profile.js';
import {compareRecommendations,enrichPaper,goalRanking} from './recommendation-ranking.js';
import {policySubject,reviewInfo} from './source-review.js';
import {isBroadTopic,namedIssues,promptConcepts} from './recommendation-clues.js';
import {isPsatVerbal} from './psat-scope.js';
import {dimensions,examSittings} from './exam-sittings.js';
import {materialKind} from './materials.js';
import {recommendationYears} from './recommendation-years.js';
import {studyDay} from './study-events.js';
import {coachPaperRef,dueCoachTasks} from './study-coach.js';
import {comparable,matchTopics,recommendationData,examPriority,reviewTargets} from './recommendation-focus.js';

function calendarDayIndex(){
  const values=new Map();
  return time=>{
    if(!values.has(time))values.set(time,Date.parse(studyDay(time)+'T00:00:00Z')/86400000);
    return values.get(time);
  };
}

export function recommendationQuestion(subject,q){
  const parts=q.parts||[],stem=comparable(parts[1]);
  const readable=stem&&!q.visual&&!q.warnings?.length;
  const issues=readable?namedIssues(subject,stem):[];
  const concepts=readable?promptConcepts(subject,parts[1],issues):[];
  const statements=[parts[0],parts[2]].filter(Boolean).join('\n');
  const combination=readable&&/것만을?(?:모두)?고르|것만(?:을)?모두|바르게연결/u.test(stem)
    &&new Set(statements.match(/[ㄱㄴㄷㄹㅁ](?=\s*[.．)])/gu)).size>=3;
  const namedStatements=combination?namedIssues(subject,comparable(statements)):[];
  // Named statements can establish a multi-step challenge. They can also
  // contain distractors and cannot, by themselves, establish the topic.
  // Distractors alone do not establish a question's main concept. Preserve the complete
  // passage and choices in the identity so a different scenario with the same stem is eligible.
  const choices=parts.slice(3).map(v=>v.normalize('NFKC').replace(/\s+/gu,' ').trim()).filter(Boolean);
  const content=readable&&choices.length>=2?JSON.stringify([
    ...parts.slice(0,3).map(v=>v.normalize('NFKC').replace(/\s+/gu,' ').trim()),choices.sort()
  ]):'';
  let challenge='';
  if(combination&&namedStatements.length>=2)challenge='서로 다른 개념의 진술을 각각 판정하는 조합형';
  if(issues.length>=2&&/비교|구별|차이|공통점|대조/u.test(stem))challenge='서로 다른 개념의 비교';
  const scenario=readable&&/사례|사안/u.test(stem)&&statements.length>=80;
  if(scenario&&new Set(statements.match(/[甲乙丙丁]/gu)).size>=2)challenge='사례 속 여러 당사자의 관계에 개념 적용';
  if(readable&&/사례|사안/u.test(stem)&&/예외|단서/u.test(stem)
    &&String(parts[0]||parts[2]||'').trim().length>=40)challenge='사례에서 원칙과 예외 구별';
  if(!challenge&&readable)challenge=structuralChallenge(subject,parts[1],statements);
  const scopeReason=automaticReason(subject,{parts,kind:q.concept});
  return {number:q.number,group:q.group||'',content,concepts,challenge,...(scopeReason?{scopeReason}:{})};
}

// Resolve the same sitting and year evidence before separating fresh and completed papers.
export function recommendationScope(s,source,papers,index,now,mode,reviewOnly){
  const byDoc=new Map(papers.filter(d=>!isPsatVerbal(d)&&!isPsatVerbal(index.paperFor(d))).map(d=>[d.id,d]));
  const originals=[...byDoc.values()].filter(d=>d.subject===source.subject&&materialKind(d)==='문제지');
  const {sitting,knownFiles}=examSittings(s,source.subject,originals,d=>index.paperFor(d));
  const years=recommendationYears(originals,d=>index.paperFor(d),studyDay(now),reviewOnly);
  const priorityFor=examPriority(s.targetExam,now);
  // In auto mode the source is merely the last completed paper, even after
  // a manual off-scope drill. It must not change the target grade.
  const sourceGrade=mode==='auto'?'9급':dimensions(source).grade||'9급';
  const excluded=new Set((s.nextPaperPreferences||[]).filter(r=>r.subject===source.subject&&r.mode!=='available'&&!(mode==='exam'&&r.mode==='reserved')).flatMap(r=>r.keys));
  function candidate(d,scope,expanded){
    if(mode==='auto'&&(d.practicePaper||d.generatedItem))return null;
    const priority=priorityFor(d,index.paperFor(d),scope,expanded);
    return priority&&{...priority,needsTopic:!priority.basic&&scope.grade!==sourceGrade};
  }
  return {byDoc,originals,sitting,knownFiles,years,excluded,priorityFor,candidate};
}

export function recommendationMapping(s,source,byDoc,profiles,index){
  const classified=new Map();
  function classify(doc,number,fields){
    if(!classified.has(doc))classified.set(doc,new Map());
    const table=classified.get(doc);
    const prev=table.get(number)||{};
    table.set(number,{...prev,...fields,
      concepts:[...new Set([...(prev.concepts||[]),...(fields.concepts||[])].filter(Boolean))]});
  }
  for(const [id,rows] of profiles)for(const row of rows)classify(id,row.number,row);
  function applyTag(id,number,row){
    const fields={};
    if(row.lawReview)fields.lawReview=row.lawReview;
    if(row.classificationNeedsReview||row.editVersions?.theme&&!row.theme)fields.unclassified=true;
    const concept=!row.classificationNeedsReview&&row.concept?.trim();
    if(concept&&concept!==row.theme&&concept!==source.subject&&concept!=='미분류'&&!isBroadTopic(concept)){
      fields.concepts=[concept];fields.tagConcept=concept;
    }
    if(row.theme||row.secondary?.length||row.editVersions?.theme||row.editVersions?.secondary||row.classificationNeedsReview){
      fields.theme=row.classificationNeedsReview?'':row.theme||'';
      fields.secondary=row.classificationNeedsReview?[]:row.secondary||[];
    }
    if(row.group)fields.group=row.group;
    if(row.difficulty&&!row.classificationNeedsReview)fields.difficulty=row.difficulty;
    if(row.text&&!row.visual&&!row.warnings?.length&&row.reviewed){
      const prompt=row.text.split(/[①②③④⑤]/u,1)[0];
      const clue=structuralChallenge(source.subject,prompt);
      if(clue)fields.challenge=clue;
      // A reviewed PDF may have no question bank. Only use a named first
      // line ending in a question. Never mine the body or the options.
      if(!fields.unclassified&&!concept&&!row.theme){
        const stem=prompt.split(/\r?\n/u).find(line=>line.trim())?.replace(/^\s*(?:문\s*)?\d{1,3}\s*[.．)]\s*/u,'').trim();
        if(stem?.endsWith('?')&&stem.length<120){
          const phrases=promptConcepts(source.subject,stem,namedIssues(source.subject,comparable(stem)));
          if(phrases.length===1)fields.concepts=phrases;
        }
      }
    }
    if(Object.keys(fields).length)classify(id,number,fields);
  }
  for(const q of s.questions||[])if(byDoc.get(q.doc)?.subject===source.subject)applyTag(q.doc,q.number,q);
  const groupedTags=new Map(),exactTags=new Set();
  for(const tag of s.bankTags||[]){
    if(tag.subject&&tag.subject!==source.subject)continue;
    const m=/^(.+)-Q(\d+)$/.exec(tag.id);
    if(!m||tag.paperId&&m[1]!==tag.paperId)continue;
    applyTag(m[1],+m[2],tag);exactTags.add(tag.id);
    if(!tag.group||tag.subject!==source.subject)continue;
    const old=groupedTags.get(tag.group);
    if(old===undefined)groupedTags.set(tag.group,tag);
    else if(old&&(old.concept!==tag.concept||old.difficulty!==tag.difficulty||
      old.theme!==tag.theme||JSON.stringify(old.secondary)!==JSON.stringify(tag.secondary)))groupedTags.set(tag.group,null);
  }
  for(const [id,rows] of profiles)for(const row of rows){
    const inherited=groupedTags.get(row.group);
    if(inherited&&!exactTags.has(id+'-Q'+row.number))applyTag(id,row.number,inherited);
  }
  const mapped=new Map();
  function mapping(d){
    if(mapped.has(d.id))return mapped.get(d.id);
    const bank=index.paperFor(d)?.id||d.officialPaperId||d.id,bankRows=classified.get(bank);
    const rows=new Map(bankRows);
    if(bank!==d.id)for(const [n,row] of classified.get(d.id)||[]){
      const shared=bankRows?.get(n);
      const replaced=row.theme!==undefined&&(row.theme!==shared?.theme||!row.theme);
      rows.set(n,{...shared,...row,tagConcept:row.tagConcept||(!replaced&&shared?.tagConcept),
        concepts:replaced?row.concepts:[...new Set([...(shared?.concepts||[]),...row.concepts])]});
    }
    if(guideSubject(d.subject))for(let n=1;n<=d.count;n++){
      const current=rows.get(n);
      if(current?.unclassified||current?.theme!==undefined)continue;
      const topic=effectiveQuestion(d,n,undefined,bank,null);
      if(topic?.theme)rows.set(n,{concepts:[],...current,theme:topic.theme,secondary:topic.secondary||[]});
    }
    if(policySubject(d.subject))for(const [n,row] of rows){
      if(reviewInfo(row,d).blocked)rows.set(n,{...row,hold:true});
    }
    mapped.set(d.id,rows);return rows;
  }
  return mapping;
}

export function nextPapers(s,source,papers,files,index,{expanded=false,now=new Date(),profiles=new Map(),mode='weak',booklets=new Map(),focusKey='',records=[],onFeedback,
  plan=s.documents&&s.books?recommendationData(s,index)(source.subject,now,undefined,profiles):null}={}){
  const excludedQuestion=recommendationFilter(s,index,profiles);
  const filtered=analysisArchive(s),sessions=new Set((filtered.sessions||[]).map(a=>a.id));
  const targets=reviewTargets(plan,source.subject,focusKey);
  const urgent=[...targets.values()].filter(t=>t.urgent).sort((a,b)=>b.score-a.score);
  const match=matchTopics(plan,source.subject,focusKey,targets);
  const {byDoc,originals,sitting,knownFiles,years,excluded,priorityFor,candidate}=recommendationScope(s,source,papers,index,now,mode);
  const dayNumber=calendarDayIndex(),day=dayNumber(now),scopeKey=source.id?sitting(source).id:null;
  const mapping=recommendationMapping(s,source,byDoc,profiles,index);
  const weak=new Map(),seen=new Set(),seenToday=new Set(),completed=new Set();
  function expose(keys,today){
    for(const k of keys){seen.add(k);if(today)seenToday.add(k)}
  }
  const keyCache=new Map();
  function questionKeys(d,n,row){
    if(!keyCache.has(d.id))keyCache.set(d.id,new Map());
    const cached=keyCache.get(d.id);
    if(cached.has(n))return cached.get(n);
    const keys=[(index.paperFor(d)?.id||d.officialPaperId||d.id)+'#'+n];
    // A single combined PDF can contain several independent catalog exams.
    if(d.hash&&!(knownFiles.get(d.hash)?.size>1))keys.push('pdf:'+d.hash+'#'+n);
    if(row?.group)keys.push('group:'+row.group);
    if(row?.content)keys.push('text:'+row.content);
    cached.set(n,keys);
    return keys;
  }
  const partial=new Set(),events=new Map(),wrongCounts=new Map(),practiceHistory=new Map();
  for(const e of s.events||[]){
    if(e.date&&dayNumber(e.date)>day)continue;
    if(!events.has(e.session))events.set(e.session,new Map());
    events.get(e.session).set(e.number,e);
  }

  for(const a of s.sessions||[]){
    const d=byDoc.get(a.doc);if(!d||d.subject!==source.subject)continue;
    if(dayNumber(a.solvedAt||a.grading?.updated||a.date)>day)continue;
    const complete=a.grading?a.grading.confirmed:Boolean(a.solvedAt);
    const k=sitting(d).id,marks=events.get(a.id);
    if(a.kind!=='worksheet'){
      if(complete)completed.add(k);
      else if(a.grading?.wrong?.length||Object.keys(a.grading?.details||{}).length||marks?.size)partial.add(k);
    }
    const age=day-dayNumber(a.solvedAt||a.grading?.updated||a.date);
    if(sessions.has(a.id)&&complete&&a.kind!=='worksheet'&&!d.deleted&&age>=0&&age<30&&age<(practiceHistory.get(k)?.age??Infinity)){
      const scope=dimensions(d);
      if(scope.grade==='9급'&&['국가직','지방직'].includes(scope.exam))practiceHistory.set(k,{age,exam:scope.exam});
    }
    const misses=new Set(a.grading?.wrong||marks?.keys()||[]),details=a.grading?.details||{};
    const omissions=paperOmissions(a.grading,d.count);
    const answered=complete&&a.kind!=='worksheet'?Array.from({length:d.count},(_,i)=>i+1)
      :new Set([...misses,...Object.keys(details).filter(n=>details[n]?.state==='정답').map(Number)]);
    for(const n of answered){
      const row=mapping(d).get(n),wrong=misses.has(n),keys=questionKeys(d,n,row);
      expose(keys,age===0);
      if(excludedQuestion(d,n))continue;
      if(!sessions.has(a.id)||omissions?.has(n)||!row?.concepts.length||row.unclassified||row.hold||focusKey)continue;
      // Full archives use the same dated, unresolved evidence as diagnosis.
      // Keep stem matches as a fallback for questions with no classification.
      if(plan){
        const q=plan.active.get(d.id+'#'+n);
        if(!wrong||!q||q.group.unit.theme||q.group.unit.concept)continue;
        for(const concept of new Set(row.concepts.map(comparable))){
          weak.set(concept,Math.max(weak.get(concept)||0,q.score));
          wrongCounts.set(concept,(wrongCounts.get(concept)||0)+(q.repeat?2:1));
        }
        continue;
      }
      if(!wrong&&(details[n]?.uncertain||evidenceSample(a.grading,n)?.assisted))continue;
      const missTime=marks?.get(n)?.date,observedAge=wrong&&missTime?day-dayNumber(missTime):age;
      if(!(observedAge>=0&&observedAge<90))continue;
      for(const concept of new Set(row.concepts.map(comparable))){
        if(wrong)wrongCounts.set(concept,(wrongCounts.get(concept)||0)+1);
        weak.set(concept,(weak.get(concept)||0)+(wrong?gradeWeight(d,index.paperFor(d))*(observedAge<30?1:.35)*(d.id===source.id?1.25:1):observedAge<30?-.6:0));
      }
    }
  }
  for(const sheet of s.worksheets||[]){
    const grades=sheet.attempts?.filter(a=>a.confirmed&&!(dayNumber(a.confirmedAt||a.updated)>day));
    if(!grades?.length)continue;
    for(const [i,r] of sheet.refs.entries()){
      const d=byDoc.get(r.doc);
      if(d?.subject!==source.subject||!grades.some(a=>covers(sheet,a,i+1)))continue;
      const today=grades.some(a=>covers(sheet,a,i+1)&&dayNumber(a.confirmedAt||a.updated)===day);
      expose(questionKeys(d,r.number,mapping(d).get(r.number)),today);
    }
  }
  for(const d of originals){
    if(['풀이 완료','복습 필요','복습 완료'].includes(d.studyState)){
      completed.add(sitting(d).id);
      for(const [n,row] of mapping(d))for(const id of questionKeys(d,n,row))seen.add(id);
    }
  }
  // An output record only indicates possible exposure. Do not count it as
  // a solved question, and do not consider an answer sheet a question paper.
  const exported=new Set();
  for(const entry of s.outputLog||[]){
    const age=day-dayNumber(entry.at);
    if(entry.type!=='문제지'||!(age>=0&&age<30))continue;
    for(const id of entry.questions||[]){
      const m=/^(.+)(?:#|-Q)(\d+)$/.exec(id);
      if(!m)continue;
      const d=byDoc.get(m[1]),n=Number(m[2]);
      if(d?.subject===source.subject)for(const k of questionKeys(d,n,mapping(d).get(n)))exported.add(k);
      else exported.add(m[1]+'#'+n);
    }
  }
  const blockedEditions=new Set();
  for(const [id,editions] of booklets){
    const d=byDoc.get(id);if(!d||d.subject!==source.subject)continue;
    const entry=sitting(d);
    if(entry.id===scopeKey||completed.has(entry.id)||entry.keys.some(key=>excluded.has(key)))blockedEditions.add(editions.id);
  }
  const asOf=studyDay(now),studyYear=Number(asOf.slice(0,4));
  const identityOf=d=>booklets.get(d.id)?.id||sitting(d).id;
  const similarity=themeSimilarity(originals,mapping,identityOf,years,
    d=>priorityFor(d,index.paperFor(d),dimensions(d),true)?.target);
  const recent=[...practiceHistory.values()].sort((a,b)=>a.age-b.age).slice(0,3);
  const concentrated=recent.length>=2&&recent.every(r=>r.exam===recent[0].exam)?recent[0].exam:'';
  const coachPapers=new Map();
  for(const n of dueCoachTasks(s,studyDay(now))){
    if(n.coach.type==='paper'&&!coachPapers.has(n.coach.paperRef))coachPapers.set(n.coach.paperRef,n);
  }
  const reference=[];
  for(const d of originals){
    if(!years.has(d.id)||d.deleted||d.libraryHidden||!files.has(d.hash))continue;
    const p=priorityFor(d,index.paperFor(d),dimensions(d),false);
    if(p?.basic&&['국가직','지방직'].includes(p.category))reference.push({d,year:years.get(d.id),rows:mapping(d)});
  }
  const profile=practiceProfile({plan,subject:source.subject,now,records,byDoc,mapping,questionKeys,
    reference,identify:identityOf,sessions:filtered.sessions});
  onFeedback?.(profile.feedback);
  const best=new Map(),compare=(a,b)=>compareRecommendations(a,b,mode==='challenge',focusKey);
  const downloaded=new Set(records.filter(r=>r.action==='save'&&+now>=r.at&&+now-r.at<30*86400000).map(r=>JSON.stringify([r.hash,r.source])));
  for(const d of originals){
    const editions=booklets.get(d.id);
    if(!years.has(d.id)||d.deleted||d.libraryHidden||!files.has(d.hash)||d.hash===source.hash&&!(knownFiles.get(d.hash)?.size>1))continue;
    if(editions&&(blockedEditions.has(editions.id)||editions.options.find(o=>{
      const copy=byDoc.get(o.id);
      return copy&&!copy.deleted&&!copy.libraryHidden&&years.has(o.id)&&files.has(copy.hash);
    })?.id!==d.id))continue;
    const {id:k,keys}=sitting(d),scope=dimensions(d);
    if(k===scopeKey||completed.has(k)||keys.some(key=>excluded.has(key)))continue;
    const priority=candidate(d,scope,expanded);
    if(!priority)continue;
    let matches=0,strength=0,supplement=0,repeated=0,previouslySeen=0,printed=0,held=0,overlapToday=false;
    const opportunities=[],policy=policySubject(d.subject);
    let outside=0;
    const saved=downloaded.has(JSON.stringify([d.hash,recommendationSource(d)]));
    const labels=new Set(),candidateKeys=new Set(),links=[],challenges=[],direct=new Set();
    for(let n=1;n<=d.count;n++){
      const row=mapping(d).get(n),keys=questionKeys(d,n,row);
      if(excludedQuestion(d,n)){outside++;continue}
      if(keys.some(id=>seen.has(id)||candidateKeys.has(id))){
        if(!overlapToday&&keys.some(id=>seenToday.has(id)))overlapToday=true;
        previouslySeen++;continue;
      }
      for(const id of keys)candidateKeys.add(id);
      if(saved||keys.some(id=>exported.has(id)))printed++;
      if(policy&&reviewInfo(row,d).blocked){held++;continue}
      if(!row||row.unclassified){
        opportunities.push({number:n,signal:'ordinary'});
        continue;
      }
      const linked=match(row);
      const relevant=linked?[]:row.concepts.filter(label=>(weak.get(comparable(label))||0)>0);
      let hit;
      if(linked||relevant.length){
        hit=linked||{kind:'발문 단서',label:relevant[0],strength:.5*Math.min(2,Math.max(...relevant.map(t=>weak.get(comparable(t))))),
          repeated:relevant.some(t=>(wrongCounts.get(comparable(t))||0)>1)};
        // A second question on the same theme adds practice but no new coverage.
        matches++;
        // Several incidental mentions are still just supporting material.
        // Keep them available to solve, without adding a full vote each.
        if(hit.kind==='보조 테마')supplement=Math.max(supplement,Math.min(.12,hit.strength));
        else strength+=hit.strength*(hit.direct&&direct.has(hit.key) ? .32 : 1);
        if(hit.direct)direct.add(hit.key);
        if(hit.repeated)repeated++;
        labels.add(hit.label);
        links.push({number:n,...hit});
      }
      const signal=challengeSignal(row,linked,n);
      if(signal)challenges.push(signal);
      const opportunity=profile.opportunity(d,n,row,hit,signal);
      if(focusKey&&!hit)opportunity.signal='ordinary';
      if(mode==='challenge')opportunity.signal=signal?'challenge':'ordinary';
      opportunities.push(opportunity);
    }
    const challengeCount=challenges.length;
    if(!opportunities.length||mode==='challenge'&&!challengeCount)continue;
    if(mode!=='challenge'&&!matches&&(focusKey||priority.needsTopic))continue;
    const targetMatch=Boolean(priority.goal),challenge=mode==='challenge';
    const fit=similarity(d);
    const strongest=challenges.reduce((a,b)=>!a||a.tier<b.tier?b:a,null);
    const challengeTier=strongest?.tier||0,challengeReason=strongest?.reason||'';
    const supportOnly=!challenge&&!focusKey&&links.length&&links.every(t=>t.kind==='보조 테마'||t.core===false);
    const evidence=challenge?challenges.reduce((n,q)=>n+[0,.45,1,1.6][q.tier],0):
      supportOnly?Math.min(.12,strength+supplement):strength+supplement;
    const balance=Boolean(concentrated&&scope.exam!==concentrated&&priority.basic&&['국가직','지방직'].includes(scope.exam));
    const task=coachPapers.get(coachPaperRef(d,index.paperFor(d)));
    const priorityHits=urgent.filter(t=>direct.has(t.key));
    const age=Math.max(0,studyYear-years.get(d.id));
    const recentBonus=Math.max(0,6-.6*age);
    const reviewBonus=challenge?0:Math.min(8,direct.size)+
      priorityHits.reduce((sum,t)=>sum+Math.min(6,t.score*2),0);
    const score=recentBonus+reviewBonus+(evidence&&!supportOnly?100:0)+60*evidence/(evidence+Math.max(1,d.count*.2))+
      (partial.has(k)?0:6)+priority.bonus+(challenge?0:Math.min(6,2*repeated))-10*previouslySeen/d.count+
      (balance?2:0)+(task?5:0)+(fit?fit.percent*.04:0);
    const status=partial.has(k)?'부분 풀이':'완료 기록 없음';
    const item=enrichPaper({d,heldYear:years.get(d.id),id:k,keys,status,matches,repeated,concepts:[...labels].sort(),challengeCount,challengeReason,
      directCount:direct.size,priorityHits,priorityTotal:urgent.length,checkLaw:source.subject==='행정법'&&age>=5,
      fit,challengeTier,challenges,targetMatch,goal:priority.goal,balance,coachTitle:task?.title||'',score,links,previouslySeen,overlapToday,notes:index.notesFor(d).size},
      profile,{opportunities,printed,held,priority,challenge,focusKey});
    if(outside){
      if(mode==='exam')continue;
      item.outside=outside;
      item.selective=true;
      if(!item.quick.length)item.quick=opportunities.map(q=>q.number);
    }
    const old=best.get(k);if(!old||compare(item,old)<0)best.set(k,item);
  }
  const filesShown=new Set();
  const rows=[...best.values()].sort(compare).filter(item=>{
    const hash=item.d.hash;
    if(knownFiles.get(hash)?.size>1)return true;
    if(filesShown.has(hash))return false;
    filesShown.add(hash);return true;
  });
  const rated=goalRanking(rows,mode,now);
  const pace=plan?.pace?.base.get(source.subject);
  for(const r of rated){
    if(!pace)continue;
    r.estimate={minutes:Math.max(1,Math.round(r.d.count*pace.seconds/60)),
      quick:r.quick.length?Math.max(1,Math.ceil(r.quick.length*pace.seconds/60)):0,
      basedOn:pace.measured?'내 풀이 기준':pace.goal?'목표 기준':'기본 기준'};
  }
  return rated;
}
