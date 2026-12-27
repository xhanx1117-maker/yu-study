import {readings} from './korean-lesson-cues.js';
import {b5ById} from './b5-types.js';

// A complete three-stage match permits a method-level explanation. No claims
// about a particular person, number or choice are made from line positions.
const methods=new Map([
  ['L05',[
    '두 갈래 중 하나는 반드시 성립하는지부터 본다. 그래야 어느 쪽에서 출발해도 따라오는 결과를 확정할 수 있다.',
    '각 갈래에서 같은 결론까지 이르면 그 뒤 조건은 펼치지 않는다. 한쪽에서만 참인 말은 남겨 두지 않는다.']],
  ['L06',[
    '결론을 내려면 바로 앞에서 무엇을 알아야 할까? 이미 주어진 조건을 빼면 보기가 채워야 할 자리가 보인다.',
    '보기를 넣은 뒤 주어진 사실에서 결론까지 한 번만 이어 본다. 결론을 먼저 가정해야 이어지는 보기는 근거가 되지 않는다.']],
  ['A04',[
    '새 정보는 잠시 가리고, 글쓴이의 근거가 왜 결론을 뒷받침하는지 한 문장으로 줄인다. 새 정보가 바로 그 연결을 바꾸는지 본다.',
    '같은 근거로 결론을 더 믿게 되는지, 덜 믿게 되는지 가르면 된다. 주제만 같은 정보는 어느 쪽의 근거로도 쓰지 않는다.']]
]);

// A choice in an open draft is insufficient. Board keys belong to the
// submitted local item; ordinary paper review uses only the selected session.
const picked=n=>Number.isInteger(n)&&n>=1&&n<=4;
export function gradedKorean(row,mark,archive,paper){
  const {doc,number,answer}=row;
  if(doc.deleted||doc.subject!=='국어'||doc.practicePaper?.subject!=='국어'||row.warning||row.keyHint||
    answer?.status!=='창작 모의고사 정답'||!/^[1-4]$/.test(answer.answer))return false;
  const q=doc.practicePaper.questions?.[number-1],card=doc.practiceLessons?.cards?.[number-1];
  if(!card||!q||card.number!==number||q.number!==number||card.answer!==q.answer||answer.answer!==q.answer)return false;
  const key=Number(q.answer);
  if(paper){
    const grade=archive?.sessions?.find(a=>a.id===paper&&a.doc===doc.id&&a.kind!=='worksheet')?.grading;
    const detail=grade?.details?.[number];
    return grade?.confirmed===true&&grade.total===doc.count&&picked(detail?.choice)&&
      detail.state===(detail.choice===key?'정답':'오답')&&grade.wrong?.includes(number)===(detail.choice!==key);
  }
  return picked(mark?.choice)&&!mark.omitted&&Array.isArray(mark.keys)&&
    mark.keys.length===1&&mark.keys[0]===key&&mark.wrong===(mark.choice!==key);
}

export function koreanRoute(topic,guide,edition,table){
  if(!topic?.guide||topic.subject!=='국어'||topic.enabled===false||topic.id!=='b5-'+topic.code)return;
  const ids=table?.links?.[guide?.key];
  if(guide?.spans?.length!==3||!Array.isArray(ids)||ids.length!==3)return;
  const verified=i=>{
    const line=table.lines?.[i],type=b5ById.get(line?.[0]);
    return type?.subject==='국어'&&type.page===line[1];
  };
  if(!ids.every(row=>Array.isArray(row)&&row.length&&row.every(verified)))return;
  const specific=readings.get(guide.key);
  if(specific){
    const [code,first,stop]=specific;
    if(code===topic.code&&edition?.[0]===code&&edition[1]&&ids.some(row=>row.some(i=>table.lines[i]?.[0]===topic.id)))
      return {first,stop};
    return;
  }
  const stages=table.stages?.[topic.code],method=methods.get(topic.code);
  if(edition||!method||stages?.length!==3||!ids.every((row,i)=>row.length===1&&row[0]===stages[i]&&
    table.lines[row[0]]?.[0]===topic.id))return;
  return {first:method[0],stop:method[1]};
}

// Keep the three original proof controls, their labels and click targets intact.
export function showKoreanRoute(start,topic,guide,edition,table){
  const route=koreanRoute(topic,guide,edition,table);
  const steps=start.closest('[data-part="core"]')?.querySelector('.lesson-steps');
  if(!route||!steps)return;
  start.textContent=route.first;
  const stop=document.createElement('div'),title=document.createElement('b');
  stop.className='lesson-tip';
  title.textContent='여기서 멈춤';
  stop.append(title,route.stop);
  steps.after(stop);
}
