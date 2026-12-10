import {parseResponse} from './study-exchange.js';
import {validDay} from './study-events.js';

export const comparisonDate='2026-11-30';
const statuses=new Set(['공개 정답','공식 최종 정답']);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hasText=value=>typeof value==='string'&&Boolean(value.trim());
const datedSupplement=item=>item?.onlyIfMissing===true&&validDay(item.asOf)&&item.asOf>=comparisonDate&&
  validDay(item.checkedAt)&&item.checkedAt>=item.asOf;

// Some booklets print one direction above a sequence of translation items.
// Their bank transcription attaches that direction to the preceding item's last line.
export function sharedDirectionFrom(previous,number){
  if(!previous||!Number.isSafeInteger(previous.number))return null;
  for(const part of previous.parts||[]){
    const match=/※\s*([^※\[\]\n]*?)\s*\[\s*문\s*(\d+)\.?\s*[~～–－-]\s*문\s*(\d+)\.?\s*\]\s*([^※\[\]\n]*)$/u.exec(part);
    if(!match)continue;
    const before=match[1].trim(),after=match[4].trim();
    if(Boolean(before)===Boolean(after))continue;
    const first=Number(match[2]),last=Number(match[3]);
    if(first===previous.number+1&&first<last&&first<=number&&number<=last)return {first,last,text:before||after};
  }
  return null;
}

function reviewedSharedDirection(item,source){
  const proof=item.sharedDirection,direction=source.sharedDirection;
  if(!direction||!proof||item.onlyIfMissing!==true||source.warnings?.length!==1||
    !source.parts||source.parts.slice(0,3).some(hasText)||source.parts.slice(3).filter(hasText).length<2||
    proof.first!==direction.first||proof.last!==direction.last||proof.text!==direction.text||
    !Number.isSafeInteger(proof.keyPage)||proof.keyPage<1||!Number.isSafeInteger(proof.keyRow)||proof.keyRow<1)return false;
  const [header,question]=item.originalRegions||[];
  // A few pixels of crop padding may overlap the top margin of the first question.
  return Boolean(header&&question&&(header.page<question.page||header.page===question.page&&
    (header.x+header.w<=question.x||header.y+header.h/2<question.y)));
}

export function packageItems(data){
  if(data?.format!=='yu-study-personal-explanations'||data.version!==1||
      !Array.isArray(data.items)||!data.items.length||data.items.length>300||
      !data.items.every(item=>item?.asOf===data.asOf&&(data.asOf===comparisonDate||datedSupplement(item))))throw Error('개인 해설 형식·비교 기준일·배치 크기를 확인하세요.');
  return data.items;
}

