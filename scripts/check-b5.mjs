// Author-side release check. Only public labels and counts are printed.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {PDFDocument} from 'pdf-lib';
import {b5Catalog} from '../src/b5-types.js';
import {readDrillPack} from '../src/drill-pack.js';
import {practiceFormat,validatePractice,editionKey,paperKey} from '../src/practice-paper.js';
import {validateLessons} from '../src/practice-lessons.js';
import {versionOf} from '../src/practice-versions.js';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const invalid=reason=>{throw Error(reason)};
// A shared print crop may hold just a Korean instruction for independent
// English prompts. Keep the mandatory E17 check for even a short shared
// reading, including a direction followed by any passage text.
function directionOnly(subject,text){
  return subject==='영어'&&/^밑줄친부분(?:에들어갈말로가장적절한것은|중어법상옳지않은것은)\?$/.test(
    text.normalize('NFKC').replace(/\s/g,''));
}
export async function checkBundle(data){
  if(data?.format==='yu-study-drill'){
    const notes=await readDrillPack(JSON.stringify(data));
    return [{subject:data.subject,count:notes.length,types:new Set(notes.map(n=>n.b5[0])).size,kind:'훈련'}];
  }
  if(data?.format!==practiceFormat||![1,2,3].includes(data.version)||!Array.isArray(data.papers)||
    !data.papers.length||data.papers.length>(data.version===1?2:100))invalid('모의고사 형식을 확인하세요.');
  const out=[],keys=new Set(),editions=new Set();
  for(const item of data.papers){
    const p=validatePractice(item?.paper);
    if(p.b5Version!==1)invalid(p.subject+' · 새 시험지는 풀이법 유형표가 필요합니다.');
    for(const q of p.questions){
      const paired=p.subject==='국어'?'R12':'E17';
      if(q.passage&&!directionOnly(p.subject,q.passage)&&!q.b5.includes(paired))
        invalid(p.subject+' '+q.number+'번 · 공통 지문 유형 '+paired+'을 연결하세요.');
    }
    if(keys.has(paperKey(p))||data.version===1&&(versionOf(p)>1||editions.size&&!editions.has(editionKey(p))))
      invalid('과목과 회차가 중복되거나 묶음 구성이 다릅니다.');
    keys.add(paperKey(p));editions.add(editionKey(p));
    if(sha(JSON.stringify(p))!==item.paperHash)invalid('문항·정답·유형 확인 번호가 다릅니다.');
    if(typeof item.pdf!=='string'||!item.pdf.startsWith('JVBERi0')||item.pdf.length>16000000)
      invalid('제작 검사는 전체 원본 PDF를 포함한 파일로 진행하세요.');
    const bytes=Buffer.from(item.pdf,'base64');
    if(sha(bytes)!==item.pdfHash)invalid('PDF 확인 번호가 다릅니다.');
    const pdf=await PDFDocument.load(bytes);
    if(pdf.getPageCount()!==p.pages||pdf.getPages().some(pg=>Math.abs(pg.getWidth()-595.28)>2||Math.abs(pg.getHeight()-841.89)>2||pg.getRotation().angle%180))
      invalid('A4 크기와 쪽수를 확인하세요.');
    if(data.version===3&&!item.lessons)invalid('회차별 상세 해설이 필요합니다.');
    if(item.lessons!==undefined||item.lessonHash!==undefined){
      validateLessons({practicePaper:p,practiceHash:item.paperHash,hash:item.pdfHash,practiceLessons:item.lessons,lessonHash:item.lessonHash});
      if(sha(JSON.stringify(item.lessons))!==item.lessonHash)invalid('해설 확인 번호가 다릅니다.');
    }
    out.push({subject:p.subject,round:p.round,count:p.questions.length,types:new Set(p.questions.map(q=>q.b5[0])).size,
      kind:'동형',lessons:!!item.lessons});
  }
  return out;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const path=process.argv[2];
    if(path==='--catalog')for(const t of b5Catalog)console.log([t.code,t.subject,t.number,t.title,t.page].join('\t'));
    else if(path){
      const input=await readFile(path);
      if(input.length>64*1024*1024)invalid('회차를 나누어 검사하세요.');
      const data=JSON.parse(input.toString('utf8').replace(/^\uFEFF/u,''));
      console.table(await checkBundle(data));
    }else invalid('node scripts/check-b5.mjs --catalog 또는 파일 경로');
  }catch(error){console.error(error instanceof SyntaxError?'JSON 형식을 확인하세요.':error.message);process.exitCode=1}
}
