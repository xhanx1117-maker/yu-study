import {validDay} from './study-events.js';

export const examLimit=10;
// Keep the two original slots readable by older installs. The rest of the
// list travels with the same targetExam field through backup and merge.
export function examList(target){
  const tail=Array.isArray(target?.additional)?target.additional:[];
  return [target,target?.secondary,...tail.slice(0,examLimit-2)].filter(Boolean);
}
export function packExams(rows,primary=0){
  if(!Array.isArray(rows)||rows.length>examLimit)throw Error('목표 시험은 10개까지 등록할 수 있어요.');
  const list=rows.map(r=>({name:typeof r?.name==='string'?r.name.trim():'',day:r?.day||''}));
  if(primary>0&&list[primary])list.unshift(...list.splice(primary,1));
  const entries=list.filter(r=>r.name||r.day);
  if(entries.some(r=>!r.name||r.name.length>80||!validDay(r.day)))throw Error('시험 이름과 날짜를 모두 입력해 주세요.');
  const [main,secondary,...additional]=entries;
  if(!main)return null;
  return {...main,...(secondary?{secondary}:{}),...(additional.length?{additional}:{})};
}
export function checkExamList(target){
  // A legacy archive may contain only a name. New lists require complete dates.
  if(target?.additional===undefined)return;
  if(!target.secondary||!Array.isArray(target.additional)||target.additional.length>examLimit-2||
     [target,target.secondary,...target.additional].some(r=>typeof r?.name!=='string'||!r.name.trim()||r.name.length>80||!validDay(r.day)))
    throw Error('백업의 목표 시험 이름과 날짜, 개수(최대 10개)를 확인해 주세요.');
}
