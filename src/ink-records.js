import {validPace} from './pace-model.js';
import {inkTools,usableStroke} from './ink-model.js';

export const inkPrefix='pencil:1:';
// A deleted round may still be open in another view. Guard the first
// write to a previously blank page as well as ordinary revision checks.
export const removedInkPrefix='pencil:removed:';
export const removedInkKey=(attempt,hash)=>removedInkPrefix+encodeURIComponent(attempt)+':'+hash;
// Optional pre-reveal responses have a shorter lifetime than the answer page.
export const blindPrefix='blind:1:';
export const blindDraftKey=attempt=>blindPrefix+encodeURIComponent(attempt);
export function eraseRoundInk(meta,{id,hash}){
  const prefix=prefixOf(scopeOf(id,hash));
  meta.delete(IDBKeyRange.bound(prefix,prefix+'\uffff'));
  meta.delete(blindDraftKey(id));
  meta.put(true,removedInkKey(id,hash));
}
export const resetPrefix='topics:reset:1:';
export const practicePrefix='topics:practice:1:';
export const drillPrefix=practicePrefix+'drill:';
export const draftStorageKey=d=>d.origin?drillPrefix+d.token:practicePrefix+d.subject;
export const scopeOf=(attempt,hash,number=0)=>({attempt,hash,number});
export const prefixOf=s=>inkPrefix+encodeURIComponent(s.attempt)+':'+s.hash+':'+s.number+':';
export const keyOf=s=>prefixOf(s)+s.page;
const token=s=>typeof s==='string'&&!!s&&s.length<512&&!/[\x00-\x1f]/.test(s);
const between=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const validPencil=m=>(m.pencil===undefined||typeof m.pencil==='boolean')&&(m.blue===undefined||typeof m.blue==='boolean');
const tuple=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const stamp=s=>typeof s==='string'&&s.length<=40&&Number.isFinite(Date.parse(s));

