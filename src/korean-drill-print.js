import {loadLibrary} from './export.js';
import {paperCode} from './paper-code.js';
import {loadPrintFont,printFont} from './print-font.js';
import {A4,pageLabel} from './workbook-layout.js';
import {form,planKoreanDrill} from './korean-drill-layout.js';

const scale=4;
const bodyFont=form.size*scale+'px Batang, "AppleMyungjo", "Noto Serif CJK KR", '+printFont;
const display=size=>'bold '+size*scale+'px '+printFont;
const px=n=>n*scale;
const point=n=>n*A4.width/form.width;

function rule(ctx,x,y,x2,y2,width=.55){
  ctx.lineWidth=px(width);ctx.beginPath();ctx.moveTo(px(x),px(y));ctx.lineTo(px(x2),px(y2));ctx.stroke();
}
function rectangle(ctx,x,y,w,h,width=.55){
  ctx.lineWidth=px(width);ctx.strokeRect(px(x),px(y),px(w),px(h));
}
function centered(ctx,value,x,y,w,size){
  ctx.font=display(size);ctx.textAlign='center';
  ctx.fillText(value,px(x+w/2),px(y),px(w-4));
}
function header(ctx,page,count,subject,code){
  const first=subject[0];
  centered(ctx,code,272,11,64,8.4);
  for(const [x,w,label] of [[18,242,'Yu: study     │     '+subject+' 집중 훈련'],[468,104,first+'　　 어'],[595,57,count+'문항'],[675,35,page+'쪽']]){
    rectangle(ctx,x,2,w,17.6,.8);
    centered(ctx,label,x,11,w,8.5);
  }
  rule(ctx,18,25,710,25,.8);
  if(page===1){
    centered(ctx,first+'　  어',147,51,79,17);
    rule(ctx,147,66,226,66,1.25);
  }
}
function drawPart(ctx,item,measure,font){
  let top=0;
  if(item.continued){
    centered(ctx,item.number+'번 계속',20,9,60,9);
    top+=form.line;
  }
  ctx.font=font;ctx.textAlign='left';
  for(const [i,row] of item.rows.entries()){
    const mid=top+row.height/2,bottom=top+row.height;
    if(row.box){
      const y=row.opening?(row.legend?mid:top+3):top;
      const end=row.closing?bottom-3:bottom;
      if(row.opening||!i)rule(ctx,22,y,336,y);
      if(row.closing||i===item.rows.length-1)rule(ctx,22,end,336,end);
      for(const x of [22,336])rule(ctx,x,y,x,end);
    }
    if(row.table){
      rectangle(ctx,31,top,295,row.height);
      rule(ctx,243,top,243,bottom);
    }
    if(row.separator)rule(ctx,31,mid,326,mid);
    for(const {value,x,w,align,slot,justify} of row.parts){
      if(slot)rectangle(ctx,x,mid-7,w,14);
      const width=measure(value);
      const start=align==='right'?x+w-width:align==='center'?x+(w-width)/2:x;
      if(row.legend){
        ctx.fillStyle='#fff';ctx.fillRect(px(start-4),px(mid-1),px(width+8),px(2));ctx.fillStyle='#000';
      }
      const words=value.split(' ');
      const extra=justify&&words.length>1?(w-width)/(words.length-1):0;
      if(extra>0&&extra<3.5&&!row.focus){
        let left=x;
        for(const word of words){
          ctx.fillText(word,px(left),px(mid));left+=measure(word+' ')+extra;
        }
      }else ctx.fillText(value,px(start),px(mid),px(w));
      if(row.focus&&value.includes(row.focus)){
        const left=start+measure(value.slice(0,value.indexOf(row.focus)));
        rule(ctx,left,mid+6.2,left+measure(row.focus),mid+6.2);
      }
    }
    top=bottom;
  }
}

// Reuse one high-resolution surface per question, not a full stack of page
// canvases. Release each PNG's decoded pixels before starting the next item.
async function stamp(pdf,page,canvas,x,y,w,h,paint){
  canvas.width=Math.ceil(px(w));canvas.height=Math.ceil(px(h));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#000';ctx.textBaseline='middle';
  paint(ctx);
  const bytes=canvas.toDataURL('image/png');
  if(!bytes.startsWith('data:image/png;base64,'))throw Error('훈련지 인쇄 이미지를 만들 수 없어요.');
  const image=await pdf.embedPng(bytes);
  await image.embed();
  page.drawImage(image,{x:point(x),y:A4.height-point(y+h),width:point(w),height:point(h)});
}

export async function koreanDrillBook({targets,title,signal,progress}){
  const subject=targets[0].doc.subject;
  const font=subject==='영어'?bodyFont.replace('Batang,','"Times New Roman", Times, Batang,'):bodyFont;
  const items=targets.map(({doc})=>{
    const {prompt,choices}=doc.generatedItem;
    return {prompt,choices,subject};
  });
  const questionOrder=targets.map(r=>({doc:r.doc.id,number:r.question.number}));
  const code=paperCode(questionOrder,subject);
  const {PDFDocument,grayscale}=await loadLibrary();
  await loadPrintFont(subject+' 집중 훈련 문항 쪽 번 계속 ①②③④ 〈개요〉 0123456789'+items.flatMap(v=>[v.prompt,...v.choices]).join(''));
  signal.throwIfAborted();
  const canvas=document.createElement('canvas'),metrics=document.createElement('canvas');
  try{
    const ctx=metrics.getContext('2d');ctx.font=font;
    const measure=v=>ctx.measureText(v).width/scale;
    const columns=planKoreanDrill(items,measure),pages=Math.ceil(columns.length/2);
    const pdf=await PDFDocument.create();
    pdf.setTitle(title);pdf.setCreator('Yu: study');
    for(let i=0;i<pages;i++){
      signal.throwIfAborted();
      const page=pdf.addPage([A4.width,A4.height]);
      await stamp(pdf,page,canvas,0,15,728,i?31:70,c=>header(c,i+1,items.length,subject,code));
      page.drawLine({start:{x:A4.width/2,y:A4.height-point(40)},end:{x:A4.width/2,y:A4.height-point(987)},thickness:.32,color:grayscale(.55)});
      for(const [j,x] of form.left.entries()){
        for(const item of columns[2*i+j]||[]){
          signal.throwIfAborted();
          progress(subject+' 훈련지 조판 중',item.number,items.length);
          await stamp(pdf,page,canvas,x,item.y,form.column,item.height,c=>drawPart(c,item,measure,font));
        }
      }
      await stamp(pdf,page,canvas,314,995,100,20,c=>centered(c,pageLabel(i+1,pages),0,10,100,10));
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    signal.throwIfAborted();
    const file=new File([await pdf.save()],title.replace(/[\\/:*?"<>|]/g,'_')+' - 동형 서식.pdf',{type:'application/pdf'});
    return {file,code,questionOrder,questionCount:items.length};
  }finally{canvas.width=canvas.height=metrics.width=metrics.height=1}
}
