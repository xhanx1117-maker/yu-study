import test from 'node:test';
import assert from 'node:assert/strict';
import {resourceIndex,orderedQuestionsMatch,answerCoverage,inventorySources} from '../src/study-resources.js';
import {relatedEntries,recoveryEvidence,topicWords} from '../src/related-study.js';
import {answerButton,linkedCardGroup} from '../src/library-card.js';
import {materialIndex} from '../src/materials.js';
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
  const label=html=>html.match(/>([^<>]+)<\/button>/)[1];
  assert.equal(label(answerButton(p,{present:20,final:14,review:6})), '정답');
  assert.equal(label(answerButton(p,{present:1,preliminary:1})), '가답안');
  assert.equal(label(answerButton(p,{present:1,final:1})), '정답 일부');
  assert.equal(label(answerButton(p,{present:0,review:6})), '정답 검토');
  assert.equal(label(answerButton(p,{present:0,missing:2})), '정답 미등록');
  assert.equal(label(answerButton(null,null,[],false,{candidates:[p]})), '정답 연결 확인');
  assert.equal(label(answerButton(null,null,[],true)), '정답');
  assert.equal(label(answerButton(p,{unreadable:true})), '정답 확인');
  assert.match(answerButton(p,{present:0},[{id:'key'}]), /data-open-material="key"/);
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
