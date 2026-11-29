import {restoreStudy,verifyStudyRows,revisionKey} from './study-store.js';
import {mergeEvidence} from './link-evidence.js';
import {get,change,hash,digestBytes,transaction,exclusive,entries} from './db.js';
import {validate,initial} from './model.js';
import {attemptKey,reconcilePurged} from './notebook-model.js';
import {openZip,makeZip} from './archive-zip.js';
import {archiveHashes,checkQuestions,mergeCatalog} from './official-model.js';
import {mergeWorksheets} from './worksheet-model.js';

export function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}
const externalKey=d=>'auto-regions:'+d.id+':'+d.hash;
async function portableMeta(s,studyLog){
  // Serialize one paper at a time. Old clients can open this version-1 backup:
  // generated regions are folded into their original detected field on export.
  const {documents,...rest}=s;
  const viewer={positions:await entries('reader:'),recent:await get('meta','library:recent')||[]};
  const parts=[JSON.stringify({...rest,viewer}).slice(0,-1),',"studyLog":[',studyLog,'],"documents":['];
  for(const [index,d] of documents.entries()){
    let doc=d;
    if(d.externalRegions){
      const map=await get('meta',externalKey(d));if(!map)throw Error('문항 분석 자료가 누락되었습니다.');
      doc={...d,detected:{...map,...d.detected}};delete doc.externalRegions;
    }
    parts.push(index?',':'',JSON.stringify(doc));
  }
  parts.push(']}');return new Blob(parts,{type:'application/json'});
}
export async function backup(){
  return exclusive(async()=>{
    const snapshot=await transaction(['meta','studyLog'],'readonly',({meta,studyLog},read,done)=>{
      const result={},chunks=[];
      read(meta.get('archive'),s=>{result.archive=s||initial()});
      function batch(range){
        read(studyLog.getAll(range,256),rows=>{
          if(rows.length)chunks.push(new Blob([chunks.length?',':'',JSON.stringify(rows).slice(1,-1)]));
          if(rows.length===256)batch(IDBKeyRange.lowerBound(rows.at(-1).id,true));
          else result.rows=new Blob(chunks);
        });
      }
      batch();done(result);
    });
    const s=snapshot.archive,created=new Date().toISOString(),meta=await portableMeta(s,snapshot.rows),keys=archiveHashes(s);
    const manifest={format:'yu-study',version:1,created,files:keys,metadataHash:await hash(meta)};
    async function* members(){
      yield {path:'archive.json',blob:meta};yield {path:'manifest.json',blob:new Blob([JSON.stringify(manifest)])};
      for(const k of keys){
        const blob=await get('files',k);
        if(!blob||await hash(blob)!==k)throw Error('백업 원본 무결성 오류');
        yield {path:'files/'+k,blob};
      }
    }
    download(await makeZip(members()),'Yu-study-backup-'+created.slice(0,10)+'.zip');
    await change(current=>{current.lastBackup=created});
  });
}
function mergeRecords(existing,incoming){
  if(incoming.officialPapers)existing.officialPapers=mergeCatalog(existing.officialPapers||[],incoming.officialPapers);
  const byHash=new Map(existing.documents.map(d=>[d.hash,d])),byId=new Map(existing.documents.map(d=>[d.id,d])),map=new Map();
  for(const d of incoming.documents){
    if(byId.has(d.id)&&byId.get(d.id).hash!==d.hash)throw Error('같은 자료 ID의 원본이 서로 달라 병합을 중단했습니다.');
    map.set(d.id,byHash.get(d.hash)?.id||d.id);
    const local=byHash.get(d.hash);
    if(local&&d.linkEvidence?.length)local.linkEvidence=mergeEvidence(local.linkEvidence,d.linkEvidence);
    if(local&&d.officialPaperId){
      if(local.officialPaperId&&local.officialPaperId!==d.officialPaperId)throw Error('같은 PDF에 연결된 공식 책형이 달라 병합을 중단했습니다.');
      if(local.subject===d.subject&&local.count===d.count)local.officialPaperId=d.officialPaperId;
    }
  }
  const qmap=new Map(incoming.questions.map(q=>[q.id,map.get(q.doc)+'#'+q.number]));
  const remapQ=id=>{const i=id.lastIndexOf('#');return qmap.get(id)||(i>0&&map.has(id.slice(0,i))?map.get(id.slice(0,i))+id.slice(i):id)};
  if(incoming.worksheets)existing.worksheets=mergeWorksheets(existing.worksheets||[],incoming.worksheets,map);
  if(incoming.studyNotes){
    const notes=new Map((existing.studyNotes||[]).map(n=>[n.id,n]));
    for(const n of incoming.studyNotes){
      const previous=notes.get(n.id);
      if(!previous||n.revision===previous.revision||n.parents?.includes(previous.revision))notes.set(n.id,{...n,questionIds:n.questionIds.map(remapQ)});
      else if(!previous.parents?.includes(n.revision))throw Error('두 기기에서 같은 개념노트를 각각 수정했습니다. 병합 전 두 백업을 보관하고 내용을 확인하세요.');
    }
    existing.studyNotes=[...notes.values()];
  }
  const priorTrash=new Set((existing.removedMistakes||[]).flatMap(b=>b.events.map(attemptKey)));
  const priorActive=new Set(existing.events.map(attemptKey));
  function add(target,values){const ids=new Set(target.map(a=>a.id));for(const item of values)if(!ids.has(item.id)){ids.add(item.id);target.push(item)}}
  function mapEvent(e){return {...e,q:qmap.get(e.q)||e.q}}
  add(existing.documents,incoming.documents.filter(d=>!byHash.has(d.hash)).map(d=>({...d,answerId:map.get(d.answerId)||d.answerId,
    ...(Array.isArray(d.answerIds)?{answerIds:d.answerIds.map(id=>map.get(id)||id)}:{}),
    ...(Array.isArray(d.solutionIds)?{solutionIds:d.solutionIds.map(id=>map.get(id)||id)}:{})})));
  const sessions=new Map(existing.sessions.map(a=>[a.id,a]));
  for(const a of incoming.sessions){
    const prior=sessions.get(a.id);
    if(prior&&prior.doc!==map.get(a.doc))throw Error('풀이 회차 ID가 충돌해 병합을 중단했습니다.');
    if(!prior||!a.grading)continue;
    const grade=prior.grading,next=a.grading;
    if(!grade||grade.revision===next.revision||next.parents?.includes(grade.revision)){
      prior.grading=next;if(a.solvedAt)prior.solvedAt=a.solvedAt;
    }else if(!grade.parents?.includes(next.revision))throw Error('두 기기에서 같은 풀이 회차를 각각 수정했습니다. 각 기기 백업을 보관한 뒤 채점 결과를 확인하세요.');
  }
  add(existing.sessions,incoming.sessions.map(a=>({...a,doc:map.get(a.doc)})));
  add(existing.questions,incoming.questions.map(q=>({...q,id:qmap.get(q.id),doc:map.get(q.doc),...(q.solution?{solution:{...q.solution,doc:map.get(q.solution.doc)||q.solution.doc}}:{})})));
  add(existing.books,incoming.books);
  add(existing.reviews,incoming.reviews.map(r=>({...r,q:qmap.get(r.q)})));
  add(existing.events,incoming.events.map(mapEvent).filter(e=>!priorTrash.has(attemptKey(e))));
  const activeGrades=new Map(existing.sessions.filter(a=>a.grading).map(a=>[a.id,new Set(a.grading.wrong)]));
  const sheetReviews=new Map();
  for(const w of existing.worksheets||[])for(const a of w.attempts){
    const groups=new Map();
    for(const [i,r] of w.refs.entries()){
      if(!groups.has(r.doc))groups.set(r.doc,{session:a.id+'/source-'+i,wrong:new Set()});
      const wrong=a.wrong.includes(i+1);if(wrong)groups.get(r.doc).wrong.add(r.number);
      sheetReviews.set(a.id+'/q'+(i+1),wrong?'오답':a.confirmed?'정답':'');
    }
    for(const g of groups.values())activeGrades.set(g.session,g.wrong);
  }
  existing.events=existing.events.filter(e=>!activeGrades.has(e.session)||activeGrades.get(e.session).has(e.number));
  const allReviews=new Map([...existing.reviews,...incoming.reviews.map(r=>({...r,q:remapQ(r.q)}))].filter(r=>!r.worksheetAttempt||sheetReviews.get(r.id)===r.outcome).map(r=>[r.id,r]));
  existing.reviews=[...allReviews.values()];
  const batches=existing.removedMistakes??=[],known=new Set(batches.flatMap(b=>b.events.map(attemptKey)));
  for(const b of incoming.removedMistakes||[]){
    const events=b.events.map(mapEvent).filter(e=>!known.has(attemptKey(e))&&!priorActive.has(attemptKey(e)));
    if(events.length){events.forEach(e=>known.add(attemptKey(e)));const same=batches.find(x=>x.id===b.id);if(same)same.events.push(...events);else batches.push({...b,events})}
  }
  existing.examTypes=[...new Set([...existing.examTypes,...incoming.examTypes])];
  existing.inventoryMarks={...incoming.inventoryMarks,...existing.inventoryMarks};
  const purged=(incoming.purgedAttempts||[]).map(raw=>{try{const [id,q,instance]=JSON.parse(raw);return JSON.stringify([id,qmap.get(q)||q,instance])}catch{return raw}});
  return validate(reconcilePurged(existing,purged));
}
const stage='restore:blob:';
export async function cleanRestoreStage(){
  await transaction(['meta','files'],'readwrite',({meta,files},read)=>read(meta.get(activeJobKey),job=>{
    if(job)return;
    const range=IDBKeyRange.bound(stage,stage+'\uffff');
    read(meta.getAllKeys(range),keys=>{if(!keys.length)return;read(meta.get('archive'),s=>{
      const used=new Set(archiveHashes(s||initial()));
      for(const key of keys){const hash=key.slice(stage.length);if(!used.has(hash))files.delete(hash);meta.delete(key)}
    })});
  }));
}
const activeJobKey='bulk:active';
export async function restore(file,{merge=false}={}){
  return exclusive(async()=>{
    if(await get('meta',activeJobKey))throw Error('자료 가져오기 화면에서 현재 작업을 마친 후 백업을 복원하세요.');
    await cleanRestoreStage();
    const members=await openZip(file),map=new Map(members.map(e=>[e.path,e]));
    if(map.size!==members.length)throw Error('중복된 백업 경로가 있습니다.');
    const read=async key=>{if(!map.has(key))throw Error('전체 백업 파일이 아닙니다. PDF 묶음은 자료 가져오기에서 선택하세요.');return map.get(key).blob('application/octet-stream')};
    const manifest=JSON.parse(await (await read('manifest.json')).text()),meta=await read('archive.json');
    if(manifest.format!=='yu-study'||manifest.version!==1||await hash(meta)!==manifest.metadataHash)throw Error('백업 형식 또는 체크섬 오류');
    const incoming=validate(JSON.parse(await meta.text())),keys=archiveHashes(incoming),expected=new Set(manifest.files);
    const questionAssets=new Map((incoming.officialPapers||[]).map(p=>[p.contentHash,p]));
    const viewer=incoming.viewer,studyRows=verifyStudyRows(incoming.studyLog);delete incoming.viewer;delete incoming.studyLog;
    if(!Array.isArray(manifest.files)||expected.size!==keys.length||manifest.files.length!==keys.length||keys.some(k=>!expected.has(k)))throw Error('파일 목록 불일치');
    if(!confirm('PDF '+incoming.documents.length+'건과 오답 이력 '+incoming.events.length+'건을 '+(merge?'기존 자료에 병합할까요? 같은 문항의 기존 메모와 테마를 유지합니다.':'복원하여 현재 자료를 교체할까요? 현재 자료를 유지하려면 취소하고 ‘백업 병합’을 선택하세요.')))return false;
    const before=await transaction(['meta'],'readonly',({meta},read,done)=>{
      const snapshot={};read(meta.get('archive'),s=>{snapshot.archive=JSON.stringify(s||initial())});
      read(meta.get(revisionKey),revision=>{snapshot.revision=revision});done(snapshot);
    });
    try{
      for(const k of keys){
        const blob=await read('files/'+k),bytes=await blob.arrayBuffer();
        if(await digestBytes(bytes)!==k)throw Error('손상된 백업 원본');
        if(questionAssets.has(k)){
          checkQuestions(questionAssets.get(k),JSON.parse(new TextDecoder().decode(bytes)));
        }
        await transaction(['files','meta'],'readwrite',({files,meta},read)=>read(files.getKey(k),exists=>{
          if(!exists){files.add(new Blob([bytes],{type:questionAssets.has(k)?'application/json':'application/pdf'}),k);meta.put(true,stage+k)}
        }));
      }
      await transaction(['meta','files','studyLog'],'readwrite',({meta,files,studyLog},read)=>read(meta.get('archive'),raw=>{
        const current=raw||initial();
        read(meta.get(revisionKey),revision=>{if(revision!==before.revision)throw Error('복원 중 학습 기록이 변경되었습니다. 다시 시도해 주세요.')});
        if(JSON.stringify(current)!==before.archive)throw Error('복원 중 다른 창에서 자료가 바뀌었습니다. 다시 시도해 주세요.');
        const next=merge?mergeRecords(current,incoming):reconcilePurged(incoming,current.purgedAttempts);
        if(!merge){
          const keep=new Set(keys);meta.delete('library:recent');for(const d of current.documents)meta.delete('reader:'+d.id);
          for(const key of archiveHashes(current))if(!keep.has(key))files.delete(key);
          for(const d of current.documents)if(d.externalRegions)meta.delete(externalKey(d));
        }
        if(viewer){
          const byHash=new Map(next.documents.map(d=>[d.hash,d.id])),remap=new Map(incoming.documents.map(d=>[d.id,byHash.get(d.hash)]));
          for(const p of Array.isArray(viewer.positions)?viewer.positions:[]){
            const id=remap.get(p?.id);if(!id||byHash.get(p.hash)!==id||!Number.isInteger(p.page)||p.page<1||![1,1.5,2].includes(p.zoom))continue;
            const value={id,hash:p.hash,page:p.page,zoom:p.zoom,x:Math.max(0,+p.x||0),y:Math.max(0,+p.y||0),windowY:Math.max(0,+p.windowY||0)};
            if(merge)read(meta.getKey('reader:'+id),key=>{if(!key)meta.put(value,'reader:'+id)});else meta.put(value,'reader:'+id);
          }
          if(Array.isArray(viewer.recent))read(meta.get('library:recent'),previous=>{
            const rows=viewer.recent.filter(r=>remap.get(r?.id)&&typeof r.time==='string').map(r=>({id:remap.get(r.id),anchor:remap.get(r.anchor)||remap.get(r.id),time:r.time}));
            const unique=new Set();meta.put([...(merge?previous||[]:[]),...rows].sort((a,b)=>b.time.localeCompare(a.time)).filter(r=>!unique.has(r.anchor)&&unique.add(r.anchor)).slice(0,60),'library:recent');
          });
        }
        for(const k of keys)meta.delete(stage+k);
        restoreStudy(studyLog,read,next,incoming,studyRows,merge,()=>{meta.put(crypto.randomUUID(),revisionKey);meta.put(next,'archive')});
      }));
      return true;
    }finally{await cleanRestoreStage()}
  });
}
