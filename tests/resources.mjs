import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceIndex,orderedQuestionsMatch,answerCoverage,inventorySources} from '../src/study-resources.js';
import {relatedEntries,recoveryEvidence,topicWords} from '../src/related-study.js';
import {answerStatus,linkedCardGroup,paperCard,paperCardStatus} from '../src/library-card.js';
import {materialIndex} from '../src/materials.js';
import {explanationState} from '../src/question-reading.js';
import {lawContext} from '../src/study-exchange.js';
const hash='a'.repeat(64),other='b'.repeat(64),id='PRB-1000000000000000',today='2026-02-10T00:00:00Z';
const p={id,examId:'EXM-2026-1',subject:'행정학',exam:'국가직 9급',year:'2026',form:'가',count:2,pdfHash:hash,contentHash:other};
const doc={id:'old-id',subject:p.subject,year:p.year,exam:'국가직',grade:'9급',type:'시험지',count:20,hash};
const base=(documents=[],officialPapers=[p])=>({documents,officialPapers,questions:[],sessions:[],reviews:[],studyNotes:[]});
test('device export identifies unlisted catalog papers and private solution files without restoring them',()=>{
  const stored={...doc,deleted:true};
  const solution={id:'solution',type:'해설지',hash:other,title:'별도 해설',filename:'해설.pdf'};
  const s=base([stored,solution,{...solution,id:'deleted-file',deleted:true}]);
  s.studyNotes=[{id:'personal',kind:'explanation',personalExplanation:true,questionIds:[p.id+'-Q2'],body:'test-private-body'}];
  const idx=resourceIndex(s),m=materialIndex(s.documents),data=inventorySources(s.documents,idx,m,[]);
  assert.equal(data.unlistedBankPapers[0].id,p.id);assert.equal(data.unlistedBankPapers[0].inTrash,true);
  assert.deepEqual(data.unlistedBankPapers[0].personalExplanationNumbers,[2]);
  assert.deepEqual(data.solutionFiles,[{id:'solution',hash:other,title:'별도 해설',filename:'해설.pdf',linkedPaperIds:[]}]);
  assert.ok(!JSON.stringify(data).includes('test-private-body'));
  assert.deepEqual(inventorySources(s.documents,idx,m,[{bankId:p.id}]).unlistedBankPapers,[]);
  assert.equal(stored.deleted,true);assert.equal(idx.virtual.length,0);
});
test('old unlocked count and matching PDF preserve the local study ID; publication does not imply a commentary',()=>{
  const s=base([doc]),r=resourceIndex(s);
  assert.equal(r.paperFor(doc),p);assert.equal(r.originalFor(p).id,'old-id');assert.deepEqual(r.virtual,[]);assert.equal(r.notesFor(doc).size,0);
  assert.equal(s.documents[0].count,20);assert.equal(s.documents[0].officialPaperId,undefined);
});
test('shared bytes, missing form and locked conflicting counts stay separate; trash remains hidden',()=>{
  const q={...p,id:'PRB-2000000000000000',form:'나'};
  assert.equal(resourceIndex(base([doc],[p,q])).holds.get(doc.id).candidates.length,2);
  const exact={...doc,form:'나'};assert.equal(resourceIndex(base([exact],[p,q])).paperFor(exact),q);
  assert.equal(resourceIndex(base([{...doc,countLocked:true}])).local.size,0);
  assert.equal(resourceIndex(base([{...doc,deleted:true}])).virtual.length,0);
});
test('a proven question order distinguishes forms sharing one PDF, with an exact form as the tiebreaker',()=>{
  const second={...p,id:'PRB-2000000000000000',form:'나',contentHash:'c'.repeat(64)};
  const state=base([doc],[p,second]),proofs=new Set([hash+'|'+second.contentHash]);
  assert.equal(resourceIndex(state,proofs).paperFor(doc),second);
  proofs.add(hash+'|'+p.contentHash);
  assert.equal(resourceIndex(state,proofs).paperFor(doc),undefined);
  const named={...doc,form:'가'};
  assert.equal(resourceIndex(base([named],[p,second]),proofs).paperFor(named),p);
  const trash={...doc,form:'나',deleted:true};
  const resources=resourceIndex(base([trash],[p,second]));
  assert.deepEqual([...resources.trashedPapers],[second.id]);
  assert.deepEqual(resources.virtual.map(d=>d.id),[p.id]);
});
test('confirmed duplicate copies can share notes while retaining each original ID',()=>{
  const copy={...doc,id:'copy',hash:'c'.repeat(64),grade:'9급',form:'가',count:2};
  const s=base([doc,copy]);s.questions.push({id:'old-id#1',doc:doc.id,number:1,solution:{text:'직접 쓴 해설'}});
  s.studyNotes.push({id:'n',kind:'explanation',questionIds:[p.id+'-Q2'],officialIds:[]},{id:'hidden',kind:'explanation',questionIds:[p.id+'-Q1'],hiddenAt:today});
  const r=resourceIndex(s);assert.equal(r.aliases.size,1);assert.equal(r.notesFor(copy).size,2);assert.equal(s.documents.length,2);
});
test('different form requires complete printed questions and all choices in order',()=>{
  const rows=[1,2].map(number=>({number,parts:['','검토할 충분히 긴 가상 질문 '+number,'','첫째 선택 내용','다음 선택 내용','','',''],warnings:[]}));
  const texts=Object.fromEntries(rows.map(q=>[q.number,q.parts.filter(Boolean).join(' ')]));
  assert.equal(orderedQuestionsMatch(p,rows,texts),true);
  assert.equal(orderedQuestionsMatch(p,rows,{1:texts[1]}),false);
  assert.equal(orderedQuestionsMatch(p,rows,{...texts,2:'검토할 충분히 긴 가상 질문 2 다음 선택 내용 첫째 선택 내용'}),false);
  const variant={...doc,hash:'c'.repeat(64),form:'나',count:2};const s=base([variant]);
  assert.equal(resourceIndex(s).local.size,0);assert.equal(resourceIndex(s).holds.size,1);
  assert.equal(resourceIndex(s,new Set([variant.hash+'|'+p.contentHash])).paperFor(variant),p);
});
test('preliminary, disputed, final and absent are independent counts',()=>{
  assert.deepEqual(answerCoverage([{status:'공개 정답',answer:'2'},{status:'가답안',answer:'1'},{status:'검토 필요',answer:'1'},{status:'미확보',answer:''}]),{final:1,preliminary:1,review:1,missing:1});
  assert.deepEqual(lawContext(undefined),undefined);assert.throws(()=>lawContext({status:'검토 완료',current:'근거',checkedAt:'2026-02-30'}));
});
test('related questions exclude the source sitting and other subjects; repeat mastery needs dated evidence',()=>{
  const q={id:'original',subject:'행정학',examId:'one',group:'a',words:topicWords('공공조직 예산편성')};
  const row={id:'other',number:1,group:'b',words:q.words,title:'예시'};
  const tags=new Map();const b={...p,examId:'two'};
  const compared=relatedEntries(q,[{paper:b,row},{paper:{...b,subject:'영어'},row},{paper:{...b,examId:'one'},row}],tags);
  assert.equal(compared.length,1);assert.match(compared[0].reason,/공통 용어/);
  const d2={...doc,id:'otherdoc',year:'2025',hash:'d'.repeat(64)},s=base([doc,d2],[]);
  const first={id:doc.id+'#1',doc:doc.id,number:1,theme:'budget'},second={id:d2.id+'#1',doc:d2.id,number:1,theme:'budget'};s.questions=[first,second];
  const rows=[{doc,question:first,id:first.id,latest:'2026-02-01T00:00:00Z'}];
  s.sessions=[{doc:d2.id,grading:{confirmed:false,total:1,wrong:[],updated:today}}];s.reviews=[{q:first.id,outcome:'정답',date:today}];
  assert.deepEqual(recoveryEvidence(s,rows,resourceIndex(s)),{same:1,transfer:0,total:1});
  s.sessions[0].grading.confirmed=true;assert.equal(recoveryEvidence(s,rows,resourceIndex(s)).transfer,1);
  d2.year=doc.year;s.officialPapers=[p];assert.equal(recoveryEvidence(s,rows,resourceIndex(s)).transfer,0);
});