export function validPicks(marks,limit=300,offset=1){
  return tuple(marks)&&Object.entries(marks).every(([n,m])=>String(+n)===n&&between(+n,offset,limit-1+offset)&&
    tuple(m)&&validPencil(m)&&between(m.choice??0,0,5)&&(m.doubt===undefined||typeof m.doubt==='boolean'));
}
export function practiceInkSource(sheet,attempt,n){
  const topic=!attempt?.board&&!attempt?.boardPicks&&attempt?.id&&
    sheet?.topicPicks?.attempt===attempt.id&&sheet.practiceRunId;
  const m=topic?sheet.topicPicks.rows[n-1]:attempt?.boardPicks?.[n];
  if(!m)return;
  const wrong=!!attempt.wrong?.includes(n),flagged=!!attempt.uncertain?.includes(n);
  const edited=attempt.details?.[n]?.choice;
  // Clearing the last choice without a reason removes its detail row. The
  // grading view also supplies {} for older rounds that never had details.
  let cleared=false;
  if(edited===undefined&&m.choice>0&&attempt.revision&&(wrong||flagged||m.doubt)){
    const saved=sheet?.attempts?.find(a=>a.id===attempt.id&&a.revision===attempt.revision&&
      a.gradedSubject===attempt.gradedSubject);
    cleared=!!(saved?.details&&!saved.details[n]&&Array.isArray(saved.parents)&&
      saved.parents.some(id=>token(id)&&id!==saved.revision)&&
      (saved.wrong?.includes(n)||saved.uncertain?.includes(n)||m.doubt));
  }
  // Match workbook-board results. Never transfer the old key, colour or
  // doubt to a different choice. A real omission still matches its own zero.
  const same=!cleared&&!!m.keys?.length&&(edited===undefined||edited===m.choice)&&wrong===!m.keys.includes(m.choice);
  const doubt=flagged||!!(same&&wrong&&m.doubt);
  if(!topic&&same)return {mark:{...m,wrong,doubt}};
  const mark={choice:edited??(same?m.choice:0),keys:same?m.keys:[],wrong,doubt,
    ...(same&&m.choice&&m.blue?{blue:true}:{}),...(m.pencil?{pencil:true}:{})};
  return topic?{topic,mark}:{mark};
}
export function validTopicPicks(sheet){
  const snaps=sheet.topicPicks;
  if(snaps===undefined)return true;
  const choice=k=>between(k,1,5);
  return !!sheet.topicPractice&&token(sheet.practiceRunId)&&token(snaps?.attempt)&&
    Array.isArray(snaps.rows)&&snaps.rows.length===sheet.refs.length&&snaps.rows.every(m=>
      (m?.omitted===true?m.choice===0:choice(m?.choice))&&validPencil(m)&&typeof m.doubt==='boolean'&&Array.isArray(m.keys)&&m.keys.length>0&&
      m.keys.length<=5&&m.keys.every(choice));
}
// Each sparse entry addresses a native PencilKit stroke. Flattened vector
// segments may split a single masked stroke into several pieces.
export function validInkStack(entries,archive){
  if(entries===undefined)return true;
  if(!archive||!Array.isArray(entries)||entries.length>30000)return false;
  let last=-1;
  for(const entry of entries){
    if(!Array.isArray(entry)||entry.length!==3||!between(entry[0],last+1,29999)||
       !between(entry[1],0,2147483647)||!between(entry[2],-1,1))return false;
    last=entry[0];
  }
  return true;
}
// The brush table follows native strokes, not one row per visible segment.
// A marker can leave narrower side bands after a partial erasure.
// The old experimental wrapper is never a raw PencilKit archive. Match
// the first eight bytes even when followed by more data in the last quartet.
const wrapped=pk=>typeof pk==='string'&&/^AFlTTUFTS\/[89+/]/.test(pk);
export const needsBrushCheck=r=>r.inkBrush!==undefined||r.inkMask!==undefined||wrapped(r.pencilKit);
// A version selector only. Authorization still needs a verified binding.
export const isResidue=r=>r?.inkBrush?.v===3;
const maskLimit=4*Math.ceil((24+64*(9+128*5)+16384*17+64)/3);
const base64=s=>typeof s==='string'&&s.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(s);
function validBrush({page,pencilKit,projection,strokes,inkStack,inkBrush:b,inkMask}){
  if(!tuple(b)||Object.keys(b).length!==3||![1,2,3].includes(b.v))return false;
  if(b.v===2||b.v===3&&inkMask!==undefined){
    if(typeof inkMask!=='string'||inkMask.length>maskLimit||!base64(inkMask)||!wrapped(inkMask))return false;
  }else if(inkMask!==undefined)return false;
  if(!between(page,1,100000)||projection!==2||typeof pencilKit!=='string'||!pencilKit||
     pencilKit.length+(inkMask?.length||0)>48*1024*1024||wrapped(pencilKit)||!base64(pencilKit)||
     typeof b.sha256!=='string'||!/^[0-9a-f]{64}$/.test(b.sha256)||
     !Array.isArray(b.rows)||!between(b.rows.length,1,30000)||!Array.isArray(strokes)||
     (b.v===3?strokes.length!==0:!between(strokes.length,1,30000))||
     !validInkStack(inkStack,pencilKit)||inkStack?.at(-1)?.[0]>=b.rows.length)return false;
  let i=0;
  for(const r of b.rows){
    if(!Array.isArray(r)||r.length!==3||!between(r[0],0,3)||!between(r[1],1,1e9)||!between(r[2],0,strokes.length-i))return false;
    for(let n=0;n<r[2];n++){
      const s=strokes[i++];
      if(!usableStroke(s)||(s.tool==='yellow')!==(r[0]===3))return false;
      const {min,max}=inkTools[s.tool],width=Math.max(min,Math.min(max,r[1]/1000));
      // Use the same paper-space tolerance as the native readback.
      if(r[0]!==3&&Math.abs(s.width-width)>.05)return false;
    }
  }
  return i===strokes.length;
}
const invalidBrush=()=>Error('필기 원본과 펜 정보가 일치하지 않아요. 원본을 확인해 주세요.');
// After validRecord, only immutable, checked tables can reach a store update.
// No digest work inside a live IndexedDB transaction.
const verified=new WeakMap();
const tagText=tags=>JSON.stringify(tags===undefined?[]:tags);
export function requireBrush(row){
  if(!needsBrushCheck(row))return;
  const saved=verified.get(row.inkBrush);
  if(!saved||saved.pk!==row.pencilKit||saved.mask!==row.inkMask)throw invalidBrush();
  if(isResidue(row)){
    if(saved.page!==row.page||row.projection!==2||!Array.isArray(row.strokes)||row.strokes.length)throw invalidBrush();
    // The verified array and each tag are frozen. Only a replacement needs a comparison.
    if(row.inkStack!==saved.stack&&(!validInkStack(row.inkStack,row.pencilKit)||
       tagText(row.inkStack)!==tagText(saved.stack)))throw invalidBrush();
  }
}
const byteLength=s=>s.length/4*3-(s.endsWith('==')?2:s.endsWith('=')?1:0);
function decode(s,bytes){
  // Check padding bits on both paths. Older WebViews decode in bounded chunks.
  if(btoa(atob(s.slice(-4)))!==s.slice(-4))throw invalidBrush();
  if(bytes.setFromBase64){
    const result=bytes.setFromBase64(s);
    if(result.read!==s.length||result.written!==bytes.length)throw invalidBrush();
  }else{
    for(let i=0;i<s.length;i+=65536){
      const raw=atob(s.slice(i,i+65536));
      for(let j=0;j<raw.length;j++)bytes[i/4*3+j]=raw.charCodeAt(j);
    }
  }
}
// Same big-endian framing and shared point budget as InkMaskEnvelope.
// Keep exact shape slices only while checking one page or a late append.
function readMask({inkMask,inkBrush,pencilKit}){
  const bytes=new Uint8Array(byteLength(inkMask));
  decode(inkMask,bytes);
  const end=bytes.length-64,count=inkBrush.rows.length,entries=new Map();
  if(end<=24)throw invalidBrush();
  const view=new DataView(bytes.buffer,0,end);
  let at=8,budget=16384,last=-1;
  function read(size,lo,hi){
    if(at+size>end)throw invalidBrush();
    const value=size===1?view.getUint8(at):view.getUint32(at);
    if(!between(value,lo,hi))throw invalidBrush();
    at+=size;
    return value;
  }
  const length=byteLength(pencilKit);
  read(4,1,1);read(4,length,length);read(4,count,count);
  const n=read(4,1,Math.min(64,count));
  for(let i=0;i<n;i++){
    last=read(4,last+1,count-1);
    const start=at;
    read(1,0,1);
    const rings=read(4,1,128);
    for(let j=0;j<rings;j++){
      const implicit=read(1,0,1),edges=read(4,2,budget);
      for(let k=0;k<edges;k++){
        const points=read(1,1,implicit&&k===edges-1?1:3);
        if(points>budget||at+points*16>end)throw invalidBrush();
        budget-=points;
        for(let t=0;t<2*points;t++,at+=8)if(!Number.isFinite(Math.fround(view.getFloat64(at))))throw invalidBrush();
      }
    }
    entries.set(last,bytes.subarray(start,at));
  }
  if(at!==end)throw invalidBrush();
  return {bytes,entries};
}
// A late tail can shift an existing stroke's index, never change its shape.
export function keepsMasks(before,row,index){
  if(before.inkMask===undefined&&row.inkMask===undefined)return true;
  requireBrush(before);requireBrush(row);
  const next=row.inkMask===undefined?new Map():readMask(row).entries;
  next.delete(index);
  if(before.inkMask===undefined)return !next.size;
  const prior=readMask(before).entries;
  if(next.size!==prior.size)return false;
  for(const [i,bytes] of prior){
    const other=next.get(i>=index?i+1:i);
    if(other?.length!==bytes.length||!bytes.every((v,j)=>v===other[j]))return false;
  }
  return true;
}
async function digest(data){
  const bytes=await crypto.subtle.digest('SHA-256',data);
  return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export async function verifyBrush(row){
  if(!needsBrushCheck(row))return;
  if(!validBrush(row))throw invalidBrush();
  const {inkBrush:b,pencilKit:pk,inkMask,inkStack,page}=row;
  for(const r of b.rows)Object.freeze(r);
  Object.freeze(b.rows);Object.freeze(b);
  // v3 signs the existing v1/v2 digest and the exact, ordered native tags.
  // With no portable lines the per-row bound above also requires every count to be zero.
  const tags=b.v===3?tagText(inkStack):undefined;
  if(b.v===3){
    Object.freeze(row.strokes);
    if(inkStack){
      for(const entry of inkStack)Object.freeze(entry);
      Object.freeze(inkStack);
    }
  }
  const mask=inkMask!==undefined?readMask(row).bytes:undefined;
  const encoder=new TextEncoder(),rows=JSON.stringify(b.rows),length=byteLength(pk);
  const v1=encoder.encode('inkBrush-v1\n'+rows+'\n');
  const prefix=mask?encoder.encode('inkBrush-v2\n'+rows+'\n'+length+'\n'):v1;
  const data=new Uint8Array(prefix.length+length+(mask?.length||0));
  // Decode the PK once. Reuse the same buffer for the inner seal and v2.
  const start=v1.length+(mask?24:0);
  decode(pk,data.subarray(start,start+length));
  if(mask){
    data.set(v1);data.set(mask.subarray(0,24),v1.length);
    data.set(mask.subarray(24,-64),start+length);
    const seal=await digest(data.subarray(0,v1.length+length+mask.length-64));
    if(!mask.subarray(-64).every((c,i)=>c===seal.charCodeAt(i)))throw invalidBrush();
    data.copyWithin(prefix.length,start,start+length);
    data.set(mask,prefix.length+length);
  }
  data.set(prefix);
  const inner=await digest(data);
  const expected=b.v===3?await digest(encoder.encode('inkResidue-v3\n'+inner+'\n'+tags)):inner;
  if(expected!==b.sha256||row.inkBrush!==b||row.pencilKit!==pk||row.inkMask!==inkMask)throw invalidBrush();
  if(b.v===3&&(row.inkStack!==inkStack||row.page!==page||row.projection!==2||
     !Array.isArray(row.strokes)||row.strokes.length))throw invalidBrush();
  verified.set(b,b.v===3?{pk,mask:inkMask,page,stack:inkStack}:{pk,mask:inkMask});
}
export async function verifyBrushPages(rows){
  for(const row of rows||[])if(needsBrushCheck(row)){
    await verifyBrush(row);
    if(isResidue(row))Object.freeze(row);
  }
}
export function validRecord(row){
  if(!row||!token(row.attempt)||typeof row.hash!=='string'||!/^[a-f0-9]{64}$/.test(row.hash)||
    !between(row.number,0,300)||!between(row.page,0,100000)||!token(row.revision)||!stamp(row.updated)||
    !Array.isArray(row.parents)||row.parents.length>128||!row.parents.every(token))return false;
  if(needsBrushCheck(row))return validBrush(row);
  if(row.page)return validInkStack(row.inkStack,row.pencilKit)&&(row.pencilKit===undefined||typeof row.pencilKit==='string'&&row.pencilKit.length<=48*1024*1024&&/^[A-Za-z0-9+/]*={0,2}$/.test(row.pencilKit))&&Array.isArray(row.strokes)&&row.strokes.length<=30000&&row.strokes.every(usableStroke);
  if(row.inkStack!==undefined||row.number||!validPicks(row.marks)||!between(row.count,1,300)||!validPace(row.pace,row.count))return false;
  if(row.manual!==undefined&&(!row.grade||!Array.isArray(row.manual)||!row.manual.length||
    row.manual.length>row.count||new Set(row.manual).size!==row.manual.length||
    !row.manual.every(n=>between(n,1,row.count)&&row.keys?.[n]?.length)))return false;
  return Object.keys(row.marks).every(n=>+n<=row.count)&&(!row.grade||
    token(row.grade)&&tuple(row.keys)&&Object.entries(row.keys).every(([n,v])=>between(+n,1,row.count)&&
      Array.isArray(v)&&v.length>0&&v.length<=5&&v.every(k=>between(k,1,5))));
}
const practiceSubjects=['행정학','행정법'];
const validSubject=s=>practiceSubjects.includes(s);
export function checkPencilBackup(pencil){
  const fail=()=>{throw Error('필기 또는 답안의 백업 형식을 확인해 주세요.')};
  if(pencil===undefined)return;
  if(!pencil||!Array.isArray(pencil.rows)||!Array.isArray(pencil.resets)||!Array.isArray(pencil.drafts))fail();
  const keys=new Set();
  for(const r of pencil.rows){
    if(!validRecord(r)||keys.has(keyOf(r)))fail();
    keys.add(keyOf(r));
  }
  const boundary=r=>tuple(r)&&between(r.at,0,8640000000000000)&&
    (r.rows===undefined||tuple(r.rows)&&Object.entries(r.rows).every(([key,n])=>token(key)&&between(n,0,8640000000000000)));
  for(const r of pencil.resets){
    if(!validSubject(r?.subject)||!boundary(r)||!stamp(r.updated)||!token(r.revision)||r.previous!==undefined&&!boundary(r.previous))fail();
  }
  const drafts=new Set();
  for(const d of pencil.drafts){
    const valid=d?.origin===undefined?validSubject(d?.subject):['next','diagnosis'].includes(d.origin)&&['국어','영어','행정학','행정법'].includes(d.subject);
    if(!valid||drafts.has(draftStorageKey(d))||!token(d.token)||!token(d.revision)||!Array.isArray(d.refs)||!d.refs.length||
      d.refs.length>20000||!validPace(d.pace,d.refs.length)||!between(d.position,0,d.refs.length-1)||!validPicks(d.marks,d.refs.length,0)||
      !d.refs.every(r=>token(r?.key)&&token(r.stable)&&typeof r.content==='string'&&typeof r.answers==='string'&&[4,5].includes(r.size)))fail();
    drafts.add(draftStorageKey(d));
  }
}
function existingScopes(archive,drafts){
  const docs=new Map(archive.documents.map(d=>[d.id,d.hash]));
  const sheets=new Set([...(archive.worksheets||[]).map(w=>w.practiceRunId),...drafts.map(d=>d.token)].filter(Boolean));
  const attempts=new Map(archive.sessions.map(s=>[s.id,docs.get(s.doc)]));
  for(const sheet of archive.worksheets||[])for(const a of sheet.attempts||[]){
    if((a.board||sheet.inkPaper)&&!attempts.has(a.id))attempts.set(a.id,sheet.inkPaper?.hash||sheet.hash);
  }
  return row=>row.number?sheets.has(row.attempt):attempts.get(row.attempt)===row.hash;
}

// Take the same transaction snapshot as the scores. Filter permanently
// removed sessions, not just archived ones. Unfinished topic runs belong to
// their own fresh tokens, never to the original paper's current session.
export function snapshotPencil(meta,read,snapshot){
  const pencil={};
  for(const [part,prefix] of [['rows',inkPrefix],['resets',resetPrefix],['drafts',practicePrefix]]){
    read(meta.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff')),rows=>{pencil[part]=rows});
  }
  snapshot.pencil=pencil;
}
export function packPencil(archive,pencil){
  if(!pencil.rows.length&&!pencil.resets.length&&!pencil.drafts.length)return;
  pencil.rows=pencil.rows.filter(existingScopes(archive,pencil.drafts));
  return pencil;
}
export function clearPencil(meta){
  for(const prefix of [inkPrefix,removedInkPrefix,resetPrefix,practicePrefix,blindPrefix])
    meta.delete(IDBKeyRange.bound(prefix,prefix+'\uffff'));
}
// Group IDs are page-local. Use the first tagged native stroke as the
// group's identity; vector segments can split and are not tag indices.
function stackSignature(entries=[]){
  const groups=new Map(),tags=[];
  for(const [index,group,layer] of entries){
    if(!group&&!layer)continue;
    if(group&&!groups.has(group))groups.set(group,index+1);
    tags.push([index,group?groups.get(group):0,layer]);
  }
  return JSON.stringify(tags);
}
const draftConflict=()=>Error('이어 풀기 기록이 달라 병합을 중단했어요. 양쪽 백업을 보관해 주세요.');

// Revision and cursor changes alone don't change who owns an answer. Drafts
// have no parent chain, so never infer a winner from a different revision.
function samePractice(a,b){
  const picks=(x,y)=>(x.choice??0)===(y.choice??0)&&!!x.doubt===!!y.doubt;
  const rows=(x,y,test)=>Object.keys(x).length===Object.keys(y).length&&
    Object.entries(x).every(([k,v])=>Object.hasOwn(y,k)&&test(v,y[k]));
  return a.subject===b.subject&&a.origin===b.origin&&
    a.refs.length===b.refs.length&&a.refs.every((x,i)=>{
      const y=b.refs[i];
      return x.key===y.key&&x.stable===y.stable&&x.content===y.content&&x.answers===y.answers&&x.size===y.size;
    })&&rows(a.marks,b.marks,(x,y)=>picks(x,y)&&!!x.blue===!!y.blue&&!!x.pencil===!!y.pencil)&&
    a.pace?.seconds===b.pace?.seconds&&rows(a.pace?.items||{},b.pace?.items||{},(x,y)=>
      picks(x,y)&&x.seconds===y.seconds&&x.quality===y.quality&&!!x.assisted===!!y.assisted);
}

function mergePractice(meta,read,next,pencil,remap,priorSheets){
  const drafts=pencil?.drafts||[];
  if(!drafts.length&&!priorSheets)return;
  const sheets=new Map(),adopted=new Map();
  for(const sheet of next.worksheets||[]){
    const token=sheet.practiceRunId;
    if(!token)continue;
    sheets.set(token,sheet);
    if(priorSheets&&!priorSheets.has(sheet.id))adopted.set(token,sheet);
  }
  if(!drafts.length&&!adopted.size)return;
  const pages=new Map();
  for(const row of pencil?.rows||[])if(row.number){
    if(!pages.has(row.attempt))pages.set(row.attempt,[]);
    pages.get(row.attempt).push(row);
  }
  // A finished run supersedes its draft. A token alone cannot transfer ink
  // to a different source question, even if the worksheet number matches.
  let docs,papers;
  function checkSheet(sheet,draft,ink,mapping){
    docs??=new Map(next.documents.map(d=>[d.id,d]));
    const refs=new Map(),sources=new Set();
    for(const {doc,number} of sheet.refs){
      const d=docs.get(doc);
      if(!d||d.subject!==draft.subject)continue;
      refs.set(doc+'#'+number,d);
      if(d.officialPaperId)refs.set(d.officialPaperId+'#'+number,d);
      sources.add(d.hash+'#'+number);
    }
    for(const row of ink)if(!sources.has(row.hash+'#'+row.number))throw draftConflict();
    // Marks are zero-based, clock samples are one-based. Unanswered items
    // without any activity may legitimately be absent from a partial grade.
    const active=new Set(Object.keys(draft.marks).map(Number));
    for(const n of Object.keys(draft.pace?.items||{}))active.add(Number(n)-1);
    for(const i of active){
      const {key,stable,content}=draft.refs[i],at=key.lastIndexOf('#');
      const id=at>0&&mapping?.get(key.slice(0,at));
      const doc=refs.get(id?id+key.slice(at):key)||refs.get(stable);
      if(!doc)throw draftConflict();
      if(content&&content!==doc.hash){
        papers??=new Map((next.officialPapers||[]).map(p=>[p.id,p]));
        const paper=papers.get(doc.officialPaperId||stable.slice(0,stable.lastIndexOf('#')));
        if(paper?.contentHash!==content||(!doc.officialPaperId&&paper.pdfHash!==doc.hash))throw draftConflict();
      }
    }
  }
  // Check both key families without loading unrelated drills or their ink.
  const owners=new Map(),pending=new Map(),keys=new Set(practiceSubjects.map(s=>practicePrefix+s));
  for(const token of adopted.keys())keys.add(drillPrefix+token);
  for(const draft of drafts){
    if(owners.has(draft.token))throw draftConflict();
    const key=draftStorageKey(draft),sheet=sheets.get(draft.token),ink=pages.get(draft.token)||[];
    owners.set(draft.token,key);
    keys.add(drillPrefix+draft.token);
    if(sheet){checkSheet(sheet,draft,ink,remap);continue}
    pending.set(key,draft);
  }
  for(const key of keys)read(meta.get(key),old=>{
    if(old&&owners.has(old.token)&&owners.get(old.token)!==key)throw draftConflict();
    if(old&&adopted.has(old.token)){
      // A new sheet hides an existing draft even in a ZIP without pencil.
      // Read only keys for this token. Local refs already use local IDs.
      const prefix=inkPrefix+encodeURIComponent(old.token)+':';
      read(meta.getAllKeys(IDBKeyRange.bound(prefix,prefix+'\uffff')),stored=>{
        const ink=[...(pages.get(old.token)||[])];
        for(const k of stored){
          const [hash,number]=k.slice(prefix.length).split(':');
          if(+number)ink.push({hash,number:+number});
        }
        checkSheet(adopted.get(old.token),old,ink);
      });
    }
    const draft=pending.get(key);
    if(!draft)return;
    if(!old){meta.put(draft,key);return}
    // Keeping the local draft must not strand the incoming rows. The
    // surrounding archive transaction rolls back all other writes too.
    if(old.token===draft.token){
      if(!samePractice(old,draft))throw draftConflict();
    }else if(pages.has(draft.token)||Object.keys(draft.marks).length||draft.pace)throw draftConflict();
  });
}
export function restorePencil(meta,read,next,pencil,merge,remap,priorSheets){
  if(merge)mergePractice(meta,read,next,pencil,remap,priorSheets);
  else clearPencil(meta);
  if(!pencil)return;
  const exists=existingScopes(next,pencil.drafts);
  for(const row of pencil.rows){
    requireBrush(row);
    if(!exists(row))continue;
    const key=keyOf(row);
    if(!merge)meta.put(row,key);
    else read(meta.get(key),old=>{
      const bound=old&&(old.inkBrush!==undefined||row.inkBrush!==undefined);
      const changed=()=>Error('같은 회차의 펜 정보가 달라 병합을 중단했어요. 양쪽 백업을 보관해 주세요.');
      const equalRevision=old?.revision===row.revision;
      if(old&&needsBrushCheck(old)&&!validBrush(old))throw changed();
      if(old&&isResidue(row)&&old.pencilKit&&!old.strokes?.length&&!old.inkBrush)throw changed();
      if(old&&isResidue(row)&&isResidue(old)&&old.pencilKit===row.pencilKit&&
         tagText(old.inkStack)!==tagText(row.inkStack))throw changed();
      if(!old||!equalRevision&&row.parents.includes(old.revision)){
        if(old?.inkBrush&&!row.inkBrush&&(row.pencilKit||row.strokes.length))throw changed();
        if(old?.inkBrush&&old.pencilKit===row.pencilKit&&
          (old.inkBrush.sha256!==row.inkBrush?.sha256||old.inkMask!==row.inkMask))throw changed();
        meta.put(row,key);
      }else if(equalRevision?bound:!old.parents.includes(row.revision)){
        if(bound&&(row.pencilKit!==old.pencilKit||old.inkMask!==row.inkMask||old.inkBrush?.sha256!==row.inkBrush?.sha256||
          JSON.stringify(row.inkBrush?.rows)!==JSON.stringify(old.inkBrush?.rows)))throw changed();
        // Never combine conflicting answers or resurrect an erased stroke.
        if(JSON.stringify(row.strokes??row.marks)!==JSON.stringify(old.strokes??old.marks))
          throw Error('같은 회차를 두 기기에서 다르게 필기했어요. 양쪽 백업을 보관한 뒤 사용할 백업으로 복원해 주세요.');
        if(row.page&&stackSignature(row.inkStack)!==stackSignature(old.inkStack))
          throw Error('같은 회차의 필기 그룹이나 레이어가 달라 병합을 중단했어요. 양쪽 백업을 보관해 주세요.');
      }
    });
  }
  for(const r of pencil.resets){
    const key=resetPrefix+r.subject;
    if(!merge)meta.put(r,key);
    else read(meta.get(key),v=>{if(!v||Date.parse(v.updated)<Date.parse(r.updated))meta.put(r,key)});
  }
  if(!merge)for(const row of pencil.drafts){
    if(next.worksheets?.some(w=>w.practiceRunId===row.token))continue;
    meta.put(row,draftStorageKey(row));
  }
}
