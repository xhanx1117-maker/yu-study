import {checkDrill} from './drill-pack.js';
import {validDay} from './study-events.js';
import {validCoachTask} from './study-coach.js';
export const resultTypes={explanation:'문항 해설',diagnosis:'약점 진단',conceptCard:'개념카드',reviewPlan:'복습 계획',
  worksheet:'추천 문제지',mockQuestion:'신규 모의 문항',themeSuggestion:'테마 제안',studyReport:'학습 기록 분석'};
const plain=(value,max=16000)=>typeof value==='string'&&value.length<=max;
const required=(value,max)=>plain(value,max)&&value.trim().length>0;
const answers=value=>String(value||'').split(/[\s,·]+/).filter(Boolean).sort().join(',');
function reject(reason){throw Error('가져오기 확인 · '+reason)}

export function lawContext(law){
  if(law==null)return undefined;
  if(typeof law!=='object'||!plain(law.atExam||'',3000)||!plain(law.current||'',3000)||
    law.checkedAt&&!validDay(law.checkedAt)||!['확인 전','재검토 필요','검토 완료'].includes(law.status))reject('법령·판례의 기준과 검증일을 확인하세요.');
  if(law.status==='검토 완료'&&(!law.checkedAt||!law.current?.trim()))reject('현행 근거와 마지막 검증일이 필요합니다.');
  return {atExam:law.atExam||'',current:law.current||'',checkedAt:law.checkedAt||'',status:law.status};
}

export function buildRequest(sources,kind,context) {
  if(!sources.length||!Object.hasOwn(resultTypes,kind))throw Error('분석할 문항을 선택하세요.');
  const guide={format:'yu-study-response',version:1,items:[{kind,questionIds:[sources[0].id],title:'제목',body:'내용',
    ...(kind==='explanation'?{answer:'',options:[{number:1,ox:'O',reason:'선지 판단 근거'}]}:{}),
    ...(kind==='mockQuestion'?{variant:'신규',choices:['선택지 1','선택지 2'],answer:'1',solution:'정답 근거',optionReasons:['첫째 선지 근거','둘째 선지 근거']}:{}),
    ...(kind==='explanation'&&sources.some(q=>q.subject==='행정법')?{law:{atExam:'',current:'',checkedAt:'',status:'확인 전'}}:{}),sources:[],asOf:''}]};
  return ['다음 종이 학습 기록을 바탕으로 '+resultTypes[kind]+'를 작성해 주세요.',
    '제공된 문항 ID를 그대로 사용하고 공식 정답·가답안·GPT 해설을 구분해 주세요. 선택한 답이나 이유가 없으면 오답 원인을 단정하지 마세요.',
    '해설에는 선지별 O/X/유보와 근거를 모두 기록하고 법령·판례는 확인 가능한 출처와 기준일을 넣어 주세요. 필요한 원문·그림이 없으면 그 사실을 밝혀 주세요.',
    ...(kind==='diagnosis'?['과목·단원·테마·세부 개념별로 근거 문항 번호를 붙여 주세요. 직접 기록한 선택·이유와 가능한 가설을 구분하고, 반복 함정, 헷갈리는 개념 비교, 시험장에서의 판단 기준, 복습 우선순위와 마지막 점검표를 적어 주세요.']:[]),
    ...(kind==='explanation'?['사용자가 표시한 선지와 공식 정답이 모두 있으면 서로 비교해 주세요. 요청에 parts가 있으면 순서를 그대로 sourceParts에 복사하세요.']:[]),
    '신규·변형 문항의 body에는 정답을 숨긴 문제 본문만 넣고 variant에 신규 또는 기출 변형, solution에 정답 근거, optionReasons에 선지 순서대로 판단 근거를 쓰세요.',
    '결과는 아래 형식의 JSON으로 반환해 주세요. sources는 출처 문자열 배열이고 asOf는 확인한 날짜(YYYY-MM-DD) 또는 빈 문자열입니다.',
    JSON.stringify(guide),JSON.stringify({format:'yu-study-request',version:1,kind,...(context?{scope:context}:{}),questions:sources})].join('\n\n');
}