test('compact answer action preserves mixed verification, missing originals and manual answers',()=>{
  assert.equal(answerStatus(p,{present:20,final:14,review:6}), '정답 검토 6문항');
  assert.equal(answerStatus(p,{present:1,preliminary:1}), '가답안');
  assert.equal(answerStatus(p,{present:1,final:1}), '정답 일부');
  assert.equal(answerStatus(p,{present:0,review:6}), '정답 검토');
  assert.equal(answerStatus(p,{present:0,missing:2}), '정답 미등록');
  assert.equal(answerStatus(null,null,[],false,{candidates:[p]}), '정답 연결 확인');
  assert.equal(answerStatus(null,null,[],true), '정답 등록');
  assert.equal(answerStatus(p,{unreadable:true}), '정답 확인');
  assert.equal(answerStatus(p,{present:0},[{id:'key'}]), '정답 PDF');
});

test('national 2017 regular and second sitting resolve independently; conflicting bytes and converted copies stay on hold',()=>{
  const regular={...p,year:'2017',subject:'행정법',form:'나'},extra={...regular,id:'PRB-2000000000000000',examId:'EXM-2017-98',exam:'생활안전분야 9급 공개경쟁채용시험',pdfHash:'e'.repeat(64)};
  const regularDoc={...doc,year:'2017',subject:'행정법총론',form:'책형 나',count:2};
  const lateDoc={...regularDoc,id:'late',hash:extra.pdfHash,filename:'2017_국가직9급_하반기_행정법총론_나형_문제.pdf'};
  const ambiguous={...regularDoc,id:'ambiguous',hash:'c'.repeat(64)};
  const wrong={...regularDoc,id:'wrong',hash:extra.pdfHash,form:'마'};
  const converted={...lateDoc,id:'converted',hash:'f'.repeat(64),title:'혼합문제 변환'};
  const metaOnly={...lateDoc,id:'meta',hash:'1'.repeat(64)};
  const r=resourceIndex(base([regularDoc,lateDoc,ambiguous,wrong,converted,metaOnly],[regular,extra]));
  assert.equal(r.paperFor(regularDoc),regular);assert.equal(r.paperFor(lateDoc),extra);
  assert.equal(r.paperFor(metaOnly),extra);
  for(const d of [ambiguous,wrong,converted]){
    assert.equal(r.paperFor(d),undefined);assert.ok(r.holds.has(d.id));
  }
  const misnamed={...regularDoc,hash:extra.pdfHash,form:'나',schedule:'정규'};
  assert.equal(resourceIndex(base([misnamed],[regular,extra])).paperFor(misnamed),undefined);
});

