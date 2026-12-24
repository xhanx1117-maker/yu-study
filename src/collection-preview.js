import {bookThemeText,modal,esc,guard} from './ui.js';
import {get} from './db.js';
import {cropProblem,regionRecord} from './region-records.js';
import {openPdf} from './pdf.js';
import {renderArea} from './workbook-source.js';

export function yearCaption(row){
  const v=row.years;
  return [v.held?'시행 '+v.held:'시행연도 미확인',v.listed&&v.listed!==v.held?'자료 표기 '+v.listed:'',v.recruitment?'선발 '+v.recruitment:''].filter(Boolean).join(' · ');
}
export function sourceCaption(row){
  const name=row.title||row.exam,exam=row.exam&&!name?.replace(/\s+/g,'').includes(row.exam.replace(/\s+/g,''))?row.exam:'';
  const form=row.form?row.form.replace(/(?:책형|형)$/,'')+'책형':'책형 미기록';
  return [name,exam,row.round,form,'원문 '+row.number+'번'].filter(Boolean).join(' · ');
}
export function previewQuestion(s,r,themeMap,openReader){
  const q=r.detail,area=modal('<h2>'+esc(sourceCaption(r))+'</h2><p class="quiet">'+esc(yearCaption(r))+'</p><p>'+(r.themeIds.map(id=>themeMap.get(id)).filter(Boolean).map(t=>bookThemeText(t,[t.number,t.title].join(' '))).join(' · ')||'테마 미분류')+'</p>'+
    (q?'<div class="question-original">'+q.parts.slice(0,3).filter(Boolean).map(p=>'<p>'+esc(p)+'</p>').join('')+'<ol>'+q.parts.slice(3).filter(Boolean).map(c=>'<li>'+esc(c)+'</li>').join('')+'</ol></div>':'<p class="question-original">'+esc(r.text||'저장된 문항 텍스트가 없습니다.')+'</p>')+
    '<button data-crop>원본 PDF / 문항 영역 보기</button><div data-original></div>'+(openReader&&r.ready!=='missing'?'<button data-reader>자료실에서 원본·문항 영역 확인</button>':'')+'<details class="box"><summary>정답·해설 확인</summary><p>'+esc(r.answer)+(q?.answer?' · '+esc(q.answer):'')+'</p><p>'+esc(r.explanation?'해설이 연결되어 있습니다.':'해설 미등록')+'</p>'+(r.explanation?'<button data-notes>문항별 해설 열기</button>':'')+'</details>');
  const notes=area.querySelector('[data-notes]');if(notes)notes.onclick=guard(async()=>{
    const {showResource}=await import('./resource-ui.js');
    await showResource(r.doc||{...r.paper,bankOnly:true,hash:r.paper.pdfHash,officialPaperId:r.paper.id},'notes',openReader,r.number);
  });
  const reader=area.querySelector('[data-reader]');
  if(reader)reader.onclick=guard(async()=>{
    const id=r.doc?.id||await (await import('./official-bank.js')).registerBankPaper(r.paper);
    document.querySelector('#modal').close();await openReader(id,null,r.number);
  });
  const controller=new AbortController();let url='';
  const close=()=>{controller.abort();if(url)URL.revokeObjectURL(url)};
  document.querySelector('#modal').addEventListener('close',close,{once:true});
  area.querySelector('[data-crop]').onclick=guard(async e=>{
    const button=e.currentTarget,display=area.querySelector('[data-original]');button.disabled=true;
    try{
      const local=r.doc&&await get('files',r.doc.hash),file=local||(r.paper?.pdfHash&&await get('files',r.paper.pdfHash));
      if(!file){display.textContent='연결된 원본 PDF가 없습니다.';return}
      if(!area.isConnected)return;
      const d=local?r.doc:null,known=d&&s.questions.find(q=>q.doc===d.id&&q.number===r.number);
      const cached=d&&await get('meta','auto-regions:'+d.id+':'+d.hash);
      const source=d&&{...d,detected:{...cached,...d.detected}},record=source?regionRecord(source,known||{number:r.number}):{};
      if(controller.signal.aborted||!area.isConnected)return;
      url=URL.createObjectURL(file);
      display.innerHTML='<p><a class="btn" target="_blank" rel="noopener">원본 PDF 열기</a></p>';
      display.querySelector('a').href=url+(record.regions?.length?'#page='+record.regions[0].page:'');
      const issue=source?cropProblem(source,r.number,record):'문항 영역 확인 필요';
      if(issue){display.insertAdjacentHTML('beforeend','<p class="quiet">'+esc(issue)+'. 원본 PDF에서 확인하세요.</p>');return}
      const pdf=await openPdf(file);
      try{for(const region of record.regions){if(!area.isConnected)return;const page=await pdf.getPage(region.page);
        const canvas=await renderArea(page,region,1.2,controller.signal,1300000,pdf);if(!area.isConnected)return;
        display.append(canvas);page.cleanup()}}finally{await pdf.destroy()}
    }catch(error){if(!controller.signal.aborted){button.disabled=false;throw error}}
  });
}
