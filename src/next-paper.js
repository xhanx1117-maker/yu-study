import {challengeSignal,structuralChallenge,themeSimilarity} from './challenge.js';
import {isPsatVerbal} from './psat-scope.js';
import {identity,gradeOf} from './exam-identity.js';
import {materialKind} from './materials.js';
import {recommendationYears} from './recommendation-years.js';
import {studyDay} from './study-events.js';
import {coachPaperRef,dueCoachTasks} from './study-coach.js';
import {comparable,matchTopics,recommendationData,examPriority,reviewTargets} from './recommendation-focus.js';

function dimensions(d){
  const {forms,...scope}=identity(d);
  scope.grade||=gradeOf(d.title);
  return scope;
}
function key(d){
  const scope=dimensions(d);
  return scope.year&&scope.exam&&scope.grade?JSON.stringify(scope):d.hash||d.id;
}
const dayNumber=time=>Date.parse(studyDay(time)+'T00:00:00Z')/86400000;
const issueTerms={
  행정법:['하자의 승계','하자의 치유','사정판결','제소기간','원고적격','협의의 소의 이익','기속력','기판력','공정력','불가쟁력','불가변력','부당결부금지','신뢰보호','처분성','처분사유의 추가','처분사유의 변경','행정대집행','이행강제금','즉시강제','결과제거청구권','공법상 당사자소송','부작위위법확인소송'],
  행정학:['엽관주의','실적주의','대표관료제','무의사결정','주인－대리인','역선택','도덕적 해이','점증주의','총체주의','정책의 창','쓰레기통 모형','단절균형','경로의존','거래비용','기술의 표준화','예비타당성조사','실시간 예산','영기준예산','총액배분','소방안전교부세','특별교부세','지방교부세','배분적 효율성','파킨슨','피터의 법칙']
};
const vocabulary=new Map(Object.entries(issueTerms).map(([subject,terms])=>[subject,terms.map(term=>[term,comparable(term)])]));
const broadTopics=new Set('행정법 행정학 행정법총론 정책학 조직론 정책론 인사행정 재무행정 지방행정 예산 정책 행정 행정행위 행정소송 정책과정 행정조직 행정입법 행정계획 행정절차 행정법의일반원칙 행정의실효성확보수단 행정이론 조직이론 예산제도'.split(' '));

export function recommendationQuestion(subject,q){
  const parts=q.parts||[],stem=comparable(parts[1]);
  const readable=stem&&!q.visual&&!q.warnings?.length;
  const terms=vocabulary.get(subject)||[],concepts=readable?terms.filter(([,term])=>stem.includes(term)).map(([label])=>label):[];
  const statements=[parts[0],parts[2]].filter(Boolean).join('\n');
  const combination=readable&&/것만을?(?:모두)?고르|것만(?:을)?모두|바르게연결/u.test(stem)
    &&new Set(statements.match(/[ㄱㄴㄷㄹㅁ](?=\s*[.．)])/gu)).size>=3;
  const namedStatements=combination?terms.filter(([,term])=>comparable(statements).includes(term)).map(([label])=>label):[];
  if(readable&&terms.length){
    // A short topic explicitly named by the stem also works for issues outside the vocabulary.
    const label=parts[1].trim().match(/^([가-힣A-Za-z·ㆍ\s]{3,34}?)에\s*(?:대한|관한)\s*설명/u)?.[1]?.trim();
    if(label&&/(?:과|와|및)\s|\s(?:상대방|한계|요건|효력|재원|제한|귀속|주체|기준|예외|구별|경계|기간|전환|분류|보호)/u.test(label)
      &&!broadTopics.has(comparable(label))&&!/다음|아래|위의|보기|사례|경우|사안|설명|내용|제시문|각각|해당/u.test(label)
      &&!concepts.some(t=>comparable(t)===comparable(label)))concepts.push(label);
    for(const label of namedStatements)if(!concepts.includes(label))concepts.push(label);
  }
  // Distractors alone do not establish a question's main concept. Preserve the complete
  // passage and choices in the identity so a different scenario with the same stem is eligible.
  const choices=parts.slice(3).map(v=>v.normalize('NFKC').replace(/\s+/gu,' ').trim()).filter(Boolean);
  const content=readable&&choices.length>=2?JSON.stringify([
    ...parts.slice(0,3).map(v=>v.normalize('NFKC').replace(/\s+/gu,' ').trim()),choices.sort()
  ]):'';
  let challenge='';
  if(combination&&namedStatements.length>=2)challenge='서로 다른 개념의 진술을 각각 판정하는 조합형';
  if(readable&&terms.filter(([,term])=>stem.includes(term)).length>=2&&/비교|구별|차이|공통점|대조/u.test(stem))challenge='서로 다른 개념의 비교';
  const scenario=readable&&/사례|사안/u.test(stem)&&statements.length>=80;
  if(scenario&&new Set(statements.match(/[甲乙丙丁]/gu)).size>=2)challenge='사례 속 여러 당사자의 관계에 개념 적용';
  if(readable&&/사례|사안/u.test(stem)&&/예외|단서/u.test(stem)
    &&String(parts[0]||parts[2]||'').trim().length>=40)challenge='사례에서 원칙과 예외 구별';
  if(!challenge&&readable)challenge=structuralChallenge(subject,parts[1],statements);
  return {number:q.number,group:q.group||'',content,concepts,challenge};
}