test('byte-identical local copies share display information only with matching exam and booklet',()=>{
  const first={...doc,id:'first',form:'가',count:2},second={...first,id:'second'},other={...first,id:'other',form:'나'};
  const noBooklet={...first,id:'no-booklet',form:''},s=base([first,second,other,noBooklet],[]);
  s.questions.push({id:'second#1',doc:'second',number:1,solution:{answer:'2',text:'저장한 해설'}});
  const r=resourceIndex(s);
  assert.deepEqual([...r.exactCopies],[['second','first']]);
  assert.deepEqual(r.originalsFor(first),[first,second]);
  assert.equal(r.hasManualAnswers(first),true);
  assert.equal(r.hasManualAnswers(other),false);
  assert.equal(r.notesFor(first).get(1).size,1);
  assert.equal(s.questions[0].id,'second#1');
});

test('a verified copy can supply the original answer PDF while explicit unlink overrides it',()=>{
  const first={...doc,id:'first',form:'가',count:2},copy={...first,id:'copy',answerIds:['key']};
  const key={...first,id:'key',type:'정답지',hash:'c'.repeat(64)},s=base([first,copy,key],[]);
  const r=resourceIndex(s);
  assert.deepEqual(linkedCardGroup(first,r,materialIndex(s.documents)).answers,[key]);
  first.answerIds=[];
  assert.deepEqual(linkedCardGroup(first,r,materialIndex(s.documents)).answers,[]);
  assert.deepEqual(copy.answerIds,['key']);
});

