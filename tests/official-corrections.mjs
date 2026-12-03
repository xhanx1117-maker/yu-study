import test from 'node:test';
import assert from 'node:assert/strict';
import {withPublishedAnswers,currentAnswerSummary,sharedOriginal,detachedFinalKey} from '../src/official-corrections.js';

test('June 2025 commissioned booklets use their printed B row and keep the original text review',()=>{
  const paper={id:'PRB-C2D61BD876BE53C7',examId:'EXM-2025-43',sourceExam:'제1회 지방직공무원 시험(시도교육청)',
    subject:'영어',year:'2025',form:'B',count:20,answerHash:'',
    pdfHash:'00dd502f95eb5ea6c86ba5f65c48853ce64ed5f477821e092c2b0e8b00742a50',
    contentHash:'816827edc3c26029e705e4f415a64e6ae68493cc97035e38e30ba56fbfebc7a0'};
  const row={id:paper.id+'-Q1',number:1,answer:'2',source:'정답가안',status:'가답안',crosscheck:'',warnings:['PROVISIONAL_ANSWER']};
  assert.equal(withPublishedAnswers(paper,[row])[0].status,'공개 정답');
  const input={...row,status:'검토 필요',warnings:['FEW_CHOICES','PROVISIONAL_ANSWER']};
  const [review]=withPublishedAnswers(paper,[input]);
  assert.equal(review.status,'검토 필요');
  assert.deepEqual(review.warnings,['FEW_CHOICES']);
  assert.match(review.crosscheck,/4742.*1쪽 연번 14/);
  assert.equal(detachedFinalKey(paper,review),'e682bc133de8deaf118810da3b403510eca3c03551488388bb8c632c214d627d');
  assert.equal(detachedFinalKey(paper,{...review,answer:'1'}),undefined);
  assert.equal(currentAnswerSummary({hash:paper.contentHash,final:0,review:5}),false);
  assert.equal(currentAnswerSummary({hash:paper.contentHash,final:15,review:5}),true);
  for(const change of [{examId:'EXM-2025-33'},{form:'A'},{contentHash:'other'},{pdfHash:'other'},{answerHash:'other'}]){
    assert.equal(withPublishedAnswers({...paper,...change},[row])[0],row);
  }
  for(const change of [{answer:'1'},{number:0},{id:'other'},{answerConflict:true},{crosscheck:'자료 충돌'}]){
    const held={...row,...change};assert.equal(withPublishedAnswers(paper,[held])[0],held);
  }
});

test('a detached English final key must match the exact exam, original, number and recorded answer',()=>{
  const p={id:'PRB-52AAEDC4CEFD4A67',subject:'영어',count:20,examId:'EXM-2022-43',year:'2022',form:'A',sourceExam:'제1회 지방직공무원 시험(시도교육청)',
    contentHash:'df9ba4eba5f0e4e8f57ae4ab36e9407f7b608b66bba4cc2f5012e344e423fb48',pdfHash:'8651c3dd2cdd16852c5715dd11f71cf7eb02d26da8e936d4051900a820efd104'};
  const q={id:p.id+'-Q5',number:5,answer:'2',source:'정답표',status:'검토 필요'};
  assert.equal(detachedFinalKey(p,q),'cc86869ad1e05b5c7f38d8a5d7230663f3d7b212a9fc4a6d96210780ab947184');
  for(const change of [{examId:'EXM-2022-33'},{sourceExam:'제1회 지방직공무원 시험'},{form:'B'},{contentHash:'other'},{pdfHash:'other'},{answerHash:'other'}])assert.equal(detachedFinalKey({...p,...change},q),undefined);
  for(const change of [{number:2},{answer:'1'},{id:'other-Q5'},{source:'정답가안'},{answerConflict:true},{crosscheck:'불일치'}])assert.equal(detachedFinalKey(p,{...q,...change}),undefined);
});

