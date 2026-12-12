import {practiceQuestion} from './practice-paper.js';
import {bankQuestions} from './official-bank.js';
import {linkedCardGroup} from './library-card.js';
import {localAnswers,printedAnswerTable,questionAnswer} from './reading-answers.js';
import {printedSolutionPages} from './printed-pages.js';
import {paperDisplayTitle} from './library-labels.js';
import {transaction} from './db.js';
import {supplementaryKeyHash} from './official-supplement.js';

// Only identifiers, coverage and linkage are exported. The answer values, notes
// and the user's grading history stay on the device.
export async function deviceInventory(s,docs,index,materials,{active,progress}){
  const fileKeys=new Set(await transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done)));
  const manual=new Map();
  for(const q of s.questions){
    if(!q.solution?.answer)continue;
    if(!manual.has(q.doc))manual.set(q.doc,[]);
    manual.get(q.doc).push([q.number,String(q.solution.answer).trim()]);
  }
  const papers=[];
  for(const [i,d] of docs.entries()){
    if(!active())return;
    const p=index.paperFor(d),group=linkedCardGroup(d,index,materials),notes=index.notesFor(d);
    const localIds=new Set([d.id,...index.originalsFor(d).map(f=>f.id)]);
    if(p)localIds.add(p.id);
    const byNumber=new Map(),issues=[];
    for(const doc of localIds)for(const [n,value] of manual.get(doc)||[]){
      if(!byNumber.has(n))byNumber.set(n,new Set());
      byNumber.get(n).add(value);
    }
    let bank=[],linked=new Map();
    try{if(p)bank=await bankQuestions(p)}catch{issues.push('저장된 문제은행 파일 확인 필요')}
    if(!bank.length||bank.some(q=>!q.answer)||bank.length<(p?.count||d.count)){
      try{linked=await localAnswers(d,group)}catch{issues.push('연결 정답 PDF 읽기 확인 필요')}
    }
    const total=p?.count||d.count||0,rows=new Map(bank.map(q=>[q.number,q]));
    const answer=[],review=[],readable=[],personal=[],withOptions=[],unresolved=[];
    for(let n=1;n<=total;n++){
      const choices=byNumber.get(n),bankRow=rows.get(n);
      const slot=[...(notes.get(n)?.values()||[])];
      const a=questionAnswer(bankRow,linked.get(n),choices,practiceQuestion(d,n),slot);
      if(a?.answer)answer.push(n);
      if(/검토|가답안|사이트 수록|사용자|제시 답/.test(a.status||''))review.push(n);
      if(slot.some(note=>note.body?.trim()))readable.push(n);
      if(slot.some(note=>note.personalExplanation&&note.body?.trim()))personal.push(n);
      if(slot.some(note=>note.options?.length&&note.options.every(o=>o.reason?.trim()&&['O','X'].includes(o.ox))))withOptions.push(n);
      if(bankRow?.warnings?.length)unresolved.push(n);
    }
    const hold=index.holds.get(d.id);
    let printed;
    if(!p)try{printed=await printedAnswerTable(d,group)}catch{issues.push('인쇄 원문 번호 정답표 확인 필요')}
    let solution;
    if(printed)try{solution=await printedSolutionPages(d,group,printed)}catch{issues.push('원문 번호별 해설 PDF 쪽 확인 필요')}
    papers.push({id:d.id,bankId:p?.id||null,title:paperDisplayTitle(d),filename:d.filename||null,
      pdfHash:d.hash||null,bankPdfHash:p?.pdfHash||null,
      ...(index.local.get(d.id)?.verifiedPages?{verifiedOriginalPages:index.local.get(d.id).verifiedPages}:{}),
      subject:d.subject,year:d.year,exam:d.exam,form:d.form,round:d.round,schedule:d.schedule,track:p?.track,
      count:total,countConfirmed:Boolean(p||d.countKnown||d.countLocked),answerNumbers:answer,reviewNumbers:review,
      ...(printed?{printedAnswerNumbers:[...printed.numbers.keys()].sort((a,b)=>a-b),printedAnswerStatus:printed.status}:{}),
      ...(solution?{printedExplanationPages:[...solution.pages].map(([number,page])=>({number,page,documentId:solution.id}))}:{}),
      explanationNumbers:readable,personalExplanationNumbers:personal,verdictNumbers:withOptions,bankWarningNumbers:unresolved,
      answerPdfIds:(group?.answers||[]).map(a=>a.id),bankAnswerPdf:fileKeys.has(p?.answerHash||supplementaryKeyHash(p)),
      solutionPdfIds:(group?.solutions||[]).map(a=>a.id),linkedDocumentIds:[...localIds],
      answerPdfLink:group?.status?.answers,solutionPdfLink:group?.status?.solutions,
      hold:hold?.reason,candidatePaperIds:hold?.candidates?.map(c=>c.id),issues});
    if(i%12===0){progress(i+1,docs.length);await new Promise(resolve=>setTimeout(resolve,0))}
  }
  return papers;
}