export function parseResponse(raw,sources){
  if(!plain(raw,1500000))reject('응답 크기 초과');
  const data=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
  if(data?.format!=='yu-study-response'||data.version!==1||!Array.isArray(data.items)||data.items.length<1||data.items.length>300)reject('지원하는 스키마와 결과 개수를 확인하세요.');
  const scope=new Map(sources.map(q=>[q.id,q])),seen=new Set();
  return data.items.map(item=>{
    if(!item||!Object.hasOwn(resultTypes,item.kind)||!required(item.title,250)||!required(item.body,30000))reject('결과 유형·제목·본문 오류');
    const ids=item.questionIds;
    if(!Array.isArray(ids)||!ids.length||ids.length>300||ids.some(id=>!scope.has(id))||new Set(ids).size!==ids.length)reject('요청에 없는 문항 ID 또는 중복 ID');
    const key=JSON.stringify([item.kind,ids,item.kind==='explanation'?'':item.title]);if(seen.has(key))reject('한 응답 안에 같은 결과가 두 번 있습니다.');seen.add(key);
    if(item.sources!=null&&(!Array.isArray(item.sources)||item.sources.length>40||!item.sources.every(s=>required(s,1200))))reject('출처 형식 오류');
    if(item.asOf!=null&&(typeof item.asOf!=='string'||(item.asOf&&!validDay(item.asOf))))reject('출처 기준일 오류');
    const result={kind:item.kind,questionIds:[...ids],title:item.title.trim(),body:item.body.trim(),sources:item.sources||[],asOf:item.asOf||''};
    if(item.kind==='explanation'){
      if(ids.length!==1||!Array.isArray(item.options)||item.options.length>10)reject('문항별 선지 해설을 확인하세요.');
      const src=scope.get(ids[0]),given=new Set();
      if(item.sourceParts&&JSON.stringify(item.sourceParts)!==JSON.stringify(src.parts))reject('요청 이후 원문 또는 선택지 순서가 달라졌습니다.');
      if(item.origin==='PDF 발췌'){
        if(!item.sourceParts||!item.sources?.length||item.options.length||!item.answer||String(item.answer)!==String(src.answer)||src.answerStatus!=='공개 정답')reject('PDF 발췌의 원문·출처·확정 정답을 확인하세요.');
        result.origin='PDF 발췌';
      }
      for(const op of item.options){
        if(!Number.isInteger(op?.number)||op.number<1||op.number>10||given.has(op.number)||!['O','X','유보'].includes(op.ox)||!required(op.reason,5000))reject('선지 번호·OX·근거 오류');
        given.add(op.number);
      }
      if(!result.origin&&src.choiceNumbers?.length&&(given.size!==src.choiceNumbers.length||src.choiceNumbers.some(n=>!given.has(n))))reject('원문에 있는 모든 선지의 해설이 필요합니다.');
      if(!plain(item.answer??'',80))reject('정답 형식 오류');
      if(src.answerStatus==='공개 정답'&&item.answer&&answers(item.answer)!==answers(src.answer))reject('공개 정답과 응답의 정답이 다릅니다.');
      if(item.law)result.law=lawContext(item.law);
      result.answer=item.answer||'';result.options=item.options.map(({number,ox,reason})=>({number,ox,reason}));
    }
    if(item.kind==='mockQuestion'){
      if(!Array.isArray(item.choices)||item.choices.length<2||item.choices.length>5||!item.choices.every(t=>required(t,6000))||
        !/^[1-5]$/.test(String(item.answer))||Number(item.answer)>item.choices.length)reject('신규 문항의 선지와 정답 번호를 확인하세요.');
      result.choices=[...item.choices];result.answer=String(item.answer);
      if(item.variant!==undefined&&!['신규','기출 변형'].includes(item.variant)||item.solution!==undefined&&!required(item.solution,16000)||
        item.optionReasons!==undefined&&(!Array.isArray(item.optionReasons)||item.optionReasons.length!==item.choices.length||item.optionReasons.some(r=>!required(r,5000))))reject('신규 문항의 유형·정답 근거·선지별 근거를 확인하세요.');
      result.variant=item.variant||'신규';result.solution=item.solution||'';result.optionReasons=item.optionReasons||[];
    }
    return result;
  });
}

export function checkNotes(notes){
  if(!Array.isArray(notes)||new Set(notes.map(n=>n?.id)).size!==notes.length)reject('저장 자료 ID 오류');
  for(const n of notes){
    if(n?.drill!==undefined)checkDrill(n);
    if(n?.coach&&(n.kind!=='reviewPlan'||!validCoachTask(n.coach)))reject('복습 계획 항목의 형식 오류');
    if(n?.law)lawContext(n.law);
    if(!n||!required(n.id,120)||!Object.hasOwn(resultTypes,n.kind)||!required(n.title,250)||!required(n.body,30000)||
      !Array.isArray(n.questionIds)||n.questionIds.some(v=>!required(v,240))||!Array.isArray(n.sources)||!n.sources.every(t=>required(t,1200))||
      !required(n.created,40)||!Number.isFinite(Date.parse(n.created))||n.asOf&&!validDay(n.asOf)||
      n.options!==undefined&&(!Array.isArray(n.options)||n.options.some(o=>!o||!Number.isInteger(o.number)||!['O','X','유보'].includes(o.ox)||!required(o.reason,5000)))||
      n.choices!==undefined&&(!Array.isArray(n.choices)||n.choices.some(t=>!required(t,6000)))||
      n.optionReasons!==undefined&&(!Array.isArray(n.optionReasons)||n.optionReasons.some(t=>!required(t,5000)))||
      n.solution!==undefined&&!plain(n.solution,16000))reject('저장 자료 또는 출처의 형식 오류');
  }
}
