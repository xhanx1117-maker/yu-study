import {get,hash,state} from './db.js';
import {action,esc,guard,modal,notice} from './ui.js';
import {canReviewClassification,classifyReviewCandidate,classificationStamp,officialClassificationCandidates} from './classification-review.js';

export async function previewClassifications(edit){
  const archive=await state();
  const list=archive.documents.filter(canReviewClassification),byHash=new Map();
  for(const paper of archive.officialPapers||[]){if(!paper.pdfHash)continue;const group=byHash.get(paper.pdfHash)||[];group.push(paper);byHash.set(paper.pdfHash,group)}
  const panel=modal('<h2>기존 시험지 분류 미리보기</h2><p>분류가 비어 있거나 불확실한 문제지 '+list.length+'건의 PDF 첫 페이지를 이 기기에서 확인합니다. 검토 중에는 파일이나 기록을 바꾸지 않습니다.</p>'+
    '<div class="row">'+action('class-check','검토 시작','primary')+action('class-stop','검토 중지')+'</div>'+
    '<p id="class-progress" role="status"></p><div id="class-rows"></div>'+action('class-more','다음 30건'));
  const dialog=panel.closest('dialog'),active=()=>dialog.open&&panel.isConnected;
  const at=id=>panel.querySelector('#'+id),rows=[];
  let controller,page=0;
  at('class-stop').hidden=at('class-more').hidden=true;
  dialog.addEventListener('close',()=>controller?.abort(),{once:true});
  function paint(){
    const visible=rows.slice(page*30,page*30+30);
    const ready=rows.filter(r=>r.result.status==='ready').length;
    at('class-progress').textContent='검토 '+rows.length+' / '+list.length+'건 · 수정 후보 '+ready+'건';
    at('class-rows').innerHTML=visible.map(row=>{
      const {doc,result}=row;
      const old=[doc.year,doc.exam,doc.subject].filter(Boolean).join(' · ')||'분류 없음';
      return '<article class="item"><strong>'+esc(doc.title)+'</strong><p class="sub">현재: '+esc(old)+'</p>'+
        '<p>'+esc(result.status==='ready'?'추천: '+result.title:result.status==='unchanged'?'기존 분류와 일치':result.reason)+'</p>'+(result.status==='ready'?'<p class="sub">근거: '+(result.source==='official'?'이 기기에 등록된 공식 PDF와 파일 일치':'PDF 첫 페이지')+'</p>':'')+
        (result.status==='unchanged'?'':'<button data-class-edit="'+esc(doc.id)+'">'+(result.status==='ready'?'추천값으로 편집 열기':'자료 관리에서 확인')+'</button>')+'</article>';
    }).join('');
    at('class-more').hidden=rows.length<=30;
    at('class-more').textContent=(page+1)*30>=rows.length?'처음 30건으로':'다음 30건';
  }
  at('class-check').disabled=!list.length;
  at('class-check').onclick=guard(async()=>{
    const work=new AbortController();controller=work;
    at('class-check').disabled=true;at('class-stop').hidden=false;
    at('class-rows').replaceChildren();at('class-more').hidden=true;
    let worker;
    try{
      const {batchWorker,probePdf}=await import('./pdf.js');
      worker=await batchWorker();
      for(let i=rows.length;i<list.length&&active()&&!work.signal.aborted;i++){
        const doc=list[i],stamp=classificationStamp(doc);
        at('class-progress').textContent=(i+1)+' / '+list.length+'건 확인 중';
        let result;
        try{
          const blob=await get('files',doc.hash);
          if(!blob)throw Error('이 기기에 원본이 없습니다.');
          const probe=await probePdf(blob,worker,doc.filename||'',work.signal);
          result=classifyReviewCandidate(doc,probe.heading);
          if(result.status==='hold'){
            const candidates=officialClassificationCandidates(doc,byHash.get(doc.hash)||[]);
            if(candidates.length===1&&await hash(blob)===doc.hash&&!work.signal.aborted)
              result=classifyReviewCandidate(doc,probe.heading,candidates);
          }
        }catch{
          if(work.signal.aborted)break;
          result={status:'hold',reason:'이 기기에서 PDF 첫 페이지를 읽지 못했습니다.'};
        }
        if(work.signal.aborted)break;
        rows.push({doc,stamp,result});
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }finally{
      worker?.destroy();
      if(active()){
        at('class-stop').hidden=true;at('class-check').disabled=rows.length===list.length;
        at('class-check').textContent=work.signal.aborted?'이어서 검토':'검토 완료';
        paint();
      }
    }
  });
  at('class-stop').onclick=()=>controller?.abort();
  at('class-more').onclick=()=>{page=(page+1)%(Math.ceil(rows.length/30)||1);paint();at('class-progress').scrollIntoView({block:'nearest'})};
  at('class-rows').onclick=guard(async event=>{
    const id=event.target.closest('[data-class-edit]')?.dataset.classEdit;
    const row=rows.find(r=>r.doc.id===id);if(!row)return;
    const fresh=await state(),doc=fresh.documents.find(d=>d.id===id);
    if(!active())return;
    if(!doc||classificationStamp(doc)!==row.stamp){notice('이 자료가 바뀌었습니다. 검토를 다시 시작해 주세요.');return}
    return edit(fresh,doc,row.result.fields);
  });
}
