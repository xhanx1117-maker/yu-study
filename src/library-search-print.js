import {get,state,putMeta} from './db.js';
import {registerBankPapers,bankQuestions} from './official-bank.js';
import {resourcesFor,verifyPrintCrops} from './resource-store.js';
import {cropProblem,regionRecord} from './region-records.js';
import {fileKeys} from './collection-store.js';
import {notebookIndex} from './notebook-model.js';
import {openPdf,detect} from './pdf.js';
import {openPrint} from './print-ui.js';
import {esc,guard,modal} from './ui.js';
import {paperDisplayTitle} from './library-labels.js';

export async function printSearchQuestions(hits,query,signal,progress,open,options={}){
  const ready=[],issues=[],available=new Set(await fileKeys()),papers=new Map();
  const title=options.title||(query?'문항 검색 · '+query:'검색 선택 문항');
  signal.throwIfAborted();
  for(const h of hits)if(h.doc.bankOnly&&h.paper?.pdfHash&&available.has(h.paper.pdfHash))papers.set(h.paper.id,h.paper);
  let registered;const registrationErrors=new Map();
  try{registered=await registerBankPapers([...papers.values()],signal)}
  catch(error){
    signal.throwIfAborted();registered=new Map();
    for(const p of papers.values()){
      try{registered.set(p.id,(await registerBankPapers([p],signal)).get(p.id))}
      catch(failure){signal.throwIfAborted();registrationErrors.set(p.id,failure.message)}
    }
  }
  const archive=await state(),index=notebookIndex(archive),resources=await resourcesFor(archive);
  const sources=new Map(),known=new Map(archive.questions.map(q=>[q.id,q]));
  const group=new Map();
  for(const hit of hits){
    const id=hit.doc.bankOnly?registered.get(hit.paper?.id):hit.doc.id;
    const doc=index.docs.get(id),paper=hit.paper||(options.daily&&doc&&resources.paperFor(doc));
    const fail=reason=>issues.push({hit,reason,id});
    if(!doc||doc.deleted){fail(registrationErrors.get(paper?.id)||(hit.doc.bankOnly?'PDF 원본 누락':'원본 자료가 이동되거나 휴지통에 있습니다.'));continue}
    if(doc.hash!==hit.doc.hash&&!hit.doc.bankOnly||hit.number>doc.count){fail('자료가 변경되었습니다. 다시 검색하여 원문 번호를 확인하세요.');continue}
    if(paper&&resources.paperFor(doc)?.id!==paper.id){fail('시험지와 공식 책형의 연결을 다시 확인하세요.');continue}
    const hash=available.has(doc.hash)?doc.hash:paper?.pdfHash;
    if(!hash||!available.has(hash)){fail('PDF 원본 누락');continue}
    if(!group.has(id))group.set(id,{doc,hash,items:[]});
    group.get(id).items.push(options.daily?{...hit,paper}:hit);
  }
  for(const [id,{doc,hash,items}] of group){
    signal.throwIfAborted();progress(paperDisplayTitle(doc)+' · '+items.length+'문항 확인 중…');
    const alternate=hash!==doc.hash,cache='auto-regions:'+doc.id+':'+hash;
    const stored=await get('meta',cache);
    const source={...doc,hash,detected:{...stored,...(!alternate&&doc.detected)}};
    // Daily sets start from grades, not search hits. Recover reviewed bank
    // coordinates only for matching PDF bytes. An old crop can contain the
    // question alone, with its shared reading attached only in the bank.
    const paper=items[0].paper;
    const passages=new Map();
    if((options.daily||options.onGraded)&&paper?.pdfHash===hash&&items.some(h=>{
      const regions=source.detected[h.number]?.regions;
      return !regions?.length||h.requiresPassage&&!regions.some(r=>r.shared);
    })){
      let official=[];
      try{official=await bankQuestions(paper)}catch{signal.throwIfAborted()}
      signal.throwIfAborted();
      for(const q of official)if(q.reviewedRegions?.length){
        const common=q.reviewedRegions.filter(r=>r.shared);
        if(common.length)passages.set(q.number,common);
        if(!source.detected[q.number]?.regions?.length)
          source.detected[q.number]={regions:q.reviewedRegions,reviewed:true,text:q.parts.join(' ')};
      }
    }
    for(const h of items)if(h.officialCrop&&h.paper?.pdfHash===hash&&!source.detected[h.number]?.regions?.length)source.detected[h.number]=h.officialCrop;
    const qFor=n=>!alternate&&known.get(id+'#'+n)||{id:id+'#'+n,doc:id,number:n,regions:[]};
    const missing=items.some(h=>{const r=regionRecord(source,qFor(h.number));return !r.reviewed&&!r.regions?.length});
    let analysisError='';
    if(missing&&!stored&&!source.scanned){
      try{
        const pdf=await openPdf(await get('files',hash));let auto;
        try{auto=await detect(pdf,doc.count,{signal,progress:(_label,n,total)=>progress(paperDisplayTitle(doc)+' · 원본 영역 확인 '+n+' / '+total)})}
        finally{await pdf.destroy()}
        signal.throwIfAborted();source.detected={...auto,...source.detected};await putMeta(cache,auto);
      }catch(error){signal.throwIfAborted();analysisError=error.message}
    }
    sources.set(id,source);
    for(const hit of items){
      const q=qFor(hit.number),crop=regionRecord(source,q);
      let problem=cropProblem(source,hit.number,crop);
      if(!problem&&hit.paper&&resources.papersForFile(hash).length>1){
        try{await verifyPrintCrops(resources,[{doc:source,question:{...q,...crop,number:hit.number}}],signal)}
        catch(error){signal.throwIfAborted();problem=error.message}
      }
      if(problem){issues.push({hit,id,reason:'원문 영역 확인 필요 · '+(analysisError||problem)});continue}
      const row=index.byId.get(q.id)||{id:q.id,linked:[],events:[],count:0,latest:''};
      const bankPassages=hit.requiresPassage&&hit.paper?.id===paper?.id&&paper?.pdfHash===hash&&passages.get(hit.number);
      ready.push({key:hit.key,row:{...row,doc:source,question:q,...(hit.requiresPassage?{requiresPassage:true}:{}),
        ...(bankPassages?{bankPassages}:{})}});
    }
  }
  signal.throwIfAborted();
  const order=new Map(hits.map((h,i)=>[h.key,i]));
  ready.sort((a,b)=>order.get(a.key)-order.get(b.key));
  function printReady(){
    if(signal.aborted)return;
    const docs=archive.documents.map(d=>sources.get(d.id)||d);
    if(options.forPencil)return options.forPencil({...archive,documents:docs},ready.map(v=>v.row));
    openPrint({...archive,documents:docs},ready.map(v=>v.row),{themeIds:[],preserveSources:true},
      {title,keepOnOutput:true,daily:options.daily,onGraded:options.onGraded,onStored:options.onStored,
        blindMock:Boolean(options.daily),searchArchive:options.daily?null:archive});
  }
  if(!issues.length){if(ready.length)return printReady();return}
  if(options.forPencil)throw Error(paperDisplayTitle(issues[0].hit.titleDoc)+' · '+issues[0].hit.number+'번 · '+issues[0].reason);
  const panel=modal('<h2>선택 문항 인쇄 확인</h2><p>선택 '+hits.length+'문항 · 인쇄 가능 '+ready.length+'문항 · 확인 필요 '+issues.length+'문항</p>'+
    '<ul class="search-print-issues">'+issues.map(({hit,reason,id},i)=>'<li><strong>'+esc(paperDisplayTitle(hit.titleDoc))+' · 원문 '+hit.number+'번</strong><small>'+esc(reason)+'</small>'+
    (open&&id&&reason.includes('영역')?'<button data-check-source="'+i+'">원본에서 확인</button>':'')+'</li>').join('')+'</ul>'+
    (ready.length?'<button class="primary" id="print-search-ready">확인 필요한 문항 제외 · '+ready.length+'문항 출력</button>':'<p>원본 PDF를 연결하거나 문항 영역을 확인한 뒤 다시 출력하세요.</p>'));
  const proceed=panel.querySelector('#print-search-ready');if(proceed)proceed.onclick=printReady;
  panel.onclick=guard(e=>{const b=e.target.closest('[data-check-source]');if(!b)return;const issue=issues[+b.dataset.checkSource];
    if(signal.aborted)return;
    document.querySelector('#modal').close();return open(issue.id,null,issue.hit.number)});
}
