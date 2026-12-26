import {examList} from './exam-list.js';
import {studyDay,validDay} from './study-events.js';
import {notebookIndex} from './notebook-model.js';
import {reviewEvidence,reviewQueue} from './review-plan.js';
import {sourceAnnotations} from './mark-details.js';
import {isPsatVerbal} from './psat-scope.js';
import {recallByCode} from './b5-recall.js';
import {topicLabel} from './b5-types.js';

export const finalWindows={30:60,14:36,7:20,1:10};
export const finalLevels=['최우선','중요','주의','유지'];
const dayGap=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
export function upcoming(target,today){
  const next=examList(target).filter(x=>validDay(x?.day)&&x.day>=today).sort((a,b)=>a.day.localeCompare(b.day))[0];
  const days=next?dayGap(next.day,today):null;
  return {next,days,window:days===null?7:days<=1?1:days<=7?7:days<=14?14:30};
}
const cues={
  '어휘 부족':'문맥에 맞는 뜻과 바꿔 쓸 수 있는 말을 떠올린다.',
  '문법·구문 부족':'주어와 동사를 찾고 적용할 규칙을 말한다.',
  '논리 추론 실패':'조건의 방향을 표시하고 반례가 있는지 본다.',
  '지문 이해 실패':'핵심 주장을 한 줄로 줄이고 근거를 찾는다.',
  '선지 판단 실패':'남은 두 선지의 차이를 본문에서 확인한다.',
  '개념 미숙지':'성립 요건을 짚고 해당하지 않는 예를 든다.',
  '지엽적 지식 부족':'원칙과 구별되는 세부 조건을 하나 떠올린다.',
  '판례 미숙지':'판결의 전제와 결론을 나누어 말한다.',
  '예외 규정 누락':'원칙을 말하고 예외가 성립할 조건을 붙인다.',
  '숫자·기간 혼동':'대상과 기준일, 기간을 한 묶음으로 기억한다.',
  '유사 개념 혼동':'두 개념이 갈리는 요건을 한 가지 말한다.',
  '시간 부족':'가장 먼저 확인할 단서 한 가지를 고른다.',
  '단순 실수':'발문의 긍정·부정과 수치 단위를 다시 본다.',
  '추측 정답':'가장 헷갈린 선지를 지울 근거를 말한다.'
};
export function recallCue(item){
  return cues[item.reason]||recallByCode[item.code]||(item.group===3?'해설을 가리고 풀이 순서를 다시 말한다.':
    item.flag?'선택한 답이 맞는 근거를 찾아 말한다.':'헷갈리는 선지가 틀린 이유를 한 줄로 말한다.');
}

// Active mistakes and the latest unresolved △ only. A grade in the audit log
// alone must not bring a deleted notebook entry back into the final packet.
import {analysisArchive} from './analysis-policy.js';
export function finalItems(s,index,subject='',today=studyDay(new Date())){
  s=analysisArchive(s);
  const visible=d=>d&&!d.deleted&&!d.libraryHidden&&!isPsatVerbal(d)&&(!subject||d.subject===subject);
  const rows=notebookIndex(s).rows.filter(r=>visible(r.doc));
  const plan=reviewQueue(rows,reviewEvidence(s,rows),today,{includePaused:true,archive:s});
  const flags=new Map(),sessions=new Map(s.sessions.map(a=>[a.id,a])),annotations=sourceAnnotations(s);
  for(const a of index.attempts){
    if(a.day>today||subject&&a.subject!==subject)continue;
    const wrong=new Set(a.entries.filter(q=>q.wrong).map(q=>q.id));
    for(const q of a.entries){
      const old=flags.get(q.id);
      if(old&&Date.parse(old.date)===Date.parse(a.date)&&!q.wrong&&!q.flag)continue;
      if(q.flag&&!wrong.has(q.id))flags.set(q.id,{...q,date:a.date,day:a.day});
      else flags.delete(q.id);
    }
  }
  for(const r of s.reviews||[]){
    const f=flags.get(r.q);
    if(f&&r.outcome&&r.outcome!=='△'&&Date.parse(r.date)>Date.parse(f.date)&&studyDay(r.date)<=today)flags.delete(r.q);
  }
  const list=[];
  function add(d,n,group,day,count,stage,mark={},q,flag=false){
    if(!visible(d))return;
    const desc=index.describe(d,n);if(!desc)return;
    const t=index.catalog.get(desc.theme);
    const note=String(mark.note||q?.memo||'').replace(/\s+/gu,' ').trim();
    const item={id:desc.id,doc:d,number:n,question:q,subject:d.subject,title:d.title,code:t?.code,topic:topicLabel(t)||'미분류',
      group,level:finalLevels[group],day,count,stage,flag,reason:mark.reason||'',choice:mark.choice||null,note};
    item.cue=recallCue(item);list.push(item);
  }
  for(const p of plan){
    const {row,lastWrong,stage,streak,paused,lastOutcome}=p,{doc,question:q}=row;
    const f=flags.get(row.id);flags.delete(row.id);
    const flag=f&&Date.parse(f.date)>Date.parse(row.latest)?f:null;
    const latest=row.events.find(e=>e.date===row.latest);
    const mark=flag||sessions.get(latest?.session)?.grading?.details?.[q.number]||annotations.get(latest?.session+'#'+q.number);
    const failed=lastOutcome==='오답'&&(row.count>1||p.failedLater),resolved=!flag&&(paused||streak>0);
    const level=resolved?3:failed||row.count>1?0:flag?2:1;
    add(doc,q.number,level,flag?.day||lastWrong,row.count,
      flag?'△ 정답':paused?'숙지 완료':failed?'재풀이 실패':stage,mark,q,!!flag);
  }
  for(const f of flags.values())add(index.docs.get(f.doc),f.number,2,f.day,0,'△ 정답',f,undefined,true);
  return list.sort((a,b)=>a.group-b.group||b.count-a.count||b.day.localeCompare(a.day)||a.id.localeCompare(b.id,'ko',{numeric:true}));
}

// Prioritise known failures. Within a priority tier let every subject have
// a turn before giving the next slot to the subject with the largest backlog.
export function finalSelection(list,window,levels=finalLevels){
  let left=finalWindows[window]||finalWindows[7];
  const output=[];
  for(const level of finalLevels){
    if(!levels.includes(level))continue;
    const groups=new Map();
    for(const item of list)if(item.level===level){
      if(!groups.has(item.subject))groups.set(item.subject,[]);
      groups.get(item.subject).push(item);
    }
    for(let i=0;left&&i<list.length;i++){
      let any=false;
      for(const group of groups.values())if(group[i]&&left){output.push(group[i]);any=true;left--}
      if(!any)break;
    }
    if(!left)break;
  }
  return output;
}
