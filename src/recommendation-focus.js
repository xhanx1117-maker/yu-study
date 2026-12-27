export {withDecisionEvidence} from './recommendation-evidence.js';
import {examList} from './exam-list.js';
import {passageBlocks} from './session-passages.js';
import {regionRecord} from './region-records.js';
import {analysisArchive} from './analysis-policy.js';
import {performanceIndex} from './performance.js';
import {trainingSignals} from './training-signal.js';
import {notebookIndex} from './notebook-model.js';
import {diagnosisIndex,rangeFor} from './diagnosis-model.js';
import {studyDay} from './study-events.js';
import {cleanupCategory,libraryExamCategory,libraryPsatLabel} from './library-labels.js';
import {compact,gradeOf} from './exam-identity.js';

// A passage links exposure, not answer identities. Reuse the print rules
// for explicit number ranges and shared crops, once per requested original.
function passageIndex(s,docs){
  let questions;
  const cache=new Map();
  return (id,n)=>{
    const doc=docs.get(id);
    if(!doc||!['영어','국어'].includes(doc.subject))return;
    if(!cache.has(id)){
      questions??=new Map(s.questions.map(q=>[q.id,q]));
      const rows=Array.from({length:doc.count},(_,i)=>{
        const number=i+1,q=questions.get(id+'#'+number)||{number};
        const record=regionRecord(doc,q);
        return {doc,number,text:record.text||q.text,examRegions:record.regions};
      });
      const shared=new Map();
      for(const {rows:block} of passageBlocks(rows))if(block.length>1){
        const key=id+'#'+block[0].number;
        for(const r of block)shared.set(r.number,key);
      }
      cache.set(id,shared);
    }
    return cache.get(id).get(n);
  };
}

// Share a read-only analysis only during one visit to the recommendations page.
export function recommendationData(s,index){
  s=analysisArchive(s);
  const notebook=notebookIndex(s,{resources:index}),data=diagnosisIndex(s,notebook,index);
  const passage=passageIndex(s,notebook.docs);
  let history;
  return (subject,now,range)=>{
    const day=studyDay(now);
    const result=range?data.select(subject,...range):
      data.select(subject,...rangeFor('90일',day),rangeFor('30일',day)[0]);
    const themes=[...new Set(result.plan.ranked.map(t=>t.theme).filter(Boolean))];
    // Restrict trends to active topics. A mastery mark or completed review
    // still closes a question, even with several historical wrong answers.
    const trends=new Map();
    if(themes.length){
      history??=performanceIndex(s,index);
      const concepts=new Map();
      for(const t of result.plan.ranked)if(t.theme){
        if(!concepts.has(t.theme))concepts.set(t.theme,new Set());
        concepts.get(t.theme).add(t.concept);
      }
      // A single explicit concept needs matching practice. A chapter
      // spanning several concepts still has its own broader trend.
      const targets=themes.map(theme=>({theme,concept:concepts.get(theme).size===1?
        concepts.get(theme).values().next().value:''}));
      const rows=trainingSignals(history,targets,{subject,from:result.from,to:result.to});
      for(const row of rows)if(row.status)trends.set(row.theme,row);
    }
    let records;
    return {...result.plan,trends,passage,themeMap:notebook.themeMap,observations:()=>records??=data.observations(subject,result.to)};
  };
}

export const comparable=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/[\s‐‑–—―－-]+/gu,'');

// Keep the identity used for a fresh-paper check and a mixed review identical.
export function skillKey(theme,concept){
  const name=comparable(concept);
  return theme?JSON.stringify(['theme:'+theme,name]):'name:'+name;
}

