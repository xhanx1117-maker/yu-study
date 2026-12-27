import {analysisArchive} from './analysis-policy.js';
import {answerNumbers,answerWarnings,displayedAnswer,studyText} from './explanation-presentation.js';
import {splitLocalChoices} from './library-question-duplicates.js';
import {reviewInfo} from './source-review.js';
import {oxSubject,oxKey} from './paper-study-model.js';
import {guidePage} from './guide-catalog.js';
import {paperDisplayTitle} from './library-labels.js';
import {validDay,studyDay} from './study-events.js';

const space=v=>String(v??'').replace(/\s+/gu,' ').trim();
const simple=v=>space(v).normalize('NFC').replace(/\s/gu,'');
const complete=v=>v?.length>=9&&/(?:다|함|음|된다|있다)[.。]?[”’」)]?$/u.test(v);
const visual=/[\uE000-\uF8FF\uFFFD]|<img|\[\[|이미지\s*참조|밑줄|다음\s*(?:표|그래프|그림|도식|도표|자료)|[㉠-㉭①-⑳]|(?:^|\s)[ㄱ-ㅎ]\s*[.,．、)]/u;
const changed=/검토\s*필요|확인\s*필요|판단\s*유보|재검토|구법|종전\s*(?:법|규정)|(?:법률|법령|판례|기준|정답|명칭|주체|기관|기구|장관|규정|기간)(?:이|가|은|는|의|도|를|을)?\s*(?:달라|바뀌|바뀐|변경|폐지|개정)|(?:현행|출제\s*당시|시험\s*당시|현재|기준일).{0,20}(?:변경|바뀌|달라|다르|폐지|다른|무효|불일치|성립하지|이관)|개정\s*(?:후|전|법|된|으로|조문)|(?:출제|시험)\s*당시.{0,14}(?:한정|만|기준으로|판단|맞았)|그대로.{0,12}(?:외우|암기)|재채점|현재는|현행(?:법)?에서는/u;

export function sourceText(row){
  const parts=row.parts;
  if(Array.isArray(parts)&&parts.length>=5){
    const [shared,stem,passage,...choices]=parts.map(space);
    while(!choices.at(-1)&&choices.length)choices.pop();
    return {stem,shared,passage,choices};
  }
  const {body,choices}=splitLocalChoices(row.text||'');
  return {stem:space(body).replace(/^(?:문\s*)?\d+\s*[.．)]\s*/u,''),choices:choices.map(space),shared:'',passage:''};
}
function promptInfo(stem){
  // Verify the polarity, never derive an individual verdict from the key.
  const m=stem.match(/(?:가장\s*)?((?:옳|적절하|타당하)지\s*않은|틀린|옳은|적절한|타당한|맞는)\s*것은\s*[?？.](?:\s*\([^)]*\))?$/u);
  if(!m)return null;
  // Preserve the full concept. Stripping a bare "의" also truncates words
  // such as 신제도주의. A fact pattern in the stem belongs in the printed context.
  const lead=stem.slice(0,m.index).trim(),negative=/않은|틀린/u.test(m[1]);
  const caseText=lead.match(/^(.+(?:다[.。]|경우))\s*(?:이에\s*(?:관한|대한)\s*설명(?:으로|중)?|의\s*설명(?:으로|중)?)?$/u);
  if(caseText)return {title:'사례',intro:caseText[1],negative};
  const title=lead
    .replace(/\s*(?:에\s*(?:관한|대한|대하여|관하여)|과\s*관련한|와\s*관련한)?\s*(?:설명한\s*것|설명|내용|서술|진술)(?:\s*(?:으로|중|에서))?\s*$/u,'')
    .replace(/([」｣)』”’]|법령|원칙|판례|이원론|모형|이론|원리|관점|공무원법|3\.0)의$/u,'$1')
    .replace(/(입장|태도|특성|요건|이유|근거|특징|규정|주장|관점|가정|\))으?로$/u,'$1')
    .replace(/(비교)한\s*것으로$/u,'$1')
    .replace(/(?:에서|이|가)\s*규정하고\s*있는$/u,'')
    .replace(/\s+(?:이에|이)$/u,'')
    .trim();
  return {title,negative};
}
const skip=reason=>({reason,items:[]});
export function oxOptions(row){
  const {doc,number,notes=[],question,answer,topics=[]}=row;
  if(!doc||doc.deleted||!Number.isInteger(number)||number<1||!oxSubject(doc.subject)||doc.generatedItem||doc.practicePaper||!doc.hash||
    number>doc.count||row.warning||question?.classificationNeedsReview)return skip('원문 확인 필요');
  if(reviewInfo(question,doc).blocked)return skip('법령·기준 확인 필요');
  const {stem,choices,shared,passage}=sourceText(row),info=promptInfo(stem);
  if(!stem||!info||choices.length<2||choices.length>5||choices.some(t=>!t)||new Set(choices.map(simple)).size!==choices.length||
    [stem,shared,passage,...choices].some(t=>visual.test(t))||
    /모두\s*고르|연결|조합|순서|빈칸|개수|잘못\s*짝|바르게\s*짝|짝지|나열|<보기>|〈보기〉/u.test(stem))
    return skip('조합형 또는 원문 확인 필요');
  if(!passage&&!shared&&!info.intro&&(/(?:^|\s)(?:다음|위\s|아래|사례|사안|상황|대화|지문|자료|이를\s*바탕)/u.test(stem)||
    row.crop?.question?.regions?.some(r=>r.shared)||question?.regions?.some(r=>r.shared)))
    return skip('공통 지문 확인 필요');
  const display=displayedAnswer(answer,notes);
  if(display.numbers.length!==1||answer?.answerConflict||answer?.warnings?.length||
    /미확보|검토 필요|가답안|잠정|정답없음/.test(display.label)||answerWarnings(answer,notes,{screen:true}).length)
    return skip('정답 대조 필요');
  const digit=Number(display.numbers[0]);
  const checked=notes.filter(n=>n.kind==='explanation'&&!n.editedByUser&&
    (n.personalExplanation||n.verified)&&!n.hiddenAt&&validDay(n.checkedAt)&&n.sources?.length&&
    (!n.subject||n.subject===doc.subject)&&(!n.sourceFileHash||[doc.hash,row.paperHash].includes(n.sourceFileHash))&&
    (!n.subjects?.length||n.subjects.includes(doc.subject))&&
    (!n.answerComparison?.sourceFileHash||[doc.hash,row.paperHash].includes(n.answerComparison.sourceFileHash))&&
    answerNumbers(n.answer).length===1&&Number(answerNumbers(n.answer)[0])===digit&&Array.isArray(n.options));
  if(!checked.length||!choices[digit-1])return skip('검토된 선지 해설 없음');
  const note=checked[0];
  for(const n of checked){
    const law=n.law;
    if(n.sourceParts&&(!Array.isArray(n.sourceParts)||n.sourceParts.length<3||
      [shared,stem,passage,...choices].some((str,i)=>simple(n.sourceParts[i])!==simple(str))))
      return skip('원문·선지 순서 대조 필요');
    if(doc.subject==='행정학'&&!law&&[n.takeaway,n.body,...n.options.map(o=>o.reason)].some(
      t=>/당시|현행|당초\s*규정|시행일|법령\s*개정|현재(?:는|의|와)|시험일\s*기준|기준일/u.test(space(t))))return skip('법령·기준 확인 필요');
    if((doc.subject==='행정법'||law)&&(!law||law.status!=='검토 완료'||!validDay(law.checkedAt)||!law.atExam?.trim()||!law.current?.trim()))
      return skip('법령·기준 확인 필요');
    if([law?.current,law?.atExam,n.takeaway,n.body,...n.options.map(o=>o.reason)].some(t=>changed.test(space(t))))return skip('법령·기준 확인 필요');
    if(n.options.length!==choices.length||choices.some((c,i)=>{
      const opt=n.options.find(o=>o.number===i+1);
      return !opt||!['O','X'].includes(opt.ox)||!opt.reason?.trim()||(opt.ox==='O')!==((i+1===digit)!==info.negative);
    }))return skip('선지 판정 대조 필요');
  }
  // A second explanation with a conflicting independent verdict voids the item.
  if(notes.some(n=>n.options?.some(o=>['O','X'].includes(o.ox)&&note.options.find(t=>t.number===o.number)?.ox!==o.ox)))
    return skip('해설 간 판정 불일치');
  const context=[...new Set([info.intro,shared,passage].filter(Boolean))].join('\n');
  let heading=info.title.replace(/^다음\s*(?:사례|사안|상황|글|내용|지문|설명)$/u,'');
  if(!heading&&context)heading='사례';
  if(!context&&/(?:대화\s*중|다음과|이에|조건에서|대한\s*이론과|부합하는|아래의)$/u.test(heading))return skip('원문과 함께 복습');
  if(heading.length>120||context.length>650)return skip('원문과 함께 복습');
  const source=paperDisplayTitle(doc),topic=topics.map(guidePage).find(Boolean);
  const items=[];
  for(const o of note.options){
    const statement=choices[o.number-1],reason=space(studyText(o.reason));
    if(!complete(statement)||statement.length>450||!reason||reason.length>700||
      /해설\s*미등록|[①-⑳]|(?:다른|[1-5]번)\s*선지|(?:위|앞)의\s*해설/u.test(reason)||
      /(?:나머지|다른|[1-5]번)\s*선지|(?:위|아래|다음)\s*(?:표|그림|진술|보기)/u.test(statement)||
      !context&&/(?:^|\s)(?:갑|을|병|정)(?:은|는|이|가|의|에게)\s|(?:위|이)\s*(?:사례|사안|경우에|사건)|[甲乙丙丁]/u.test(statement)||
      !context&&!heading&&/^(?:이|해당|그|위)\s/u.test(statement))continue;
    const ref={doc:doc.id,hash:doc.hash,number,option:o.number};
    items.push({ref,statement,context,heading,reason,verdict:o.ox,answer:digit,subject:doc.subject,
      source,form:doc.form,topic,checkedAt:note.law?.checkedAt||note.checkedAt,
      noteIndex:notes.indexOf(note)});
  }
  return {items,reason:items.length?'':'단독 판정이 어려운 선지'};
}

