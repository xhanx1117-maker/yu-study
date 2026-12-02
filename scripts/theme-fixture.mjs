import {createHash} from 'node:crypto';
import {PDFDocument,rgb} from 'pdf-lib';
import {initial} from '../src/model.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const law='행정법',admin='행정학',paperId='PRB-1000000000000001';
export async function themeFixture(){
  const s=initial(),assets=[],bank=new Map();
  const asset=(bytes,type)=>{const data=Buffer.from(bytes),key=sha(data);assets.push({key,type,data:[...data]});return key};
  const textbook=(id,number)=>({id,number,title:'검증 테마 '+number});
  s.books=[{id:'law-book',subject:law,title:'요플 (가상 목차)',themes:[textbook('law-3','03'),textbook('law-1','01'),textbook('law-2','02')]},
    {id:'admin-book',subject:admin,title:'김덕관 요약서 (가상 목차)',parts:[{id:'part-1',title:'PART 1',chapters:[
      {id:'ch-2',title:'CHAPTER 2',themes:[textbook('admin-3','003')]},
      {id:'ch-1',title:'CHAPTER 1',themes:[textbook('admin-2','002'),textbook('admin-1','001')]}]}]}];
  const now=new Date().toISOString();
  for(const [i,year] of ['2023','2025','2026','2022','2027'].entries()){
    const pdf=await PDFDocument.create(),docId='fixture-'+year,exam=i%2?'지방직 9급':'국가직 9급',count=i<3?25:1;
    const d={id:docId,session:'session-'+docId,exam,year,subject:law,form:'가',title:year+' '+exam+' 가상 기출',type:'기출문제지',count,countKnown:true,created:now,detected:{}};
    const rows=[];let page;
    for(let n=1;n<=count;n++){
      const slot=(n-1)%5;if(!slot)page=pdf.addPage([595,842]);
      const y=40+slot*147,stem=n<=2?'공통 발문에서 가상의 선택지를 모두 확인하세요.':'가상 자료 '+year+'년 문항 '+n+'의 설명을 고르세요.';
      const choices=['첫째 문장','둘째 문장',n===2?'공통 지문의 별도 질문':'검토할 셋째 선지','마지막 가상 선택지'];
      page.drawText(n+'. Source '+year+' / Question '+n,{size:11,x:35,y:842-y-16});
      page.drawRectangle({x:230,y:842-y-30,width:12,height:12,color:rgb((32+i*48)/255,(20+n*8)/255,128/255)});
      page.drawText('A   B   C   D',{size:10,x:35,y:842-y-35});
      const text=n+'. '+stem+' '+choices.map((v,k)=>'①②③④'[k]+v).join(' ');
      d.detected[n]={text,reviewed:true,regions:[{page:Math.ceil(n/5),x:.05,y:y/842,w:.42,h:.058}]};
      const primary='law-'+((n-1)%3+1);
      s.questions.push({id:docId+'#'+n,doc:docId,number:n,regions:[],secondary:n===1?['law-3']:[],theme:primary,status:'미복습',memo:''});
      rows.push({id:paperId+'-Q'+n,number:n,parts:['',stem,'',...choices,''],answer:n===1?'2':'',source:'가상 자료',status:n===1?'공개 정답':'미확보',warnings:[],group:n<=2?'shared-passage':''});
    }
    d.hash=asset(await pdf.save(),'application/pdf');s.documents.push(d);s.sessions.push({id:d.session,doc:d.id,date:now});
    if(i===0){
      d.officialPaperId=paperId;const contentHash=asset(JSON.stringify(rows),'application/json');
      s.officialPapers=[{id:paperId,examId:'EXM-2023-01',subjectCode:'1',subjectName:law,subject:law,year,exam,sourceExam:exam,form:d.form,count,available:count,title:d.title,pdfHash:d.hash,answerHash:'',contentHash}];bank.set(paperId,rows);
      s.documents.push({...d,id:'fixture-alias',session:'alias-session',officialPaperId:undefined});
    }
  }
  const p={...s.officialPapers[0],id:'PRB-2000000000000002',title:'가상 미분류 문제은행',year:'2024',count:1,available:1,pdfHash:'',examId:'EXM-2024-02'};
  const q={...bank.get(paperId)[0],id:p.id+'-Q1',answer:'',status:'미확보',group:''};
  p.contentHash=asset(JSON.stringify([q]),'application/json');s.officialPapers.push(p);bank.set(p.id,[q]);
  const d=s.documents[0];s.sessions[0].grading={confirmed:true,total:d.count,wrong:[],details:{},updated:now};
  s.outputLog=[{id:'synthetic-output',type:'문제지',at:now,count:1,subjects:[law],questions:[d.id+'#2']}];
  return {s,assets,bank};
}

// Decode the unique colored square printed inside each synthetic source question.
// This verifies the literal PDF pages independently of their database mapping.
export async function readPrintedPages(key){
  const {get}=await import('/proof-src/db.js'),{openPdf}=await import('/proof-src/pdf.js');
  const pdf=await openPdf(await get('files',key)),years=['2023','2025','2026'];
  const questions=[];
  try{
    for(let n=1;n<=pdf.numPages;n++){
      const p=await pdf.getPage(n),view=p.getViewport({scale:1}),canvas=document.createElement('canvas');
      if(Math.abs(view.width-595.28)>.1||Math.abs(view.height-841.89)>.1)throw Error('Expected a portrait A4 sheet.');
      canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
      const ctx=canvas.getContext('2d',{willReadFrequently:true});await p.render({canvasContext:ctx,viewport:view}).promise;
      const {data}=ctx.getImageData(0,0,canvas.width,canvas.height),markers=new Map();
      for(let y=0;y<canvas.height;y+=2)for(let x=0;x<canvas.width;x+=2){
        const i=(y*canvas.width+x)*4;
        if(Math.abs(data[i+2]-128)>1)continue;
        const year=Math.round((data[i]-32)/48),number=Math.round((data[i+1]-20)/8);
        if(year<0||year>=years.length||number<1||number>25||Math.abs(data[i]-(32+year*48))>1||Math.abs(data[i+1]-(20+number*8))>1)continue;
        const id=years[year]+'#'+number,mark=markers.get(id)||{id,x,y,count:0};mark.count++;markers.set(id,mark);
      }
      questions.push(...[...markers.values()].filter(m=>m.count>=6).sort((a,b)=>Number(a.x>=canvas.width/2)-Number(b.x>=canvas.width/2)||a.y-b.y).map(m=>m.id));
      p.cleanup();canvas.width=canvas.height=1;
    }
    return {questions,pages:pdf.numPages};
  }finally{await pdf.destroy()}
}
