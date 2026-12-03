import {state,change,get,hash} from './db.js';
import {resourcesFor} from './resource-store.js';
import {materialIndex} from './materials.js';
import {bankQuestions} from './official-bank.js';
import {openPdf,textContent} from './pdf.js';
import {extractCommentary} from './explanation-pdf.js';
import {modal,guard} from './ui.js';

export async function batchCommentary(){
  const archive=await state(),index=await resourcesFor(archive);
  const groups=materialIndex([...archive.documents,...index.virtual]).groups;
  const pairs=[];
  for(const g of groups.values())if(!g.paper.deleted&&!g.status.solutions.needsReview)for(const d of g.solutions)pairs.push({paper:g.paper,d});
  const panel=modal('<h2>연결된 해설 PDF 변환</h2><p>문제와 선택지 순서가 일치하고 해설 시작 위치가 확인된 문항을 저장합니다. 자료마다 저장하므로 중단 후 이어갈 수 있습니다.</p><p role="status"></p><button data-start>변환 시작</button><button data-stop disabled>중단</button>');
  const output=panel.querySelector('[role=status]'),start=panel.querySelector('[data-start]'),stop=panel.querySelector('[data-stop]');
  const active=()=>panel.isConnected&&panel.closest('dialog')?.open;
  output.textContent='대상 '+pairs.length+'개 연결';start.disabled=!pairs.length;
  let controller;stop.onclick=()=>controller?.abort();
  start.onclick=guard(async()=>{
    controller=new AbortController();const {signal}=controller;start.disabled=true;stop.disabled=false;
    let added=0,review=0,failed=0,scanned=0;
    try{
      for(const {paper,d} of pairs){
        if(signal.aborted||!active())break;
        const official=index.paperFor(paper);
        const rows=official?await bankQuestions(official):archive.questions.filter(q=>q.doc===paper.id&&q.text);
        output.textContent=(++scanned)+' / '+pairs.length+' · '+d.title;
        if(!rows.length){review+=paper.count||1;continue}
        const saved=index.notesFor(paper);
        const pending=rows.filter(q=>![...(saved.get(q.number)?.values()||[])].some(n=>n.personalExplanation||n.origin==='PDF 발췌'&&n.pdfHash===d.hash));
        if(!pending.length)continue;
        let pdf;
        try{
          pdf=await openPdf(await get('files',d.hash),undefined,signal);let pages=[];
          for(let n=1;n<=pdf.numPages;n++){
            if(!active())controller.abort();signal.throwIfAborted();
            const page=await pdf.getPage(n);
            try{const data=await textContent(page);pages.push(data.items.map(t=>(t.str||'')+(t.hasEOL?'\n':' ')).join(''))}finally{page.cleanup()}
          }
          const found=extractCommentary(pages.join('\n'),pending);pages=[];
          const notes=[];
          for(const {q,body} of found){
            const id=await hash(new Blob([JSON.stringify([q.id,d.hash,body])])),at=new Date().toISOString();
            notes.push({id,revision:id,parents:[],kind:'explanation',origin:'PDF 발췌',pdfHash:d.hash,body,title:q.number+'번 해설',sources:[d.title],questionIds:[q.id],officialIds:official?[q.id]:[],subjects:[paper.subject],options:[],created:at,updated:at});
          }
          if(!active())controller.abort();signal.throwIfAborted();
          if(notes.length)await change(v=>{
            const current=v.documents.find(x=>x.id===d.id&&!x.deleted&&x.hash===d.hash);
            const p=paper.bankOnly?v.officialPapers?.find(x=>x.id===paper.id&&x.contentHash===paper.contentHash):v.documents.find(x=>x.id===paper.id&&!x.deleted&&x.hash===paper.hash);
            if(!current||!p)throw Error('자료가 변경되었습니다.');
            const verify=materialIndex(paper.bankOnly?[...v.documents,paper]:v.documents).groups.get(paper.id);
            if(!verify||verify.status.solutions.needsReview||!verify.solutions.some(x=>x.id===d.id))throw Error('자료 연결이 변경되었습니다.');
            const list=v.studyNotes??=[],ids=new Set(list.map(n=>n.id));for(const n of notes)if(!ids.has(n.id)){list.push(n);added++}
          });
          review+=pending.length-found.length;
        }catch(error){if(signal.aborted)break;failed++}finally{await pdf?.destroy()}
      }
    }finally{
      if(active()){output.textContent=(signal.aborted?'중단 · ':'')+'텍스트 '+added+'문항 저장 · 원문 대조 필요 '+review+'문항 · 처리 실패 '+failed+'자료';start.disabled=false;stop.disabled=true}
      if(added)window.dispatchEvent(new Event('yu-study-resources-changed'));
    }
  });
}
