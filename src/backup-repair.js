import {digestBytes,transaction} from './db.js';
import {archiveHashes,checkQuestions} from './official-model.js';

// Existing files must remain readable until the archive commit. Keep repair
// candidates out of files, inventory and the cleanup for *new* files.
const repairPrefix='restore:repair:';
const groupLimit=6*1024*1024;
export function clearRepairs(meta){
  meta.delete(IDBKeyRange.bound(repairPrefix,repairPrefix+'\uffff'));
}
const changed=()=>Error('복원 중 기기의 원본이 바뀌었습니다. 다시 시도해 주세요.');

export async function prepareFiles({keys,supplied,map,fetchMissing,used,stage,questionAssets,evidenceAssets,onProgress,batchSize}){
  const repairs=new Map(),prefix=repairPrefix+crypto.randomUUID()+':';
  function questions(k,bytes){
    if(questionAssets.has(k))checkQuestions(questionAssets.get(k),JSON.parse(new TextDecoder().decode(bytes)));
  }
  async function localMatches(k,file,entry){
    if(file===undefined)return false;
    if(!(file instanceof Blob))throw Error('기기의 원본 파일 형식을 확인할 수 없어 복원을 중단했습니다.');
    // A different length cannot match the verified ZIP member. Never
    // allocate a buffer for an arbitrarily large, damaged local value.
    if(entry&&entry.size!==file.size)return false;
    if(file.size>512*1024*1024)throw Error('기기의 원본이 파일 확인 한도를 초과했습니다.');
    const bytes=await file.arrayBuffer();
    if(await digestBytes(bytes)!==k)return false;
    if(!entry)questions(k,bytes);
    return true;
  }
  async function inspect(k,file){
    const entry=supplied.has(k)?map.get('files/'+k):undefined;
    const matches=await localMatches(k,file,entry);
    if(!entry&&matches)return;
    if(!entry&&!fetchMissing)throw Error('기기의 원본이 손상되었거나 없습니다. 원본이 포함된 전체 백업으로 다시 시도하세요.');
    // Check every supplied member, even in a delta that overlaps this device.
    const source=entry?await entry.blob('application/octet-stream'):await fetchMissing(k);
    if(!(source instanceof Blob)||source.size>512*1024*1024)throw Error('백업 원본 파일을 확인할 수 없습니다.');
    const bytes=await source.arrayBuffer();
    if(await digestBytes(bytes)!==k)throw Error('손상된 백업 원본');
    questions(k,bytes);
    if(matches)return;
    const type=questionAssets.has(k)?'application/json':evidenceAssets.has(k)?'application/octet-stream':'application/pdf';
    return [k,bytes,type];
  }

  let index=0;
  while(index<keys.length){
    let bytes=0;
    const group=[];
    while(index<keys.length&&group.length<batchSize){
      const k=keys[index],n=map.get('files/'+k)?.size||0;
      if(group.length&&bytes+n>groupLimit)break;
      bytes+=n;group.push(k);index++;
    }
    const current=await transaction(['files'],'readonly',({files},read,done)=>{
      const local=new Map();
      for(const k of group)read(files.get(k),value=>local.set(k,value));
      done(local);
    });
    const writes=(await Promise.all(group.map(k=>inspect(k,current.get(k))))).filter(Boolean);
    if(writes.length)await transaction(['files','meta'],'readwrite',({files,meta},read)=>{
      for(const [k,bytes,type] of writes){
        const file=current.get(k);
        if(file!==undefined||used.has(k)){
          const slot=prefix+k+':',size=bytes.byteLength;
          repairs.set(k,{slot,size,type,oldSize:file?.size,oldType:file?.type});
          // A Blob copied between IDB stores in WebKit can lose its backing
          // file when the staging key is removed. Stage independent bytes.
          function stagePart(offset){
            const end=Math.min(offset+groupLimit,size);
            const write=meta.add(size<=groupLimit?bytes:bytes.slice(offset,end),slot+offset);
            if(end<size)read(write,()=>stagePart(end));
          }
          stagePart(0);
        }else {files.add(new Blob([bytes],{type}),k);meta.put(true,stage+k)}
      }
    });
    onProgress(index,keys.length);
  }
  return repairs;
}

// Run only within the final archive transaction. No WebCrypto or external
// awaits here. Chain IDB requests so large replacement Blobs are not retained.
export function commitRepairs(repairs,next,meta,files,read){
  if(!repairs.size)return;
  const kept=new Set(archiveHashes(next)),pending=repairs.entries();
  function advance(){
    for(const [k,r] of pending){
      if(!kept.has(k))continue;
      read(files.get(k),live=>{
        if(r.oldSize===undefined?live!==undefined:
           !(live instanceof Blob)||live.size!==r.oldSize||live.type!==r.oldType)throw changed();
        const parts=[];
        function take(offset){
          read(meta.get(r.slot+offset),bytes=>{
            if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==Math.min(groupLimit,r.size-offset))throw changed();
            parts.push(new Blob([bytes]));
            const end=offset+bytes.byteLength;
            if(end<r.size)return take(end);
            const blob=new Blob(parts,{type:r.type});
            read(r.oldSize===undefined?files.add(blob,k):files.put(blob,k),advance);
          });
        }
        take(0);
      });
      return;
    }
    clearRepairs(meta);
  }
  advance();
}
