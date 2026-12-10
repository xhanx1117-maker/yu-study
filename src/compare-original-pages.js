import {digestBytes,hash} from './db.js';
import {openPdf,textContent} from './pdf.js';
import {originalPageKey,reviewedOriginal} from './original-page-proof.js';

async function pageEvidence(page,active){
  const viewport=page.getViewport({scale:1.5});
  const width=Math.ceil(viewport.width),height=Math.ceil(viewport.height);
  if(width<1||height<1||width*height>6000000)return;
  const text=(await textContent(page)).items.filter(i=>typeof i.str==='string').map(i=>i.str).join('');
  if(!text.trim()||!active())return;
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  try{
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)return;
    await page.render({canvasContext:ctx,viewport,background:'#fff'}).promise;
    if(!active())return;
    return JSON.stringify([page.view,page.rotate,page.userUnit,viewport.width,viewport.height,text,
      await digestBytes(ctx.getImageData(0,0,width,height).data)]);
  }finally{canvas.width=canvas.height=0}
}

export async function samePrintedPages(first,second,expectedPages,active){
  const left=await openPdf(first);
  try{
    if(!active()||left.numPages!==expectedPages)return false;
    const right=await openPdf(second);
    try{
      if(right.numPages!==left.numPages)return false;
      for(let i=1;i<=left.numPages;i++){
        if(!active())return false;
        const a=await left.getPage(i),b=await right.getPage(i);
        try{
          const known=await pageEvidence(a,active);
          if(!known||!active()||await pageEvidence(b,active)!==known)return false;
        }finally{a.cleanup();b.cleanup()}
      }
      return active();
    }finally{await right.destroy()}
  }finally{await left.destroy()}
}

export async function compareReviewedOriginal(doc,paper,load,active){
  const ref=reviewedOriginal(paper);
  if(!originalPageKey(doc,paper)||!active())return false;
  const assets=[];
  for(const id of [doc.hash,paper.pdfHash,paper.contentHash,paper.answerHash]){
    const blob=await load(id);
    if(!blob||!active()||await hash(blob)!==id)return false;
    assets.push(blob);
  }
  const rows=JSON.parse(await assets[2].text());
  if(!Array.isArray(rows)||rows.length!==paper.count||!rows.every((q,i)=>
    q.id===paper.id+'-Q'+(i+1)&&q.number===i+1&&q.answer===ref.answers[i]&&!q.answerConflict))return false;
  return samePrintedPages(assets[0],assets[1],ref.pages,active);
}
