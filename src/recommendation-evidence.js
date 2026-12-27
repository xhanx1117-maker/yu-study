import {analysisArchive,baseAttempt,policyKey} from './analysis-policy.js';
import {answerReview} from './answer-review.js';
import {usableTime} from './pace-model.js';

// Secondary evidence adjusts existing priorities only. Five different
// first attempts on at least two days, never five tries at one question.
const enough=g=>g.keys.size>=5&&g.days.size>=2;
function collect(groups,e){
  const u=e.groups?.at(-1);
  if(e.kind!=='grade'||!e.fresh||!(e.weight>=.75)||!u?.theme||e.sample?.assisted||!e.day||!e.key)return;
  if(!groups.has(u.key))groups.set(u.key,{keys:new Set(),days:new Set(),doubt:new Set(),slow:new Set()});
  const g=groups.get(u.key);
  if(g.keys.has(e.key))return;
  g.keys.add(e.key);g.days.add(e.day);
  return g;
}

export function supportingSignals(pace){
  const groups=new Map();
  return {
    observe(e){
      const g=collect(groups,e);
      if(!g)return;
      if(e.uncertain||e.sample?.doubt===true)g.doubt.add(e.day);
      if(e.sample?.quality==='focus'&&usableTime(e.sample)&&pace?.compare(e)?.slow)g.slow.add(e.day);
    },
    adjustment(q){
      const g=groups.get(q.group.unit.key);
      if(!g||!enough(g)||q.weight<.75||q.sample?.assisted)return 0;
      return (g.doubt.size>=2 ? .02 : 0)+(g.slow.size>=2 ? .02 : 0);
    }
  };
}

// Load only the answer page of a bounded number of confirmed rounds.
// A failed read is different from a legacy page with no recorded first pick.
async function page(attempt,hash){
  const {pencilPage}=await import('./ink-store.js');
  return pencilPage(attempt,hash,0,0);
}
export async function withDecisionEvidence(archive,plan,subject,{read=page,active=()=>true}={}){
  const start=Date.now(),limit=75;
  let timer;
  const current=()=>active()&&Date.now()-start<limit;
  try{
    const wanted=new Set(plan.ranked.filter(t=>t.subject===subject&&t.core&&t.theme).map(t=>t.key));
    if(!wanted.size||!current())return plan;
    const s=analysisArchive(archive),docs=new Map(s.documents.map(d=>[d.id,d])),rounds=new Map();
    for(const a of s.sessions){
      const doc=docs.get(a.doc);
      if(a.kind==='worksheet'||!doc?.hash||doc.deleted||doc.subject!==subject||!a.grading?.confirmed||
         !a.grading.revision||!a.grading.details)continue;
      rounds.set(policyKey(a.id),{doc,attempt:a,grade:a.grading,hash:doc.hash});
    }
    for(const sheet of s.worksheets||[])for(const a of sheet.attempts){
      if(!a.confirmed||!a.revision||!a.board||!a.boardPicks||!sheet.inkPaper?.hash||
         a.gradedSubject&&a.gradedSubject!==subject)continue;
      rounds.set(policyKey(a.id,true),{sheet,attempt:a,grade:a,hash:sheet.inkPaper.hash});
    }
    if(rounds.size<2)return plan;
    const groups=new Map(),selected=new Set(),observations=plan.observations();
    for(let i=observations.length-1;i>=0;i--){
      const e=observations[i];
      if(e.day<plan.from)break;
      if(i%256===0&&!current())return plan;
      if(e.day>plan.to||e.subject!==subject||!wanted.has(e.groups.at(-1)?.key)||!e.session||
         e.kind!=='grade'||!e.fresh||e.uncertain||e.sample?.doubt)continue;
      const id=baseAttempt(e.session),r=rounds.get(policyKey(id,id!==e.session));
      if(!r||r.doc&&r.doc.id!==e.doc||!selected.has(r)&&selected.size>=8)continue;
      if(r.doc&&r.grade.answerExposure?.[e.number])continue;
      const g=collect(groups,e);
      if(!g)continue;
      selected.add(r);
      (r.items??=new Map()).set(e.id,{e,g});
    }
    if(selected.size<2||![...groups.values()].some(enough)||!current())return plan;
    const list=[...selected];
    const records=await Promise.race([
      Promise.all(list.map(r=>read(r.attempt.id,r.hash))),
      new Promise(resolve=>{timer=setTimeout(resolve,Math.max(0,limit-(Date.now()-start)))})
    ]);
    if(!records||!current())return plan;
    for(const [i,r] of list.entries()){
      const record=records[i];
      if(!record?.firstPicks)continue;
      const {rows}=answerReview({doc:r.doc,sheet:r.sheet,attempt:r.attempt,archive:s,subject,record});
      for(const row of rows){
        const item=r.items.get(row.doc+'#'+row.sourceNumber);
        if(!item||row.subject!==subject||r.grade.answerExposure?.[row.serial]||record.answerExposure?.[row.local])continue;
        const {e,g}=item;
        if(!enough(g)||e.correct!==(row.outcome==='gained'))continue;
        if(r.sheet){
          const refs=r.sheet.refs.filter(ref=>ref.doc===row.doc&&ref.number===row.sourceNumber);
          if(refs.length!==1)continue;
        }
        (g[row.outcome]??=new Set()).add(e.day);
      }
    }
    const decisions=new Map();
    for(const [key,g] of groups){
      const balance=(g.lost?.size||0)-(g.gained?.size||0);
      // Opposite directions cancel. Neither creates a weakness or a pass.
      if(Math.abs(balance)>=2)decisions.set(key,Math.sign(balance)*.02);
    }
    return decisions.size&&current()?{...plan,decisions}:plan;
  }catch{return plan}
  finally{clearTimeout(timer)}
}