test('2021 regional English binds its own final to exactly four reviewed rows in each edition',()=>{
  const common={subject:'영어',count:20,year:'2021',form:'A',pdfHash:'930f5f708849c1e2e04ff144159f958428e3d03d2dc84988d5e070a4f67b7162'};
  const papers=[
    {...common,id:'PRB-B04D0BA12207FE51',examId:'EXM-2021-33',sourceExam:'제1회 지방직공무원 시험',
      contentHash:'a5d82271d094bedca33761cb76ecb89884168ddaa48228eb2b509f85d04fb006',key:'001fed43da993741509f0828c57282e421c54a30cb5b228aacf104f9a2d0cb0b'},
    {...common,id:'PRB-830CE4D3F1659920',examId:'EXM-2021-43',sourceExam:'제1회 지방직공무원 시험(시도교육청)',
      contentHash:'5d49f8840e78f23faed60806587c66092c73e5fafb081af0454f16dcdf145130',key:'5a847bc5ce1c28cf1adf939cbf9b34f122f562ecff33153dd5564f6075ab206b'}
  ];
  for(const p of papers)for(const number of [6,7,14,20]){
    const q={number,id:p.id+'-Q'+number,answer:number===6?'4':'2',source:'정답표',status:'검토 필요',
      warnings:number<10?['NO_STEM']:['FEW_CHOICES','ANSWER_RANGE']};
    assert.equal(detachedFinalKey(p,q),p.key);
    for(const change of [{answer:'3'},{warnings:[]},{warnings:['IMG_UNLINKED']},{number:5,id:p.id+'-Q5'}]){
      assert.equal(detachedFinalKey(p,{...q,...change}),undefined);
    }
    for(const field of ['id','contentHash','sourceExam','examId','pdfHash','year','form']){
      assert.equal(detachedFinalKey({...p,[field]:'other'},q),undefined);
    }
  }
});
test('published local B final fills only absent rows on both original editions',()=>{
  const source={form:'B',year:'2025',subject:'행정학',count:20,
    pdfHash:'a678f83875f0b089ef2476ddbb9c253dc7ef29e70f0969681e6b2681da5b4680'};
  const raw=Array.from({length:20},(_,i)=>({number:i+1,status:'검토 필요',answer:'',warnings:['NO_ANSWER']}));
  for(const [id,contentHash] of [
    ['PRB-F29228E356CB4942','3d920e52a604d26948eb10f69111221e5e2f6c222fd7cc90fcf8f42d3b849cb4'],
    ['PRB-671AA5F3992323DD','da75b5351f48faa61b2bd46365034ec5ff66b552015698192c7c50943d53d448']]){
    const paper={...source,id,contentHash};
    assert.deepEqual(withPublishedAnswers(paper,raw).map(r=>r.answer),
      ['3','1','2','2','1','2','4','1','1','4','3','4','3','4','2','2','4','4','1','3']);
    assert.ok(raw.every(q=>q.answer===''));
    for(const change of [{id:'other'},{form:'A'},{pdfHash:''},{contentHash:'other'}]){
      assert.equal(withPublishedAnswers({...paper,...change},raw),raw);
    }
    for(const change of [{answer:'1'},{warnings:['ANSWER_CONFLICT']},{crosscheck:'불일치'},{answerConflict:true}]){
      const old={...raw[0],...change};assert.equal(withPublishedAnswers(paper,[old])[0],old);
    }
    assert.equal(currentAnswerSummary({hash:contentHash,final:0}),false);
    assert.equal(currentAnswerSummary({hash:contentHash,final:20}),true);
  }
});

test('education-office shared image requires an exact verified question and active peer original',()=>{
  const paper={id:'PRB-F62D38DC4E223455',form:'C',subject:'국어',pdfHash:'',
    contentHash:'1cd938edd25d52d7d59544c3cb07d7777f94d06a73fb673dbac5c91fb28c013d',
    answerHash:'3a8d4bdb2783cd4ec52ab0b019465506e163f98f8a901863f17e00a8ccad3a7e'};
  const peer={...paper,id:'PRB-33F8F44AEA052140',pdfHash:'4e1b58f66f787979072c9106409ef87cac50854df27ea784d578e38598a6d355'};
  const index={byPaper:new Map([[peer.id,peer]]),trashedPapers:new Set()};
  assert.equal(sharedOriginal(paper,10,index),peer);
  assert.equal(sharedOriginal(paper,1,index),undefined);
  assert.equal(sharedOriginal({...paper,answerHash:''},10,index),undefined);
  assert.equal(sharedOriginal({...paper,form:'D'},10,index),undefined);
  index.trashedPapers.add(peer.id);
  assert.equal(sharedOriginal(paper,10,index),undefined);
});

test('2017 special recruitment uses the printed grade-seven Korean row and preserves catalog provenance',()=>{
  const paper={id:'PRB-2D96E417303E572D',examId:'EXM-2017-96',year:'2017',form:'나',subject:'국어',count:20,
    contentHash:'1549ca4fd6dfaff777d92e7f7d9ce5eab014b59158158655814c08cca0c5afd0',
    pdfHash:'748fcf28e40b2439464be006221630742d44aaf3158b2894fcecd13d3ff00405',
    answerHash:'1129b9eaa85ceef9fafb72b2a97b730a503bf781e5493b42c7005d9dfb1fa295'};
  const rows=[...'43432133413412242124'].map((answer,i)=>({number:i+1,answer,source:'정답표',crosscheck:'일치',warnings:[]}));
  const applied=withPublishedAnswers(paper,rows);
  assert.equal(applied.map(q=>q.answer).join(''),'21244322341413333424');
  assert.match(applied[0].crosscheck,/기존 자료 수록값 4/);
  assert.equal(rows[0].answer,'4');
  for(const change of [{examId:'EXM-2017-08'},{form:'마'},{answerHash:''},{pdfHash:''}])assert.equal(withPublishedAnswers({...paper,...change},rows),rows);
  const conflict={...rows[0],crosscheck:'불일치'};
  assert.equal(withPublishedAnswers(paper,[conflict])[0],conflict);
});

