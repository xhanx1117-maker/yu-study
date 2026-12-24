const documentFields=['title','subject','exam','grade','year','type','count','form','tags','favorite','libraryHidden','deleted','lawReview','lawReviewAt','answerId','answerIds','solutionIds','authority','answerEdition','forms','answerSubjects','combined','classificationLocked','studyStatus'];
const questionFields=['theme','secondary','guideOverride','status','memo','regions','solution','lawReview','lawReviewAt'];
const groups=[['documents',documentFields],['questions',questionFields]];
const value=v=>JSON.stringify(v??null);
const parents=(...revisions)=>[...new Set(revisions.filter(Boolean).flatMap(r=>[...(r.parents||[]),r.revision]))];
export function versioned(local,remote,label,choices){
  if(!local||remote.revision===local.revision||remote.parents?.includes(local.revision))return remote;
  if(local.parents?.includes(remote.revision))return local;
  const key=JSON.stringify([label,local.revision,remote.revision]);
  const choice=choices?.get(key);
  if(choice!=='local'&&choice!=='incoming'){
    const e=Error('두 기기에서 '+label+'을 각각 수정했습니다. 적용할 내용을 선택하세요.');
    e.conflict={key,label,local,remote};throw e;
  }
  return {...(choice==='local'?local:remote),revision:crypto.randomUUID(),parents:parents(local,remote)};
}
export function captureEdits(s){
  const capture=(row,fields)=>fields.map(k=>value(row[k]));
  return {target:capture(s,['targetExam','paceTargets']),groups:groups.map(([kind,fields])=>new Map(s[kind].map(r=>[r.id,capture(r,fields)])))};
}
export function markEdits(s,before){
  function mark(row,fields,old){
    if(!old)return;
    fields.forEach((k,i)=>{
      if(value(row[k])===old[i])return;
      const versions=row.editVersions??={},prev=versions[k];
      versions[k]={revision:crypto.randomUUID(),parents:parents(prev)};
    });
  }
  mark(s,['targetExam','paceTargets'],before.target);
  groups.forEach(([kind,fields],i)=>{for(const r of s[kind])mark(r,fields,before.groups[i].get(r.id))});
}
export function mergeEdits(local,remote,kind,label,choices){
  // A supplement may fill an empty transcript for an existing question.
  // It cannot replace the user's text or undo a manually cleared crop.
  if(kind==='questions'&&!local.text&&!local.editVersions?.regions&&local.reviewed!==true&&
     typeof remote.text==='string'&&remote.text.trim()&&remote.regions?.length)local.text=remote.text;
  const fields=kind==='archive'?['targetExam','paceTargets']:kind==='documents'?documentFields:questionFields;
  for(const k of fields){
    const a=local.editVersions?.[k],b=remote.editVersions?.[k];
    if(!b){
      if(!a&&(local[k]==null||local[k]===''||Array.isArray(local[k])&&!local[k].length)&&remote[k]!=null)local[k]=remote[k];
      continue;
    }
    const pick=versioned(a&&{...a,value:local[k]},{...b,value:remote[k]},label+' · '+(fieldNames[k]||k),choices);
    const {value:next,...stamp}=pick;
    if(next===undefined)delete local[k];else local[k]=next;
    (local.editVersions??={})[k]=stamp;
  }
}
const fieldNames={lawReview:'검토 표시',lawReviewAt:'검토한 날짜',title:'제목',subject:'과목',theme:'테마',secondary:'보조 테마',status:'숙지 상태',memo:'메모',regions:'문항 영역',solution:'해설',favorite:'즐겨찾기',libraryHidden:'자료실 표시',deleted:'휴지통 상태',targetExam:'목표 시험',paceTargets:'목표 시간',guideOverride:'유형 직접 지정',count:'문항 수'};
export function mergeBooks(books,incoming){
  const byId=new Map(books.map(b=>[b.id,b]));
  for(const b of incoming){
    const previous=byId.get(b.id);
    if(!previous){byId.set(b.id,b);continue}
    for(const child of ['themes','parts','chapters','referenceSections'])if(Array.isArray(b[child]))previous[child]=mergeBooks(previous[child]||[],b[child]);
  }
  return [...byId.values()];
}
