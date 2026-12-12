import {keyRows} from './session-format.js';
import {A4} from './workbook-layout.js';
import {loadLibrary,labelImage} from './export.js';
import {loadPrintFont} from './print-font.js';

export async function sessionKey(sheet,title,entries){
  const rows=keyRows(sheet,entries),flagged=rows.filter(row=>row.answer==='*');
  const subjects=[...new Set(rows.map(row=>row.subject))],large=subjects.length<=2;
  const lib=await loadLibrary(),pdf=await lib.PDFDocument.create();
  const main=pdf.addPage([A4.width,A4.height]),normal=await pdf.embedFont(lib.StandardFonts.Helvetica);
  const bold=await pdf.embedFont(lib.StandardFonts.HelveticaBold),canvas=document.createElement('canvas');
  const left=32,width=A4.width-left*2,col=width/5,per=rows.length/subjects.length;
  const gray=v=>lib.rgb(v,v,v);
  const text=(t,x,y,size,strong=false,limit=width)=>labelImage(pdf,main,t,x,y,size,limit,A4.height,strong,canvas);
  const number=(value,x,y,font,size,ink)=>main.drawText(value,{x:x-font.widthOfTextAtSize(value,size)/2,
    y:A4.height-y-size*.34,font,size,color:gray(ink)});
  const line=(y,weight,tone)=>main.drawLine({start:{x:left,y:A4.height-y},end:{x:left+width,y:A4.height-y},thickness:weight,color:gray(tone)});
  const note=flagged.length?'* 표시 '+flagged.length+'문항은 다음 쪽의 출처와 정답 안내를 확인하세요.':(large?'':'과목마다 1번부터 시작해요. ')+'동그라미 안의 숫자가 정답이에요.';
  await loadPrintFont(title+subjects.join('')+note+'정답표 각 문항 점수');
  pdf.setTitle(title);pdf.setCreator('Yu: study');
  pdf.setSubject(rows.map(r=>r.label+' = '+r.answer).join('\n'));
  await text('Yu: study   /   정답표',left,24,15,true);
  await text(sheet.title,left,49,9);
  line(72,1,.16);
  let end=0;
  for(const [i,subject] of subjects.entries()){
    const top=large?96+i*333:subjects.length===3?92+i*222:84+i*172;
    await text(subject,left,top,large?14:12,true,80);
    await text('1~'+per+'번',left+64,top+2,large?11:9,false,80);
    if(large)await text('정답 ______ / '+per+'      점수 ______ / 100',left+width-174,top+2,10,false,174);
    const rowHeight=large?(subjects.length===1?74:49):subjects.length===3?(per===25?34:per===20?41:61):per===25?25:per===20?29:40;
    const first=top+(large?34:25);
    for(let n=0;n<per;n++){
      const row=rows[i*per+n],x=left+col*(n%5),y=first+Math.floor(n/5)*rowHeight;
      if(row.subject!==subject||row.number!==n+1)throw Error('정답표 순서를 확인하세요.');
      if(n%5===0)line(y,.5,.7);
      const center=y+rowHeight/2;
      number(String(row.number),x+col*.25,center,normal,large?13:10,.23);
      const cx=x+col*.65;
      if(row.answer==='*')number('*',cx,center+2,bold,15,.12);
      else{
        main.drawCircle({x:cx,y:A4.height-center,size:large?11:8.2,color:gray(.16)});
        number(row.answer,cx,center,bold,large?13:10.5,1);
      }
    }
    end=first+Math.ceil(per/5)*rowHeight;
    line(end,.65,.4);
  }
  await text(note,left,large?end+22:781,large?10:9);
  if(flagged.length){
    const {handout}=await import('./handout.js');
    const extra=await handout('정답 확인 · '+sheet.title,flagged.map(r=>r.entry));
    const source=await lib.PDFDocument.load(await extra.arrayBuffer());
    for(const page of await pdf.copyPages(source,source.getPageIndices()))pdf.addPage(page);
  }
  return new File([await pdf.save()],title+'.pdf',{type:'application/pdf'});
}
