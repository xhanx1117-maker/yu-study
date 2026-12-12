import {notebookIndex} from './notebook-model.js';
import {diagnosisIndex,rangeFor} from './diagnosis-model.js';
import {studyDay} from './study-events.js';
import {cleanupCategory,libraryExamCategory,libraryPsatLabel} from './library-labels.js';
import {compact,gradeOf} from './exam-identity.js';

// Share a read-only analysis only during one visit to the recommendations page.
export function recommendationData(s,index){
  const data=diagnosisIndex(s,notebookIndex(s),index);
  return (subject,now,range)=>{
    if(range)return data.select(subject,...range).plan;
    const day=studyDay(now);
    return data.select(subject,...rangeFor('90일',day),rangeFor('30일',day)[0]).plan;
  };
}

export const comparable=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/[\s‐‑–—―－-]+/gu,'');

// Arrange evidence by the actual catalog ID. A number such as "43" or a
// display title alone is never enough to transfer a tag across textbooks.
export function matchTopics(plan,subject,focusKey){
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
      const strength=weight*(1+Math.min(2,t.score));
      if(!best||best.strength<strength)best={label:kind==='세부 개념'||kind==='발문 단서'?t.label:t.group.unit.themeTitle,
        kind,strength,repeated:Boolean(t.repeated),pending:t.items.length};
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
  const goals=[target,target?.secondary].filter(g=>g?.name&&(!g.day||g.day>=today))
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
    return {basic,goal:goals[i]?.name||'',target:ordered[i],bonus:(basic&&preferred?4:0)+(i===0?6:i>0?3:0)};
  };
}