export function nextPapers(s,source,papers,files,index,{expanded=false,now=new Date(),profiles=new Map(),mode='weak',booklets=new Map(),focusKey='',
  plan=s.documents&&s.books?recommendationData(s,index)(source.subject,now):null}={}){
  const targets=reviewTargets(plan,source.subject,focusKey);
  const urgent=[...targets.values()].filter(t=>t.urgent).sort((a,b)=>b.score-a.score);
  const match=matchTopics(plan,source.subject,focusKey,targets),priorityFor=examPriority(s.targetExam,now);
  const day=dayNumber(now),byDoc=new Map(papers.filter(d=>!isPsatVerbal(d)&&!isPsatVerbal(index.paperFor(d))).map(d=>[d.id,d]));
  const knownSittings=new Map(),knownFiles=new Map(),fileScope=new Map();
  function remember(map,key,exam){
    if(!map.has(key))map.set(key,new Set());
    map.get(key).add(exam);
  }
  const originals=[...byDoc.values()].filter(d=>d.subject===source.subject&&materialKind(d)==='문제지');
  // Some catalogs reuse an exam ID for a regular sitting and a later recruitment.
  // Preserve previous preference keys for unambiguous sittings. In a collision,
  // distinguish the published final-key editions before applying a completion or skip.
  const finalEditions=new Map();
  for(const paper of [...(s.officialPapers||[]).filter(p=>p.subject===source.subject),...originals.map(d=>index.paperFor(d))]){
    if(paper?.examId&&paper.answerHash)remember(finalEditions,paper.examId,paper.answerHash);
  }
  function officialSitting(d){
    const p=index.paperFor(d);
    if(!p?.examId)return null;
    return finalEditions.get(p.examId)?.size>1?
      JSON.stringify([p.examId,p.answerHash||p.id||d.hash||d.id]):p.examId;
  }
  for(const d of originals){
    const exam=officialSitting(d);
    if(exam){remember(knownSittings,key(d),exam);if(d.hash)remember(knownFiles,d.hash,exam)}
    if(!d.hash)continue;
    const candidate=key(d),previous=fileScope.get(d.hash);
    // A fully classified copy supplies the sitting for another copy with missing metadata.
    if(previous===undefined||previous===d.hash||candidate!==d.hash&&candidate<previous)fileScope.set(d.hash,candidate);
  }
  const identities=new Map();
  function sitting(d){
    if(identities.has(d.id))return identities.get(d.id);
    const hashIds=knownFiles.get(d.hash);
    const scope=hashIds?.size>1?key(d):fileScope.get(d.hash)||key(d),known=knownSittings.get(scope);
    const exam=officialSitting(d)||(hashIds?.size===1?[...hashIds][0]:null)||(known?.size===1?[...known][0]:null);
    const id=exam?JSON.stringify(['시험',d.subject,exam]):JSON.stringify(['분류',d.subject,scope,known?.size>1?d.hash||d.id:'']);
    const keys=[id];
    if((!known||known.size<=1)&&!(finalEditions.get(index.paperFor(d)?.examId)?.size>1))keys.push(JSON.stringify(['분류',d.subject,scope,'']));
    if(d.hash&&(!hashIds||hashIds.size===1))keys.push(JSON.stringify(['파일',d.subject,d.hash]));
    const item={id,keys:[...new Set(keys)]};
    identities.set(d.id,item);return item;
  }
  const scopeKey=source.id?sitting(source).id:null;
  const sourceGrade=dimensions(source).grade||'9급';
  const excluded=new Set((s.nextPaperPreferences||[]).filter(r=>r.subject===source.subject&&r.mode!=='available').flatMap(r=>r.keys));
  const classified=new Map(),weak=new Map(),seen=new Set(),completed=new Set();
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
    const concept=!row.classificationNeedsReview&&row.concept?.trim();
    if(concept&&concept!==row.theme&&concept!==source.subject&&concept!=='미분류'&&!broadTopics.has(comparable(concept))){
      fields.concepts=[concept];fields.tagConcept=concept;
    }
    if(row.theme||row.secondary?.length||row.editVersions?.theme||row.editVersions?.secondary||row.classificationNeedsReview){
      fields.theme=row.classificationNeedsReview?'':row.theme||'';
      fields.secondary=row.classificationNeedsReview?[]:row.secondary||[];
    }
    if(row.group)fields.group=row.group;
    if(row.difficulty&&!row.classificationNeedsReview)fields.difficulty=row.difficulty;
    if(row.text&&!row.visual&&!row.warnings?.length&&row.reviewed){
      const clue=structuralChallenge(source.subject,row.text.split(/[①②③④⑤]/u,1)[0]);
      if(clue)fields.challenge=clue;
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
    mapped.set(d.id,rows);return rows;
  }
  function questionKeys(d,n,row){
    const keys=[(index.paperFor(d)?.id||d.officialPaperId||d.id)+'#'+n];
    if(row?.group)keys.push('group:'+row.group);
    if(row?.content)keys.push('text:'+row.content);
    return keys;
  }
  const partial=new Set(),events=new Map(),wrongCounts=new Map(),practiceHistory=new Map();
  for(const e of s.events||[]){
    if(!events.has(e.session))events.set(e.session,new Map());
    events.get(e.session).set(e.number,e);
  }

  for(const a of s.sessions||[]){
    const d=byDoc.get(a.doc);if(!d||d.subject!==source.subject)continue;
    const complete=a.grading?a.grading.confirmed:Boolean(a.solvedAt);
    const k=sitting(d).id,marks=events.get(a.id);
    if(a.kind!=='worksheet'){
      if(complete)completed.add(k);
      else if(a.grading?.wrong?.length||Object.keys(a.grading?.details||{}).length||marks?.size)partial.add(k);
    }
    const age=day-dayNumber(a.solvedAt||a.grading?.updated||a.date);
    if(complete&&a.kind!=='worksheet'&&!d.deleted&&age>=0&&age<30&&age<(practiceHistory.get(k)?.age??Infinity)){
      const scope=dimensions(d);
      if(scope.grade==='9급'&&['국가직','지방직'].includes(scope.exam))practiceHistory.set(k,{age,exam:scope.exam});
    }
    const misses=new Set(a.grading?.wrong||marks?.keys()||[]),details=a.grading?.details||{};
    const answered=complete&&a.kind!=='worksheet'?Array.from({length:d.count},(_,i)=>i+1)
      :new Set([...misses,...Object.keys(details).filter(n=>details[n]?.state==='정답').map(Number)]);
    for(const n of answered){
      const row=mapping(d).get(n),wrong=misses.has(n),keys=questionKeys(d,n,row);
      for(const id of keys)seen.add(id);
      if(!row?.concepts.length||focusKey)continue;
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
      const missTime=marks?.get(n)?.date,observedAge=wrong&&missTime?day-dayNumber(missTime):age;
      if(!(observedAge>=0&&observedAge<90))continue;
      for(const concept of new Set(row.concepts.map(comparable))){
        if(wrong)wrongCounts.set(concept,(wrongCounts.get(concept)||0)+1);
        weak.set(concept,(weak.get(concept)||0)+(wrong?(observedAge<30?1:.35)*(d.id===source.id?1.25:1):observedAge<30?-.6:0));
      }
    }
  }
  for(const sheet of s.worksheets||[]){
    if(!sheet.attempts?.some(a=>a.confirmed))continue;
    for(const r of sheet.refs){
      const d=byDoc.get(r.doc);
      if(d?.subject===source.subject)for(const id of questionKeys(d,r.number,mapping(d).get(r.number)))seen.add(id);
    }
  }
  for(const d of originals){
    if(['풀이 완료','복습 필요','복습 완료'].includes(d.studyState)){
      completed.add(sitting(d).id);
      for(const [n,row] of mapping(d))for(const id of questionKeys(d,n,row))seen.add(id);
    }
  }
  const blockedEditions=new Set();
  for(const [id,editions] of booklets){
    const d=byDoc.get(id);if(!d||d.subject!==source.subject)continue;
    const entry=sitting(d);
    if(entry.id===scopeKey||completed.has(entry.id)||entry.keys.some(key=>excluded.has(key)))blockedEditions.add(editions.id);
  }
  const years=recommendationYears(originals,d=>index.paperFor(d));
  const studyYear=Number(studyDay(now).slice(0,4));
  const identityOf=d=>booklets.get(d.id)?.id||sitting(d).id;
  const similarity=themeSimilarity(originals,mapping,identityOf,years,
    d=>priorityFor(d,index.paperFor(d),dimensions(d),true)?.target);
  const recent=[...practiceHistory.values()].sort((a,b)=>a.age-b.age).slice(0,3);
  const concentrated=recent.length>=2&&recent.every(r=>r.exam===recent[0].exam)?recent[0].exam:'';
  const coachPapers=new Map();
  for(const n of dueCoachTasks(s,studyDay(now))){
    if(n.coach.type==='paper'&&!coachPapers.has(n.coach.paperRef))coachPapers.set(n.coach.paperRef,n);
  }
  const best=new Map();
  for(const d of originals){
    const editions=booklets.get(d.id);
    if(!years.has(d.id)||d.deleted||d.libraryHidden||!files.has(d.hash)||d.hash===source.hash)continue;
    if(editions&&(blockedEditions.has(editions.id)||editions.options.find(o=>{
      const copy=byDoc.get(o.id);
      return copy&&!copy.deleted&&!copy.libraryHidden&&years.has(o.id)&&files.has(copy.hash);
    })?.id!==d.id))continue;
    const {id:k,keys}=sitting(d),scope=dimensions(d);
    if(k===scopeKey||completed.has(k)||keys.some(key=>excluded.has(key)))continue;
    const priority=priorityFor(d,index.paperFor(d),scope,expanded);
    if(!priority)continue;
    let matches=0,strength=0,repeated=0,previouslySeen=0;
    const labels=new Set(),candidateKeys=new Set(),links=[],challenges=[],direct=new Set();
    for(let n=1;n<=d.count;n++){
      const row=mapping(d).get(n),keys=questionKeys(d,n,row);
      if(keys.some(id=>seen.has(id)||candidateKeys.has(id))){previouslySeen++;continue}
      for(const id of keys)candidateKeys.add(id);
      if(!row)continue;
      const linked=match(row);
      const relevant=linked?[]:row.concepts.filter(label=>(weak.get(comparable(label))||0)>0);
      if(linked||relevant.length){
        const hit=linked||{kind:'발문 단서',label:relevant[0],strength:.5*Math.min(2,Math.max(...relevant.map(t=>weak.get(comparable(t))))),
          repeated:relevant.some(t=>(wrongCounts.get(comparable(t))||0)>1)};
        // A second question on the same theme adds practice but no new coverage.
        matches++;strength+=hit.strength*(hit.direct&&direct.has(hit.key) ? .32 : 1);
        if(hit.direct)direct.add(hit.key);
        if(hit.repeated)repeated++;
        labels.add(hit.label);
        links.push({number:n,...hit});
      }
      const signal=challengeSignal(row,linked,n);
      if(signal)challenges.push(signal);
    }
    const challengeCount=challenges.length;
    if(previouslySeen===d.count||mode==='challenge'&&!challengeCount)continue;
    if(mode!=='challenge'&&!matches&&(focusKey||!priority.basic&&scope.grade!==sourceGrade))continue;
    const targetMatch=Boolean(priority.goal),challenge=mode==='challenge';
    const fit=similarity(d);
    const strongest=challenges.reduce((a,b)=>!a||a.tier<b.tier?b:a,null);
    const challengeTier=strongest?.tier||0,challengeReason=strongest?.reason||'';
    const evidence=challenge?challenges.reduce((n,q)=>n+[0,.45,1,1.6][q.tier],0):strength;
    const balance=Boolean(concentrated&&scope.exam!==concentrated&&priority.basic&&['국가직','지방직'].includes(scope.exam));
    const task=coachPapers.get(coachPaperRef(d,index.paperFor(d)));
    const priorityHits=urgent.filter(t=>direct.has(t.key));
    const age=Math.max(0,studyYear-years.get(d.id));
    const recentBonus=Math.max(0,6-.6*age);
    const reviewBonus=challenge?0:Math.min(8,direct.size)+
      priorityHits.reduce((sum,t)=>sum+Math.min(6,t.score*2),0);
    const score=recentBonus+reviewBonus+(evidence?100:0)+60*evidence/(evidence+Math.max(1,d.count*.2))+
      (partial.has(k)?0:6)+priority.bonus+(challenge?0:Math.min(6,2*repeated))-10*previouslySeen/d.count+
      (balance?2:0)+(task?5:0)+(fit?fit.percent*.04:0);
    const status=partial.has(k)?'부분 풀이':'완료 기록 없음';
    const item={d,heldYear:years.get(d.id),id:k,keys,status,matches,repeated,concepts:[...labels].sort(),challengeCount,challengeReason,
      directCount:direct.size,priorityHits,priorityTotal:urgent.length,checkLaw:source.subject==='행정법'&&age>=5,
      fit,challengeTier,challenges,targetMatch,goal:priority.goal,balance,coachTitle:task?.title||'',score,links,previouslySeen,notes:index.notesFor(d).size};
    const old=best.get(k);if(!old||compare(item,old)<0)best.set(k,item);
  }
  function compare(a,b){
    const priority=mode==='challenge'?b.challengeTier-a.challengeTier:
      b.priorityHits.length-a.priorityHits.length||Number(b.directCount>0)-Number(a.directCount>0);
    return priority||b.score-a.score||b.notes-a.notes||b.heldYear-a.heldYear||a.d.id.localeCompare(b.d.id);
  }
  const filesShown=new Set();
  return [...best.values()].sort(compare).filter(item=>{
    const hash=item.d.hash;
    if(filesShown.has(hash))return false;
    filesShown.add(hash);return true;
  });
}
