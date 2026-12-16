// Only new session papers carry this marker. A title, size or subject mix
// can never tell us how an already printed sheet was numbered.
export const sessionNumbering='four-subject-v1';
export const sessionSubjects=Object.freeze(['국어','영어','행정법','행정학']);
export const sessionSizes=Object.freeze([25,20,10]);

// Store the fixed subject order with the worksheet, independent of later
// project changes, document edits and the current picker preference.
function format(numbering,subjects,label=subjects.join('·')){
  return Object.freeze({numbering,subjects:Object.freeze(subjects),label});
}
export const sessionFormats=Object.freeze([
  format('admin-law-v1',['행정법']),
  format('public-admin-v1',['행정학']),
  format('admin-pair-v1',['행정법','행정학']),
  format(sessionNumbering,sessionSubjects,'네 과목'),
  // Bits have a permanent meaning: Korean, English, law, administration.
  // Keep all four published v0.23 identifiers above, including the pair.
  ...[1,2,3,5,6,7,9,10,11,13,14].map(mask=>
    format('subjects-'+mask+'-v1',sessionSubjects.filter((_,i)=>mask&(1<<i))))
]);
export function formatsFor(subjects){
  return sessionFormats.filter(f=>f.subjects.every(subject=>subjects.includes(subject)));
}
export function selectedFormat(subjects){
  const wanted=new Set(subjects);
  return sessionFormats.find(f=>f.subjects.length===wanted.size&&f.subjects.every(s=>wanted.has(s)));
}
function byNumbering(numbering){
  return sessionFormats.find(format=>format.numbering===numbering);
}
export function validNumbering(numbering,total){
  if(numbering===undefined)return true;
  const format=byNumbering(numbering);
  return Boolean(format&&Number.isInteger(total)&&sessionSizes.includes(total/format.subjects.length));
}

// A printed round is distinct from a grading attempt. Count equal-length
// forms separately and leave earlier names, PDF identities and attempts alone.
export function nextRound(sheets=[],numbering,total){
  let count=0,highest=0;
  for(const sheet of sheets){
    if(sheet.numbering!==numbering||sheet.refs.length!==total)continue;
    count++;
    const round=sheet.title.match(/제\s*(\d{1,8})\s*회/u);
    if(round)highest=Math.max(highest,Number(round[1]));
  }
  return Math.max(count,highest)+1;
}

// Grading, attempts and source links always use the one-based serial.
export function sessionPosition(numbering,total,serial){
  if(numbering===undefined)return null;
  if(!validNumbering(numbering,total)||!Number.isInteger(serial)||serial<1||serial>total)
    throw Error('과목별 문항 수와 출력 순서를 확인하세요.');
  const {subjects}=byNumbering(numbering),per=total/subjects.length;
  const subject=subjects[Math.floor((serial-1)/per)],number=(serial-1)%per+1;
  return {subject,number,label:subject+' '+number+'번'};
}

export function sheetPosition(sheet,serial){
  return sheet?.numbering===undefined?null:sessionPosition(sheet.numbering,sheet.refs.length,serial);
}

// A combined review PDF restarts numbering at each round. Ordinary reviews
// keep one continuous sequence even if the source subject changes.
export function readingPosition(sheet,serial){
  if(sheet.batchSize){
    const subject='제'+(Math.floor((serial-1)/sheet.batchSize)+1)+'회',number=(serial-1)%sheet.batchSize+1;
    return {subject,number,label:subject+' '+number+'번'};
  }
  return sheetPosition(sheet,serial)||{subject:'',number:serial,label:serial+'번'};
}

export function checkSessionOrder(numbering,subjects){
  if(!validNumbering(numbering,subjects.length)||numbering&&subjects.some((name,i)=>
    name!==sessionPosition(numbering,subjects.length,i+1).subject))
    throw Error('실전 문제지의 과목 순서나 문항 수가 바뀌었습니다. 다시 구성해 주세요.');
}

// Only a complete and unambiguous digit goes into the quick key. Preserve
// original wording and source information for everything else in an appendix.
export function keyRows(sheet,entries){
  if(!sheet.numbering||!validNumbering(sheet.numbering,sheet.refs.length)||entries.length!==sheet.refs.length)
    throw Error('정답표의 문항 수와 문제지를 확인하세요.');
  return entries.map((entry,i)=>{
    const position=sheetPosition(sheet,i+1);
    const digit=String(entry.digit||'').trim().normalize('NFKC');
    return {...position,answer:/^[1-5]$/u.test(digit)?digit:'*',entry};
  });
}

export function validMinutes(numbering,minutes,training){
  if(minutes===undefined)return true;
  const format=training?{subjects:[training]}:byNumbering(numbering);
  return Boolean(format&&minutes&&typeof minutes==='object'&&!Array.isArray(minutes)&&
    Object.entries(minutes).every(([name,n])=>format.subjects.includes(name)&&Number.isInteger(n)&&n>0&&n<=999));
}

export function gradeCheck(sheet,wrong,flags,minutes){
  const format=byNumbering(sheet.numbering);
  if(!format)return '';
  const counts=new Map(format.subjects.map(s=>[s,{missed:0,doubts:0}]));
  for(const n of wrong)counts.get(sheetPosition(sheet,n).subject).missed++;
  for(const n of flags)counts.get(sheetPosition(sheet,n).subject).doubts++;
  const per=sheet.refs.length/counts.size;
  return [...counts].map(([name,c])=>name+' · '+(!c.missed&&!c.doubts?'표시 없음 → '+per+'문항 모두 정답 처리':
    '오답 '+c.missed+'개 · △ '+c.doubts+'개')+(minutes[name]?' · '+minutes[name]+'분':'')).join('\n')+'\n\n';
}