// Read only confirmed paper choices. Worksheet serials need translating back
// to the source document and number. A wrong question with no choice is not a vote.
export function oxSources(s,subject){
  s=analysisArchive(s);
  const docs=new Map(s.documents.map(doc=>[doc.id,doc])),rows=new Map();
  const excluded=new Set((s.libraryCards||[]).filter(c=>c.excluded||c.deleted).map(c=>c.id));
  for(const p of s.officialPapers||[])if(!docs.has(p.id)&&!excluded.has(p.id)&&p.subject===subject){
    docs.set(p.id,{id:p.id,subject:p.subject,hash:p.pdfHash});
  }
  function add(ref,kind,date){
    const doc=docs.get(ref.doc);
    if(!doc||doc.deleted||doc.subject!==subject||doc.hash!==ref.hash||!ref.option||!oxSubject(doc.subject))return;
    const key=oxKey(ref),item=rows.get(key)||{ref,date:'',count:0};
    if(kind==='auto'){
      item.count++;
      if(date>(item.lastError||''))item.lastError=date;
    }
    item[kind]=true;
    if(date>item.date)item.date=date;
    rows.set(key,item);
  }
  function scan(g,point,date){
    if(!g?.confirmed||!g.details)return;
    for(const serial of g.wrong||[]){
      const opt=g.details[serial]?.choice;
      if(!Number.isInteger(opt)||opt<1||opt>10)continue;
      const r=point(serial);
      if(r)add({doc:r.doc,hash:docs.get(r.doc)?.hash,number:r.number,option:opt},'auto',date);
    }
  }
  for(const a of s.sessions||[])if(a.kind!=='worksheet')scan(a.grading,n=>({doc:a.doc,number:n}),a.solvedAt||a.date);
  for(const w of s.worksheets||[])for(const a of w.attempts||[])scan(a,n=>w.refs[n-1],a.confirmedAt||a.created);
  const recent=new Map();
  for(const p of s.oxPapers||[])if(p.subject===subject&&p.graded){
    const wrong=new Set(p.wrong);
    p.refs.forEach((r,i)=>{
      const key=oxKey(r);
      if(!recent.has(key)||p.graded>recent.get(key).date)recent.set(key,{r,date:p.graded,wrong:wrong.has(i+1)});
    });
  }
  for(const {r,date,wrong} of recent.values())if(wrong)add(r,'repeat',date);
  for(const m of s.oxMarks||[]){
    if(m.keep)add(m,'manual',m.updated);
    // Releasing a bookmark keeps independently recorded paper mistakes in the auto list.
  }
  return [...rows.values()].sort((a,b)=>b.date.localeCompare(a.date));
}