test('2023 education-office English can reuse only the matching registered source booklet',()=>{
  const paper={id:'PRB-8B0D440302F9882D',form:'B',subject:'영어',pdfHash:'',
    contentHash:'99a436876095de9d9fe7da3c2a64255bc22a6694da81e26dc65f5572c961aace',
    answerHash:'eab866c9995d9059e7e4ed5fca8c6e83e4833fb58c2fafe4b2fd3705b03cdba8'};
  const peer={...paper,id:'PRB-D21D1C81886E5079',contentHash:'02c1756b01603480fafc5a320d3780106f3753a723376b0faf899197c1e0e89c',
    pdfHash:'33f30bb4168b82b82f7435bf010bc6ddfd564dd9c05093b6bf9586c623b85414'};
  const index={byPaper:new Map([[peer.id,peer]]),trashedPapers:new Set()};
  for(let number=1;number<=20;number++)assert.equal(sharedOriginal(paper,number,index),peer);
  assert.equal(sharedOriginal(paper,21,index),undefined);
  index.byPaper.set(peer.id,{...peer,contentHash:'different'});
  assert.equal(sharedOriginal(paper,6,index),undefined);
});

test('KMA printed booklet alias is restricted to the exact published files and question IDs',()=>{
  const key='16a8575a8ae9237515c85b8555a02f79d828d35d9dcd55bd058b90723fa5c51e';
  const paper={id:'PRB-960DE1A4EAEF462A',examId:'EXM-2022-42',form:'나',subject:'영어',year:'2022',count:20,pdfHash:'',
    contentHash:'9f5a529687019a1b48cc168ebed1bfb65a45ac9055cfff11489e2175806dfd5a',answerHash:key};
  const peer={...paper,id:'PRB-1498FA9816D357C3',examId:'EXM-2022-08',form:'가',
    contentHash:'5422c6f969bfe3879a8c12a4710af8eb83c6edf9390b3b4ffebd8a913b07de69',
    pdfHash:'7a3859fd2bee10b33076fdf38328f362b5e3356590e6306602b40ca039658ac0'};
  const idx={byPaper:new Map([[peer.id,peer]]),trashedPapers:new Set()};
  const row={id:paper.id+'-Q1',number:1,answer:'1',crosscheck:'',source:'정답표'};
  assert.match(withPublishedAnswers(paper,[row])[0].crosscheck,/원본 가형.*수집 자료 표기 나형/);
  assert.equal(row.crosscheck,'');
  const mismatch={...row,answer:'4'};assert.equal(withPublishedAnswers(paper,[mismatch])[0],mismatch);
  const conflict={...row,crosscheck:'불일치'};assert.equal(withPublishedAnswers(paper,[conflict])[0],conflict);
  assert.equal(sharedOriginal(paper,1,idx),peer);
  for(const change of [{form:'가'},{answerHash:'other'},{year:'2023'},{examId:'other'}])assert.equal(sharedOriginal({...paper,...change},1,idx),undefined);
  for(const change of [{form:'나'},{pdfHash:'other'},{contentHash:'other'},{examId:'other'}]){
    idx.byPaper.set(peer.id,{...peer,...change});assert.equal(sharedOriginal(paper,1,idx),undefined);
  }
  idx.byPaper.set(peer.id,peer);idx.trashedPapers.add(peer.id);assert.equal(sharedOriginal(paper,1,idx),undefined);
});

test('2017 grade-nine supplemental final verifies the matching provisional values and keeps independent review flags',()=>{
  const paper={id:'PRB-2959478450107FE6',examId:'EXM-2017-98',year:'2017',form:'나',subject:'행정법',count:20,
    contentHash:'9cd23251fea862c5b2990e13468c1654618be1e9fd5c026ddfe161b616a262d8',
    pdfHash:'07352b6701e4d25e91cb0e8a6b54410eb456f69e20a377279cf6afe855e3be36'};
  const q={id:paper.id+'-Q1',number:1,status:'가답안',source:'정답가안',answer:'2',crosscheck:'짝없음',warnings:['PROVISIONAL_ANSWER']};
  const held={...q,status:'검토 필요',warnings:['PROVISIONAL_ANSWER','PUA_TEXT']};
  const [accepted,review]=withPublishedAnswers(paper,[q,held]);
  assert.equal(accepted.status,'공개 정답');
  assert.match(accepted.source,/2쪽 연번 26 · 9급 행정법 나책형/);
  assert.match(accepted.crosscheck,/짝없음/);
  assert.deepEqual(review.warnings,['PUA_TEXT']);
  assert.equal(review.status,'검토 필요');
  assert.equal(q.status,'가답안');
  for(const change of [{examId:'EXM-2017-96'},{form:'마'},{answerHash:'other'},{pdfHash:'other'}]){
    assert.equal(withPublishedAnswers({...paper,...change},[q])[0],q);
  }
  for(const change of [{answer:'1'},{id:'other'},{answerConflict:true},{crosscheck:'불일치'}]){
    const conflict={...q,...change};assert.equal(withPublishedAnswers(paper,[conflict])[0],conflict);
  }
  assert.equal(currentAnswerSummary({hash:paper.contentHash,final:0,review:0}),false);
  assert.equal(currentAnswerSummary({hash:paper.contentHash,final:20,review:0}),true);
});
