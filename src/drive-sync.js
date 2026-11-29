import {get,hash,putMeta} from './db.js';
import {restore,transferPackage} from './backup.js';
import {projectId} from './project-context.js';
const stateKey='drive:sync-state';
export async function syncDrive(api,account,onProgress=()=>{},choices=null){
 return navigator.locks.request('yu-drive:'+projectId,{ifAvailable:true},async lock=>{
  if(!lock)throw Error('다른 창에서 현재 프로젝트를 동기화하고 있습니다.');
  const record=await get('meta',stateKey),seen=new Set(record?.account===account?record.seen:[]);
  const list=await api.list(),assets=new Map(),snapshots=new Map();
  for(const row of list)(row.kind==='asset'?assets:snapshots).set(row.key,row.id);
  const received=[...snapshots].filter(([key])=>!seen.has(key));
  let downloaded=0,uploaded=0,merged=0;
  for(const [key,id] of received){
    onProgress('다른 기기의 기록 병합 · '+(merged+1)+' / '+received.length);
    const blob=await api.get(id);
    await restore(blob,{merge:true,interactive:false,expectedMetadata:key,choices,fetchMissing:async k=>{
      if(!assets.has(k))throw Error('Drive 원본이 누락되었습니다. 원본이 있는 기기에서 먼저 동기화하세요.');
      const file=await api.get(assets.get(k));downloaded++;return file;
    }});
    merged++;seen.add(key);await putMeta(stateKey,{account,seen:[...seen],last:record?.last||null});
  }
  const {manifest,blob}=await transferPackage({recordsOnly:true});
  const missing=manifest.files.filter(k=>!assets.has(k));
  for(const [index,k] of missing.entries()){
    onProgress('새 원본 전송 · '+(index+1)+' / '+missing.length);
    const file=await get('files',k);if(!file||await hash(file)!==k)throw Error('원본 체크섬이 일치하지 않아 동기화를 중단했습니다.');
    await api.put('asset',k,file);uploaded++;
  }
  if(!snapshots.has(manifest.metadataHash)){
    onProgress('학습 기록 저장 중');await api.put('snapshot',manifest.metadataHash,blob);
  }
  seen.add(manifest.metadataHash);const last=new Date().toISOString();
  await putMeta(stateKey,{account,seen:[...seen],last});return {merged,downloaded,uploaded,last};
 });
}