test('library separates linked PDFs, independent review holds and readable question counts',()=>{
  const original={...doc,form:'가',countKnown:true};
  const key={...original,id:'key',type:'정답지',authority:'공식',answerEdition:'최종'};
  const solution={...original,id:'sol',type:'해설지'};
  const describe=(paper,files,bodyNumbers=[])=>{
    const s=base([paper,...files],[]);
    for(const number of bodyNumbers)s.questions.push({id:paper.id+'#'+number,doc:paper.id,number,solution:{text:'문항별 본문'}});
    const idx=resourceIndex(s),group=materialIndex(s.documents).groupFor(paper.id);
    return {group,card:paperCard(paper,group,false,idx,new Map(),'시험지'),detail:paperCardStatus(paper,group,idx,new Map(),{detail:true}),empty:explanationState(idx,paper,group)};
  };
  const candidate={...solution,form:''};
  const first=describe(original,[key,candidate]);
  assert.equal(first.group.status.answers.needsReview,false);
  assert.equal(first.group.status.solutions.needsReview,true);
  assert.match(first.card,/>정답 PDF<\/span>/);
  assert.match(first.card,/>정답·해설<\/button>/);
  assert.equal(first.card.match(/data-resource=/g).length,1);
  assert.doesNotMatch(first.card,/해설 연결 확인/);
  assert.match(first.card,/>해설 미등록<\/span>/);
  assert.match(first.empty,/해설 연결 확인 · 책형 대조 필요/);

  const second=describe(original,[solution,{...key,form:''}]);
  assert.equal(second.group.status.answers.needsReview,true);
  assert.equal(second.group.status.solutions.needsReview,false);
  assert.doesNotMatch(second.card,/정답 연결 확인/);
  assert.match(second.detail,/정답 연결 확인/);
  assert.match(second.card,/>해설 PDF · 문항해설 미등록<\/span>/);
  assert.match(second.empty,/해설 PDF 보유/);
  const onlyPendingKey=describe(original,[{...key,form:''}]);
  assert.equal(onlyPendingKey.empty,'해설 자료 미보유');
  assert.match(onlyPendingKey.card,/해설 미등록/);
  const manualConflict=describe({...original,solutionIds:['sol']},[{...solution,form:'나'}]);
  assert.equal(manualConflict.group.status.solutions.needsReview,true);
  assert.doesNotMatch(manualConflict.card,/해설 연결 확인/);
  assert.match(manualConflict.card,/해설 연결 오류/);
  assert.match(describe({...original,answerIds:['missing']},[]).card,/정답 연결 오류/);
  assert.match(describe(original,[candidate],[1,5,21]).card,/>해설 2\/20<\/span>/);
  assert.doesNotMatch(describe(original,[candidate],Array.from({length:20},(_,i)=>i+1)).card,/해설 연결 확인|해설 20\/20/);
  assert.match(describe(original,[],[1,5,21]).card,/>해설 2\/20<\/span>/);
  assert.doesNotMatch(describe(original,[],Array.from({length:20},(_,i)=>i+1)).card,/해설 20\/20/);
  assert.match(describe({...original,countKnown:false},[],[2]).card,/>해설 1문항<\/span>/);
});

test('the library title keeps the full confirmed round count and shows at most three stars',()=>{
  const file={...doc,title:'가상_시험.pdf',filename:'가상_시험.pdf',countKnown:true};
  const s=base([file],[]),idx=resourceIndex(s);
  const card=count=>paperCard(file,null,false,idx,new Map(),file.title,{completed:count});
  assert.doesNotMatch(card(0),/library-rounds/);
  assert.match(card(1),/aria-label="전체 채점 1회"[^>]*>★<\/span>/);
  assert.match(card(4),/aria-label="전체 채점 4회"[^>]*>★★★<\/span>/);
  assert.match(card(4),/<strong>가상 시험<\/strong>/);
  assert.equal(file.filename,'가상_시험.pdf');
});