// Arrange evidence by the actual catalog ID. A number such as "43" or a
// display title alone is never enough to transfer a tag across textbooks.
export function reviewTargets(plan,subject,focusKey){
  const groups=new Map();
  for(const topic of plan?.ranked||[]){
    if(topic.subject!==subject||focusKey&&topic.key!==focusKey||!topic.theme&&!topic.concept)continue;
    const key=topic.theme||topic.key;
    const target=groups.get(key)||{key,label:topic.theme?topic.group.unit.themeTitle:topic.label,count:0,repeat:0,score:0};
    target.core=target.core||topic.core!==false;
    target.evidence=(target.evidence||0)+(topic.evidence??topic.items.length);
    target.count+=topic.items.length;
    target.repeat+=topic.repeated;
    target.score+=topic.score;
    if(!target.last||topic.last>target.last)target.last=topic.last;
    if(topic.items.some(q=>q.retryMiss))target.retryMiss=true;
    groups.set(key,target);
  }
  for(const target of groups.values()){
    const row=plan?.trends?.get(target.key);
    const valid=row&&row.signalDay>=target.last&&!(target.retryMiss&&row.improved);
    target.urgent=target.core&&Boolean(target.repeat||target.evidence>=1.5);
    if(!valid)continue;
    target.status=row.status;target.reason=row.label;
    if(focusKey)continue;
    target.recovering=row.improved;
    target.urgent=target.core&&!row.improved;
    target.weight=row.improved ? .24 : row.repeat?1.35:1.2;
    target.score*=target.weight;
  }
  return groups;
}

export function matchTopics(plan,subject,focusKey,targets=reviewTargets(plan,subject,focusKey)){
  const themes=new Map(),concepts=new Map();
  for(const t of plan?.ranked||[]){
    if(t.subject!==subject||focusKey&&t.key!==focusKey)continue;
    if(t.theme&&!themes.has(t.theme))themes.set(t.theme,t);
    const name=comparable(t.concept);
    if(name){
      if(!concepts.has(name))concepts.set(name,new Map());
      const byTheme=concepts.get(name);
      if(!byTheme.has(t.theme))byTheme.set(t.theme,t);
    }
  }
  return row=>{
    let best;
    function consider(t,kind,weight){
      if(!t)return;
      const target=targets.get(t.theme||t.key),primary=kind==='주 테마';
      const direct=primary||kind==='세부 개념';
      const decision=direct&&!focusKey&&comparable(row.tagConcept)===comparable(t.concept)?
        plan?.decisions?.get(t.key)||0:0;
      const strength=weight*(1+Math.min(2,primary?target.score:t.score))*(target.weight||1)*(target.core?1:.56)*(1+decision);
      if(!best||Number(direct)>Number(best.direct)||direct===best.direct&&best.strength<strength)
        best={label:primary||kind==='보조 테마'?t.group.unit.themeTitle:t.label,
          key:target.key,core:target.core,urgent:direct&&target.urgent,direct,kind,strength,
          repeated:direct&&!target.recovering&&Boolean(primary?target.repeat:t.repeated),pending:primary?target.count:t.items.length,
          trend:direct&&target.reason||''};
    }
    for(const label of row.concepts){
      const name=comparable(label),byTheme=concepts.get(name);
      if(!byTheme)continue;
      const t=byTheme.get(row.theme)||byTheme.get('')||(!row.theme&&byTheme.size===1&&byTheme.values().next().value);
      if(comparable(row.tagConcept)===name)consider(t,'세부 개념',1.25);
      else consider(t,'발문 단서',.35);
    }
    consider(themes.get(row.theme),'주 테마',1);
    for(const id of row.secondary||[])consider(themes.get(id),'보조 테마',.4);
    return best;
  };
}

export function examPriority(target,now){
  const today=studyDay(now);
  const goals=examList(target).filter(g=>g?.name&&(!g.day||g.day>=today))
    .sort((a,b)=>(a.day||'9999').localeCompare(b.day||'9999'));
  const ordered=goals.map((g,rank)=>({name:g.name,rank}));
  return (d,paper,scope,expanded)=>{
    const category=libraryExamCategory(d,paper);
    const names=compact([d.title,d.filename,paper?.exam,paper?.sourceExam,paper?.title].join(' '));
    if(d.type==='모의고사'||libraryPsatLabel(d,paper)||cleanupCategory(compact(d.exam),names))return null;
    const preferred=category==='국가직'||category==='지방직';
    const basic=(preferred||category==='서울시')&&scope.grade==='9급';
    if(!basic&&(!expanded||!['국가직','지방직','서울시','군무원','국회','소방'].includes(category)))return null;
    const i=goals.findIndex(({name})=>compact(name).includes(category)&&(!gradeOf(name)||scope.grade===gradeOf(name)));
    return {basic,category,goal:goals[i]?.name||'',goalDay:goals[i]?.day||'',target:ordered[i],
      bonus:(basic&&preferred?4:0)+(i===0?6:i>0?3:0)};
  };
}
