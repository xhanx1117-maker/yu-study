import {change,get,state,transaction} from './db.js';
import {classify} from './model.js';
import {resourcesFor} from './resource-store.js';
import {materialIndex} from './materials.js';
import {bankQuestions} from './official-bank.js';
import {collectionIndex} from './collection-model.js';

export const fileKeys=()=>transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done));
export async function loadCollection(s,subject,signal,progress,catalog,session=false){
  const [resources,keys]=await Promise.all([resourcesFor(s),fileKeys()]);
  const readRegions=d=>d.externalRegions||Object.keys(d.detected||{}).length<d.count?get('meta','auto-regions:'+d.id+':'+d.hash):null;
  return collectionIndex(s,subject,{resources,files:new Set(keys),readBank:bankQuestions,readRegions,
    links:materialIndex(s.documents.filter(d=>!d.deleted)),catalog,signal,progress,session});
}
export async function printVolume(plan,volume,range,signal,status,onStored,themeMap){
  const s=await state(),docs=new Map(s.documents.map(d=>[d.id,d])),papers=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  const items=plan.refs.slice(range.start,range.end).map(ref=>{
    const d=docs.get(ref.doc),p=papers.get(ref.paper);
    if(ref.doc&&(!d||d.deleted)||!d&&!p)throw Error('구성에 들어 있는 원본을 찾을 수 없습니다. 자료실 또는 휴지통을 확인하세요.');
    return {docId:d?.id,p:p||d,number:ref.number,themeIds:themeMap?.get(ref.paper?ref.paper+'-Q'+ref.number:ref.doc+'#'+ref.number)};
  });
  const {printable}=await import('./mock-ui.js');
  const kind=plan.mode==='mock'?'기출 재구성 모의고사':'테마별 기출 모음';
  const title=plan.title+(plan.title.includes(kind)?'':' · '+kind)+(plan.refs.length>plan.volume?' · '+volume+'권':'');
  await printable(items,()=>!signal.aborted&&status.isConnected,status,title,{signal,preserveSources:true,reconstructed:plan.mode==='mock',origin:{planId:plan.id,volumeNumber:volume},onStored});
}

export function classificationAdapter(getPage){
  const refs=new Map();
  function reviewRows(){
    const page=getPage();refs.clear();
    return page.map(r=>{
      refs.set(r.id,r);
      return {question:{id:r.id,theme:null,number:r.number,text:r.text,status:'분류 검토'},doc:{subject:r.subject,year:r.years.examYear,exam:r.exam},count:0};
    });
  }
  function validateResults(s,data){
    if(!refs.size)reviewRows();
    const rows=[...refs.values()];
    return classify({...s,documents:rows.map(r=>({id:r.id,subject:r.subject})),questions:rows.map(r=>({id:r.id,doc:r.id}))},data);
  }
  async function applyResults(results){
    await change(s=>{
      validateResults(s,{version:1,results});
      const docs=new Map(s.documents.filter(d=>!d.deleted).map(d=>[d.id,d])),papers=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
      const questions=new Map(s.questions.map(q=>[q.id,q])),tags=new Map((s.bankTags||[]).map(t=>[t.id,t]));
      for(const answer of results){
        const r=refs.get(answer.questionId),d=docs.get(r.doc?.id),p=papers.get(r.paper?.id),tag=tags.get(r.id);
        if(!d&&!p||p&&p.contentHash!==r.paper.contentHash||d&&d.hash!==r.doc.hash)throw Error('원본이 변경되었습니다. 결과를 다시 확인하세요.');
        const q=d&&questions.get(d.id+'#'+r.number);
        if(r.sourceIds.some(id=>{const prior=questions.get(id)||tags.get(id);return prior?.theme||prior?.secondary?.length}))throw Error('이미 확정한 테마가 있습니다. 현재 분류를 다시 확인하세요.');
        if(!answer.primaryThemeId&&!answer.secondaryThemeIds.length)continue;
        if(d){
          const next=q||{id:d.id+'#'+r.number,doc:d.id,number:r.number,regions:[],memo:'',status:'미복습'};
          next.theme=answer.primaryThemeId;next.secondary=answer.secondaryThemeIds;
          if(!q)s.questions.push(next);
        }else{
          const next={...tag,id:r.id,paperId:p.id,number:r.number,subject:p.subject,group:r.detail?.group||'',concept:tag?.concept||'',difficulty:tag?.difficulty||'',
            theme:answer.primaryThemeId||'',secondary:answer.secondaryThemeIds,revision:crypto.randomUUID(),parents:tag?[...(tag.parents||[]),tag.revision]:[]};
          if(tag)Object.assign(tag,next);else (s.bankTags??=[]).push(next);
        }
      }
    });
  }
  return {reviewRows,validateResults,applyResults};
}