test('a verified local question can be read before grading without creating a study record',()=>{
  const first={...doc,form:'A',countKnown:true},copy={...first,id:'second'},otherForm={...first,id:'other-form',form:'B'};
  const deleted={...first,id:'deleted',deleted:true},key={...first,id:'key',type:'정답지'};
  const s=base([first,copy,otherForm,deleted,key],[]);
  const note={id:'n',kind:'explanation',questionIds:['second#2'],body:'해설 본문',localPaperHash:first.hash};
  s.studyNotes.push(note,{...note,id:'changed-pdf',localPaperHash:other},{...note,id:'past-end',questionIds:['second#21']});
  const r=resourceIndex(s);
  assert.deepEqual(r.localSlotFor('second#2'),{id:'second#2',doc:'second',number:2});
  for(const id of ['second#0','second#02','second#21','unknown#1','deleted#1','key#1'])assert.equal(r.localSlotFor(id),undefined);
  assert.deepEqual([...r.notesFor(first).get(2).values()],[note]);
  assert.deepEqual([...r.notesFor(copy).keys()],[2]);
  assert.equal(r.notesFor(otherForm).size,0);
  assert.equal(s.questions.length,0);
});

test('rechecked public commentary needs both exact files, and cannot replace a user link or a conflicting hold',()=>{
  const paper={...doc,year:'2018',exam:'지방직 7급',grade:'7급',form:'A',count:20,countKnown:true,
    hash:'514012e1692487f26f1e1d49ba556a25579b0f814954c23ef48669fbeaff5ccc'};
  const oldCheck={paper:paper.hash,kind:'해설지',subject:'행정학',exam:'지방직',grade:'7급',year:'2018',form:'A',
    sourceForm:'',allow:false,reason:'등록 문제지 지문 20/20개 일치. 시험 단위 해설, 책형·문항번호 연결 검토'};
  const source={...paper,id:'public',hash:'af116e9288feee202f01a131eb6bb1471844966a0b8f6fb1cc1dae7097708cb9',
    form:'',type:'해설지',manifestHeld:true,linkEvidence:[oldCheck]};
  const second={...paper,id:'other-edition',type:'해설지',hash:other};
  const links=(p,s)=>materialIndex([p,s,second]).groupFor(p.id).solutions;
  assert.deepEqual(new Set(links(paper,source)),new Set([source,second]));
  assert.deepEqual(links({...paper,solutionIds:['other-edition']},source),[second]);
  assert.deepEqual(links({...paper,autoLink:false},source),[]);
  for(const update of [{fileMissing:true},{autoLink:false},{form:'B'},{hash:hash},{year:'2019'},{subject:'영어'},
    {classificationLocked:true,exam:'국가직 7급'},{linkEvidence:[{...oldCheck,reason:'선지 순서 불일치'}]}]){
    assert.ok(!links(paper,{...source,...update}).some(f=>f.id===source.id));
  }
  assert.deepEqual(links({...paper,form:'B'},source),[]);
  assert.equal(oldCheck.allow,false);
});

test('a dated solution filename conflicting with its assigned paper flags review and retains manual choices',()=>{
  const paper={...doc,year:'2025',exam:'지방직 9급',grade:'9급',form:'B',count:20};
  const solution={...paper,id:'source',type:'해설지',filename:'260620 지방직 9급_해설.pdf'};
  const automatic=materialIndex([paper,solution]).groupFor(paper.id);
  assert.deepEqual(automatic.solutions,[]);assert.match(automatic.status.solutions.reason,/2026-06-20/);
  const manual={...paper,solutionIds:[solution.id]};
  const assigned=materialIndex([manual,solution]).groupFor(manual.id);
  assert.deepEqual(assigned.solutions,[solution]);assert.equal(assigned.status.solutions.needsReview,true);
  assert.match(assigned.status.solutions.reason,/직접 지정.*2026-06-20/);assert.deepEqual(manual.solutionIds,[solution.id]);
  assert.equal(materialIndex([paper,{...solution,filename:'260620 스캔.pdf'}]).groupFor(paper.id).status.solutions.needsReview,false);
});

test('local cards hide complete answers and notes only after every number is present',()=>{
  const paper={...doc,count:2,countKnown:true},s=base([paper],[]);
  s.questions=[1,2].map(number=>({id:paper.id+'#'+number,doc:paper.id,number,solution:{text:'해설',answer:'1'}}));
  const card=()=>paperCardStatus(paper,materialIndex(s.documents).groupFor(paper.id),resourceIndex(s),new Map());
  assert.match(card(),/data-card-status hidden/);
  s.questions[0].solution.answer='';
  assert.match(card(),/정답 일부 1\/2/);
  s.questions[1].solution.text='';
  assert.match(card(),/해설 1\/2/);
});
