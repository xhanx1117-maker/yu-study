import {get} from './db.js';
import {openPdf} from './pdf.js';
import {renderArea} from './workbook-source.js';

export async function showSearchCrop(hit,container,signal){
  if(hit.paper){
    const [{resourcesFor,verifyPrintCrops},{state}]=await Promise.all([import('./resource-store.js'),import('./db.js')]);
    const resources=await resourcesFor(await state());
    if(resources.papersForFile(hit.cropHash).length>1){
      const doc={...hit.doc,hash:hit.cropHash};
      await verifyPrintCrops(resources,[{doc,question:{...hit.crop,number:hit.number}}],signal);
    }
  }
  const file=await get('files',hit.cropHash);
  signal.throwIfAborted();
  if(!file)throw Error('이 기기에 원본 PDF가 없습니다.');
  const pdf=await openPdf(file);
  try{
    const images=document.createDocumentFragment();
    for(const region of hit.crop.regions){
      signal.throwIfAborted();
      if(region.page>pdf.numPages)throw Error('원본 PDF에서 문항의 쪽 번호를 다시 확인하세요.');
      const p=await pdf.getPage(region.page);
      try{
        const canvas=await renderArea(p,region,1.4,signal,1300000,pdf);
        canvas.setAttribute('aria-label','원문 '+hit.number+'번 · '+region.page+'쪽');images.append(canvas);
      }finally{p.cleanup()}
    }
    signal.throwIfAborted();if(container.isConnected)container.replaceChildren(images);
  }finally{await pdf.destroy()}
}
