import {markShapes} from './ink-art.js';
import {inkPath,strokeColor,strokeOpacity} from './ink-model.js';
import {resultMarks} from './ink-grade.js';
import {loadLibrary} from './export.js';
import {printOriginal} from './original-print.js';
import {lifetime} from './practice-dialog.js';
import {modal,guard,esc} from './ui.js';
import {paperDisplayTitle} from './library-labels.js';
import {isResidue} from './ink-records.js';

const residuePrint='웹에서 표시할 수 없는 필기가 있어요. 필기를 함께 인쇄하려면 iPad 필기 화면에서 ‘필기 PDF 저장’을 선택해 주세요.';

// PDF.js uses the visible (rotated and cropped) rectangle for input. Map its
// lower left, lower right and upper left back to the PDF's user coordinates.
export function printTransform(vp){
  const {width:w,height:h}=vp,H=1000*h/w;
  const [x,y]=vp.convertToPdfPoint(0,h);
  const [a,b]=vp.convertToPdfPoint(w,h);
  const [c,d]=vp.convertToPdfPoint(0,0);
  return [(a-x)/1000,(b-y)/1000,(c-x)/H,(d-y)/H,x,y];
}

export async function annotatedCopy(blob,pdf,pages,targets,marks,graded,signal){
  if(pages.some(isResidue))throw Error(residuePrint);
  const lib=await loadLibrary();
  const doc=await lib.PDFDocument.load(await blob.arrayBuffer(),{updateMetadata:false});
  if(doc.getPageCount()!==pdf.numPages)throw Error('원본 쪽수를 확인해 주세요.');
  const rgb=hex=>lib.rgb(...[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255));
  const cap=lib.LineCapStyle.Round;
  const pigments=new Map();
  let digits;
  for(let i=1;i<=pdf.numPages;i++){
    signal?.throwIfAborted();
    const strokes=pages.find(r=>r.page===i)?.strokes||[],points=targets.page(i);
    if(!strokes.length&&!points.some(t=>marks[t.n]))continue;
    const vp=(await pdf.getPage(i)).getViewport({scale:1});
    const aspect=vp.height/vp.width,H=1000*aspect,page=doc.getPage(i-1);
    page.pushOperators(lib.pushGraphicsState(),lib.concatTransformationMatrix(...printTransform(vp)),
      lib.setLineJoin(lib.LineJoinStyle.Round));
    for(const s of strokes){
      page.drawSvgPath(inkPath(s.points,aspect),{x:0,y:H,borderWidth:s.width,
        borderColor:rgb(strokeColor(s)),borderLineCap:cap,
        ...(s.tool==='yellow'?{borderOpacity:strokeOpacity(s),blendMode:lib.BlendMode.Multiply}:{})});
    }
    for(const shape of markShapes(points,marks,aspect,{graded})){
      if(shape.file){
        if(!pigments.has(shape.file)){
          const response=await fetch(new URL(shape.file,document.baseURI),{signal});
          if(!response.ok)throw Error('채점 표시를 불러오지 못했어요. 시험지를 다시 열어 주세요.');
          pigments.set(shape.file,await doc.embedPng(await response.arrayBuffer()));
        }
        page.drawImage(pigments.get(shape.file),{x:shape.left,y:H-shape.top-shape.sh,
          width:shape.sw,height:shape.sh,blendMode:lib.BlendMode.Multiply});
        continue;
      }
      const color=rgb(shape.color);
      if(shape.kind==='choice'){
        digits??=await doc.embedFont(lib.StandardFonts.HelveticaBold);
        const {x,y,r,digit}=shape,size=r*1.3,text=String(digit);
        page.drawCircle({x,y:H-y,size:r,color});
        page.drawText(text,{x:x-digits.widthOfTextAtSize(text,size)/2,y:H-y-r*.46,
          font:digits,size,color:lib.rgb(1,1,1)});
      }else{
        const pairs=shape.points.map(([x,y])=>({x,y:H-y}));
        for(let j=1;j<pairs.length;j++){
          page.drawLine({start:pairs[j-1],end:pairs[j],color,thickness:shape.width,lineCap:cap});
        }
      }
    }
    page.pushOperators(lib.popGraphicsState());
  }
  signal?.throwIfAborted();
  return new Blob([await doc.save()],{type:'application/pdf'});
}

export async function printWithInk(doc,blob,signal,attempt,options,pdf,rows,positions){
  const title=paperDisplayTitle(doc);
  if(rows.some(isResidue)){
    const panel=modal('<h2>시험지 인쇄</h2><p>'+esc(title)+'</p><p role="status">'+residuePrint+'</p>'+
      '<div class="row ink-print-options"><button data-copy="original">원본만</button></div>');
    const life=lifetime(panel,signal);
    panel.querySelector('[data-copy="original"]').onclick=guard(async()=>{
      if(!life.aborted)await printOriginal(doc,blob,signal,undefined,attempt.id,options);
    });
    return;
  }
  const record=rows.find(r=>r.page===0)||{},g=attempt.grading;
  const graded=!!(record.grade&&g?.confirmed&&record.grade===g.revision);
  const marks=resultMarks(record,graded?g:null);
  const panel=modal('<h2>시험지 인쇄</h2><p>'+esc(title)+'</p>'+
    '<div class="row ink-print-options"><button data-copy="original">원본만</button>'+
    '<button data-copy="ink">필기 · 내 답</button>'+
    (graded?'<button data-copy="graded" class="primary">필기 · 채점 결과</button>':'')+
    '</div><p class="sub" role="status">원본은 그대로 두고 선택한 내용으로 PDF를 만들어요.</p>');
  const life=lifetime(panel,signal);
  const buttons=panel.querySelectorAll('button[data-copy]');
  const msg=panel.querySelector('[role=status]');
  let index;
  for(const button of buttons)button.onclick=guard(async()=>{
    const kind=button.dataset.copy;
    if(kind==='original')return printOriginal(doc,blob,signal,undefined,attempt.id,options);
    buttons.forEach(b=>b.disabled=true);
    msg.textContent='필기를 넣어 PDF를 만들고 있어요.';
    try{
      index??=await positions();
      if(life.aborted)return;
      const copy=await annotatedCopy(blob,pdf,rows,index,marks,kind==='graded',life);
      if(!life.aborted)await printOriginal(doc,copy,signal,undefined,attempt.id,
        {...options,title:title+' · '+button.textContent,annotated:true,until:life});
    }catch(error){
      if(!life.aborted){
        msg.textContent='필기본을 만들지 못했어요. 원본을 인쇄하거나 다시 시도해 주세요.';
        throw error;
      }
    }finally{buttons.forEach(b=>b.disabled=false)}
  });
  index=await positions();
  if(life.aborted||buttons[0].disabled)return;
  const missing=Object.keys(marks).filter(n=>!index.size(+n));
  if(missing.length)msg.textContent='번호 위치가 확인되지 않은 '+missing.length+'문항은 직접 쓴 필기만 인쇄돼요.';
}
