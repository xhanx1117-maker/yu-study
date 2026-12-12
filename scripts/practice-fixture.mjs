import {createHash} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
const sha=data=>createHash('sha256').update(data).digest('hex');

// Intentionally meaningless test data. A real practice set is never shipped.
export async function practiceFixture(){
  const papers=[];
  for(const [i,subject] of ['국어','영어'].entries()){
    const pdf=await PDFDocument.create(),questions=[];
    let page;
    const shared={page:1,x:.05,y:.03,w:.42,h:.05,shared:true};
    for(let n=1;n<=25;n++){
      const slot=(n-1)%5;if(!slot)page=pdf.addPage([595,842]);
      if(n===1)page.drawText('Sample group '+i,{size:11,x:40,y:795});
      const y=90+slot*127,prompt='Sample prompt '+i+' / '+n;
      page.drawText(prompt,{size:11,x:40,y:842-y-16});
      page.drawText('A    B    C    D',{size:11,x:40,y:842-y-44});
      questions.push({number:n,prompt,kind:'예시 유형',choices:['A','B','C','D'],
        answer:String((i+n-1)%4+1),solution:'예시 해설 '+i+'-'+n,optionReasons:['예시 A','예시 B','예시 C','예시 D'],
        ...(n<=2?{passage:'Sample group '+i,underlines:[[0,6],[16,22]]}:{}),regions:[...(n<=2?[shared]:[]),{page:pdf.getPageCount(),x:.05,y:y/842,w:.42,h:.08}]});
    }
    const bytes=await pdf.save(),paper={series:'예시 세트',round:1,subject,pages:pdf.getPageCount(),questions};
    papers.push({paper,pdf:Buffer.from(bytes).toString('base64'),paperHash:sha(JSON.stringify(paper)),pdfHash:sha(bytes)});
  }
  return {format:'yu-study-practice',version:1,papers};
}
