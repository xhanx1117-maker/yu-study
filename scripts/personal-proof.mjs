import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {testServer} from './test-server.mjs';

const require=createRequire(import.meta.url),webkit=process.env.YU_TEST_ENGINE==='webkit';
const engine=require('playwright')[webkit?'webkit':'chromium'],server=testServer({sourceModules:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await engine.launchPersistentContext('',{headless:true,...(webkit?{}:{executablePath:process.env.YU_BROWSER})});
try{
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port+'/seed.html');
  const result=await page.evaluate(async()=>{
    const {initial,validate}=await import('/proof-src/model.js'),db=await import('/proof-src/db.js');
    const {inspectPersonalPackage,applyPersonalPackage}=await import('/proof-src/personal-package.js');
    const {history,undoLastReplacement,recoveryZip,personalRecoveryFile}=await import('/proof-src/personal-recovery.js');
    const {makeZip}=await import('/proof-src/archive-zip.js');
    const s=initial(),paperId='PRB-1111111111111111',blobs=[];
    async function saveFile(text){const blob=new Blob([text]),key=await db.hash(blob);blobs.push([key,blob]);return key}
    const paperHash=await saveFile('synthetic original'),answerHash=await saveFile('independent synthetic final key');
    const parts=['','가상 문장의 적절한 표현은?','','대상과 일치한다.','대상과 다르다.','','',''];
    const rows=[1,2].map(number=>({id:paperId+'-Q'+number,number,parts,answer:'1',status:'공개 정답',group:'',warnings:[],source:'정답표'}));
    const contentHash=await saveFile(JSON.stringify(rows)),pureHash=await saveFile('synthetic solution-only PDF'),mixedHash=await saveFile('synthetic mixed original');
    const props={subject:'국어',form:'가',year:'2026',exam:'국가직 9급',count:2,scanned:true,countKnown:true};
    const exclusiveRole={paper:paperHash,subject:'국어',kind:'해설지',allow:true,exam:'국가직',grade:'9급',year:'2026',
      form:'가',sourceForm:'가',cohort:'',schedule:'',recruitmentYear:'',role:'해설 전용',reason:''};
    const {dedicatedSolution}=await import('/proof-src/personal-recovery.js');
    if(dedicatedSolution({type:'해설지',classificationLocked:true,linkEvidence:[{...exclusiveRole,role:'강사 문항별 해설지'}]}))throw Error('분류만 확정한 혼합 자료 보호 오류');
    s.officialPapers=[{...props,id:paperId,examId:'EXM-2026-TEST',subjectCode:'k',subjectName:'국어',sourceExam:'국가직 9급',title:'가상 시험',contentHash,available:2,pdfHash:paperHash,answerHash}];
    s.documents=[{...props,id:'paper',title:'가상 시험',type:'기출문제지',hash:paperHash,officialPaperId:paperId,solutionIds:['pure','mixed']},
      {...props,id:'pure',title:'가상 해설집',type:'해설지',filename:'설명.pdf',hash:pureHash,linkEvidence:[exclusiveRole],classificationLocked:true,session:'placeholder'},
      {...props,id:'mixed',title:'혼합 원본',type:'문제·해설 혼합',hash:mixedHash}];
    s.sessions=[{id:'paper-study',doc:'paper',date:'2026-11-30'},{id:'placeholder',doc:'pure',date:'2026-11-30'}];
    s.questions=[{id:'paper#1',doc:'paper',number:1,regions:[],secondary:[],status:'미복습',memo:'보존 메모',solution:{answer:'1',text:'구해설',doc:'pure',page:1}}];
    s.events=[{id:'e',q:'paper#1',session:'paper-study',number:1,date:'2026-11-30'}];
    const note={id:'old',revision:'r',parents:[],kind:'explanation',title:'기존 해설',body:'이전 설명',questionIds:['paper#1'],officialIds:[],sources:[],created:new Date().toISOString()};
    s.studyNotes=[note,{...note,id:'card',kind:'conceptCard'}];
    await db.change(()=>s,blobs);
    const item=q=>({kind:'explanation',questionIds:[q.id],subject:'국어',paperId,number:q.number,form:'가',sourceParts:q.parts,answer:'1',title:'직접 쓴 해설',body:'문장별 비교',
      options:[{number:1,ox:'O',reason:'조건을 충족한다.'},{number:2,ox:'X',reason:'범위가 달라진다.'}],sources:['가상 원문 대조'],asOf:'2026-11-30',checkedAt:'2026-11-30'});
    const encode=items=>new Blob([JSON.stringify({format:'yu-study-personal-explanations',version:1,asOf:'2026-11-30',items})]);
    const zip=new File([await makeZip(rows.map(q=>({path:'batches/'+q.number+'.json',blob:encode([item(q)])})))],'fixture.zip');
    const plan=await inspectPersonalPackage(zip);
    const stop=new AbortController();
    try{await applyPersonalPackage(plan,{signal:stop.signal,progress:()=>stop.abort()})}catch(e){if(e.name!=='AbortError')throw e}
    const partial=await db.state(),firstPDF=await db.get('files',pureHash);
    const resume=await inspectPersonalPackage(zip),stored=await applyPersonalPackage(resume);
    const duplicate=await inspectPersonalPackage(zip);
    const finished=await db.state(),oldFileRemoved=!(await db.get('files',pureHash)),keyPresent=Boolean(await db.get('files',answerHash));
    validate(finished);
    const {resourceIndex}=await import('/proof-src/study-resources.js');
    const slot=resourceIndex(finished).notesFor(finished.documents.find(d=>d.id==='paper')).get(1);
    const visibleManual=[...slot.values()].some(n=>n.origin==='사용자'&&n.body==='구해설');
    const historyCount=(await history()).length;
    const recovery=new File([await (await recoveryZip()).arrayBuffer()],'recovery.zip');
    await db.transaction(['meta'],'readwrite',({meta})=>{
      for(const key of ['personal-history:','personal-recovery:','personal-file:'])meta.delete(IDBKeyRange.bound(key,key+'\uffff'));
    });
    const imported=await personalRecoveryFile(recovery);await imported.install();await imported.install();
    await undoLastReplacement();await undoLastReplacement();const restored=await db.state();validate(restored);
    const supplement=new File([encode(rows.map(q=>({...item(q),onlyIfMissing:true})))],'supplement.json');
    const supplementalPlan=await inspectPersonalPackage(supplement);
    for(const {note,guard} of supplementalPlan.batches.flat()){
      const {id,...content}=note;
      const oldInput=JSON.stringify([content,guard.bank||'',guard.contentHash||guard.localHash]);
      if(id!==await db.hash(new Blob([oldInput])))throw Error('기존 설치본의 해설 식별자와 다릅니다.');
    }
    const badRow={...item(rows[1]),answer:'2',onlyIfMissing:true};
    const badFile=new File([encode([item(rows[0]),badRow])],'needs-review.json');
    const failed=await inspectPersonalPackage(badFile);
    const retried=await inspectPersonalPackage(supplement,{retryIds:failed.retryable});
    if(failed.retryable.size!==1||!failed.retryable.has(rows[1].id)||retried.added!==1||
       retried.batches.flat().some(r=>r.id!==rows[1].id))throw Error('보류 문항 선택 재검사 실패');
    const supplementalResult=await applyPersonalPackage(supplementalPlan);
    const supplemented=await db.state(),repeat=await inspectPersonalPackage(supplement);
    if(supplementalResult.added!==1||supplementalResult.held!==1||supplementalResult.removedDocuments||
       supplementalResult.removedNotes||repeat.duplicate!==1||supplementalPlan.changed||
       !supplemented.studyNotes.some(n=>n.id==='old')||supplemented.questions[0].solution.doc!=='pure'||
       !await db.get('files',pureHash))throw Error('누락 전용 해설 추가·기존 자료 보존 검사 실패');
    await db.change(a=>{Object.assign(a.studyNotes.find(n=>n.id==='old'),{editedByUser:true,body:'기억할 판단 근거',revision:'edited-revision'})});
    const protectedPlan=await inspectPersonalPackage(zip);await applyPersonalPackage(protectedPlan);
    const afterEdit=await db.state();
    return {editHeld:protectedPlan.issues.some(reason=>reason.includes('직접 수정')),editBody:afterEdit.studyNotes.find(n=>n.id==='old')?.body,
      plan:[plan.added,plan.changed],partial:partial.studyNotes.filter(n=>n.personalExplanation).length,firstPDF:Boolean(firstPDF),
      stored,duplicate:duplicate.duplicate,historyCount,removed:!finished.documents.some(d=>d.id==='pure'),mixed:finished.documents.some(d=>d.id==='mixed'),
      oldFileRemoved,keyPresent,visibleManual,question:finished.questions[0],oldRestored:restored.studyNotes.some(n=>n.id==='old'),card:finished.studyNotes.some(n=>n.id==='card'),
      events:finished.events.length,restoredLink:restored.questions[0].solution.doc,restoredPDF:await (await db.get('files',pureHash)).text()};
  });
  assert.deepEqual(result.plan,[1,1]);assert.equal(result.partial,1);assert.ok(result.firstPDF);
  assert.equal(result.stored.added,1);assert.equal(result.duplicate,2);assert.equal(result.historyCount,2);
  for(const key of ['removed','mixed','oldFileRemoved','keyPresent','oldRestored','card'])assert.ok(result[key],key);
  assert.equal(result.question.memo,'보존 메모');assert.equal(result.question.solution.answer,'1');assert.equal(result.question.solution.text,'구해설');
  assert.ok(result.visibleManual);assert.ok(result.editHeld);assert.equal(result.editBody,'기억할 판단 근거');
  assert.equal(result.events,1);assert.equal(result.restoredLink,'pure');assert.equal(result.restoredPDF,'synthetic solution-only PDF');
  console.log('private package ZIP, exact binding, interrupted resume, atomic old PDF backup/recovery, retained mixed/key/memo/history and duplicate import verified');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