// Pronouns need an antecedent. The same sentence about two different
// concepts is not a reprint. Full standalone statements still deduplicate.
export const statementKey=item=>JSON.stringify([item.subject,simple(item.context),
  /^(?:이|그|해당|위|이러한|그러한|이와|여기서|이는|이때)\s/u.test(item.statement)?simple(item.heading):'',simple(item.statement)]);
export function collectOx(sources,readings){
  const groups=new Map(),excluded=new Map(),items=new Map();
  const reason=name=>excluded.set(name,(excluded.get(name)||0)+1);
  for(const row of readings){
    const result=oxOptions(row);
    groups.set(JSON.stringify([row.doc.id,row.number]),result);
  }
  const conflict=new Set();
  for(const {ref,auto,manual,repeat,count,date,lastError} of sources){
    const result=groups.get(JSON.stringify([ref.doc,ref.number]));
    const found=result?.items.find(x=>oxKey(x.ref)===oxKey(ref));
    const safeAuto=auto&&found&&found.answer!==ref.option;
    if(!found||!safeAuto&&!manual&&!repeat){reason(result?.reason||'선지 또는 채점 확인 필요');continue}
    const key=statementKey(found),prior=items.get(key);
    if(prior&&prior.verdict!==found.verdict){
      conflict.add(key);items.delete(key);reason('동일 문장 판정 불일치');reason('동일 문장 판정 불일치');continue;
    }
    if(conflict.has(key)){reason('동일 문장 판정 불일치');continue}
    const item=prior||{...found,date,count:0};
    item.auto||=!!safeAuto;item.manual||=!!manual;item.repeat||=!!repeat;item.count+=safeAuto?count:0;
    if(safeAuto&&lastError>(item.lastError||''))item.lastError=lastError;
    items.set(key,item);
  }
  return {items:[...items.values()].sort((a,b)=>Number(b.repeat)-Number(a.repeat)||b.count-a.count||b.date.localeCompare(a.date)),excluded};
}