export function boundExplanation(item,source){
  if(!source||item?.kind!=='explanation'||item.questionIds?.length!==1||item.questionIds[0]!==source.id||
      !Number.isSafeInteger(item.number)||item.number!==source.number||item.subject!==source.subject||
      item.form!==(source.form||'')||item.paperId!==source.paperId)throw Error('시험·과목·책형·문항 ID 일치 여부 확인 필요');
  const warnings=source.warnings||[];
  if(source.answerConflict||/불일치|충돌/.test(source.crosscheck||''))throw Error('정답 자료 사이에 충돌이 있어 보류합니다.');
  const noAnswer=source.publishedNoAnswer===true&&source.answer==='정답없음'&&item.onlyIfMissing===true&&
    warnings.length===1&&warnings[0]==='ANSWER_FORMAT'&&item.originalRegions?.length>0;
  const printedBlank=warnings.length===1&&warnings[0]==='NO_EMPHASIS'&&item.onlyIfMissing===true&&
    item.originalRegions?.length>0&&/밑줄\s*친\s*부분에\s*들어갈/u.test(source.parts?.[1]||'')&&
    source.parts.slice(3).filter(hasText).length===4;
  const checkedPdf=source.answerStatus==='검토 필요'&&source.answerSource==='정답표'&&item.answerReviewed===true&&
    item.originalReviewed===true&&source.hasMatchedOriginals===true&&item.answerPdfHash===source.answerPdfHash&&
    item.sourceFileHash===source.sourceFileHash&&warnings.length&&(noAnswer||printedBlank||warnings.every(w=>['IMG_UNLINKED','FEW_CHOICES','ANSWER_RANGE'].includes(w)||
      w==='PUA_TEXT'&&item.originalRegions?.length>0||w==='NO_STEM'&&reviewedSharedDirection(item,source)));
  if((!statuses.has(source.answerStatus)&&!checkedPdf)||!hasText(source.answer)||item.answer!==source.answer)throw Error('출제 당시 공식 확정 정답 대조 필요');
  if((item.asOf!==comparisonDate&&!datedSupplement(item))||!validDay(item.checkedAt)||!item.sources?.length)throw Error('비교 기준일·실제 확인일·출처 확인 필요');
  let choiceNumbers=[];
  if(source.parts){
    if(!same(item.sourceParts,source.parts))throw Error('문제 또는 선지 순서 변경');
    choiceNumbers=source.printedChoiceNumbers||source.parts.slice(3).flatMap((v,i)=>v?[i+1]:[]);
    // Some underline/insert items enumerate the options in the passage itself.
    if(!choiceNumbers.length){
      const symbols=[...new Set(source.parts.slice(0,3).join(' ').match(/[①-⑩]/g)||[])];
      if(symbols.length>=2&&symbols.every((c,i)=>c.charCodeAt(0)===0x2460+i))choiceNumbers=symbols.map((_,i)=>i+1);
    }
    if((source.originalRequired||!source.parts.slice(3).some(Boolean))&&
        !(item.originalReviewed===true&&source.sourceFileHash&&source.sourceFileHash===item.sourceFileHash))throw Error('공통 지문·그림·인라인 선지 원본 대조 필요');
  }else{
    if(!source.text||item.sourceText!==source.text||item.sourceFileHash!==source.sourceFileHash||!Array.isArray(item.sourceChoices)||
       item.sourceChoices.length<2||item.sourceChoices.length>10||new Set(item.sourceChoices).size!==item.sourceChoices.length)throw Error('로컬 원문·선지 대조 필요');
    const choiceMarkers=Array.from(source.text.matchAll(/[①-⑩]/g));
    if(choiceMarkers.length!==item.sourceChoices.length||choiceMarkers.some((m,i)=>m[0].charCodeAt(0)!==0x2460+i||
        source.text.slice(m.index+1,choiceMarkers[i+1]?.index).trim()!==item.sourceChoices[i]))throw Error('로컬 선지 번호·순서 대조 필요');
    choiceNumbers=item.sourceChoices.map((_,i)=>i+1);
  }
  if(choiceNumbers.length<2)throw Error('선지 수 확인 필요');
  if(noAnswer&&(!Array.isArray(item.options)||item.options.some(option=>option?.ox!=='O')))throw Error('공식 정답없음 문항의 네 뜻풀이를 확인하세요.');
  if(checkedPdf&&!noAnswer&&(!/^\d+(?:[ ,·/]+\d+)*$/.test(item.answer)||!item.answer.match(/\d+/g).every(n=>choiceNumbers.includes(Number(n)))))throw Error('대조한 정답 번호가 원문 선지 범위 밖입니다.');
  if(item.subject==='행정법'&&(!hasText(item.law?.atExam)||!hasText(item.law?.current)||item.law.status!=='검토 완료'||!validDay(item.law.checkedAt)))throw Error('행정법 출제 당시·기준일 근거 확인 필요');
  if(item.takeaway!=null&&(!hasText(item.takeaway)||item.takeaway.length>1500))throw Error('학습 정리 형식 오류');
  if(item.originalRegions!=null&&(!Array.isArray(item.originalRegions)||item.originalRegions.length<1||item.originalRegions.length>8||
    !source.sourceFileHash||item.sourceFileHash!==source.sourceFileHash||item.originalReviewed!==true||
    item.originalRegions.some(r=>!r||!Number.isInteger(r.page)||r.page<1||r.page>10000||![r.x,r.y,r.w,r.h].every(Number.isFinite)||
      r.x<0||r.y<0||r.w<=0||r.h<=0||r.x+r.w>1.000001||r.y+r.h>1.000001)))throw Error('원문 그림·공통 지문 영역과 원본 PDF를 확인하세요.');
  if(item.origin==='PDF 발췌')throw Error('새로 작성한 개인 해설이 필요합니다.');
  const [note]=parseResponse(JSON.stringify({format:'yu-study-response',version:1,items:[item]}),[{...source,choiceNumbers}]);
  return {...note,personalExplanation:true,origin:'개인 학습 해설',checkedAt:item.checkedAt,...(item.takeaway?{takeaway:item.takeaway.trim()}:{}),
    subjects:[item.subject],officialIds:source.officialId?[source.officialId]:[],verified:false,
    ...(item.originalRegions?{sourceFileHash:item.sourceFileHash,originalRegions:item.originalRegions.map(({page,x,y,w,h})=>({page,x,y,w,h}))}:{}),
    ...(checkedPdf?{answerComparison:{sourceFileHash:item.sourceFileHash,answerPdfHash:item.answerPdfHash,checkedAt:item.checkedAt,
      ...(source.guard?.contentHash?{edition:{paperId:source.paperId,subject:source.subject,form:source.form,contentHash:source.guard.contentHash}}:{}),
      ...(warnings.includes('NO_STEM')?{sharedDirection:{...source.sharedDirection,keyPage:item.sharedDirection.keyPage,keyRow:item.sharedDirection.keyRow}}:{})}}:{})};
}

export function replacementKeys(s,index){
  const questions=new Map(s.questions.map(q=>[q.id,q]));
  return id=>{
    const q=questions.get(id)||index.localSlotFor?.(id),paper=q&&index.local.get(q.doc)?.p;
    if(paper)return paper.id+'-Q'+q.number;
    const copy=q&&index.exactCopies?.get(q.doc);
    return copy?copy+'#'+q.number:id;
  };
}

// Only explanation rows entirely covered by verified new explanations may be removed.
export function retiredNotes(notes,covered,canonical){
  return notes.filter(n=>{
    if(n.kind!=='explanation'||n.personalExplanation||n.editedByUser||n.origin==='사용자')return false;
    const keys=[...new Set([...(n.questionIds||[]),...(n.officialIds||[])])];
    return keys.length&&keys.every(id=>covered.has(canonical(id)));
  });
}