// A saved OX paper has one current grade. Count a regraded sheet once, and
// let a new mistake reset the streak even if the previous statement was easy.
export function oxPractice(history=[],lastError=''){
  const days=new Map();
  for(const {when,miss} of history){
    const day=studyDay(when);
    if(!day)continue;
    const previous=days.get(day);
    if(!previous||Date.parse(when)>Date.parse(previous.when))days.set(day,{when,miss});
  }
  let streak=0,misses=0,latest=0,repeat=false;
  const cutoff=Date.parse(lastError)||0;
  for(const [day,outcome] of [...days].sort(([a],[b])=>a.localeCompare(b))){
    latest=Date.parse(outcome.when);
    repeat=outcome.miss;
    if(repeat)misses++;
    streak=outcome.miss||latest<cutoff||day===studyDay(lastError)?0:streak+1;
  }
  return {streak,misses,repeat,
    rested:streak>=2&&latest>=cutoff};
}

export async function prioritizeOx(result,papers,subject,fingerprint,signal){
  const history=new Map();
  for(const paper of papers||[]){
    if(paper.subject!==subject||!paper.graded)continue;
    const wrong=new Set(paper.wrong);
    paper.refs.forEach(({fingerprint:id},i)=>{
      if(!history.has(id))history.set(id,[]);
      history.get(id).push({when:paper.graded,miss:wrong.has(i+1)});
    });
  }
  if(!history.size)return result;
  const items=[];
  for(const item of result.items){
    signal?.throwIfAborted();
    const record=history.get(await fingerprint(item));
    const score=oxPractice(record,item.lastError);
    if(!score.repeat&&!item.auto&&!item.manual)continue;
    items.push({...item,...score});
  }
  const weight=x=>x.repeat?4:x.rested?0:x.count>1?3:x.streak?1:2;
  items.sort((a,b)=>weight(b)-weight(a)||(a.repeat?b.misses-a.misses:0)||b.count-a.count||b.date.localeCompare(a.date));
  return {...result,items};
}
