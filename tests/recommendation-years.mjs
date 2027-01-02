import test from 'node:test';
import assert from 'node:assert/strict';
import {recommendationYears} from '../src/recommendation-years.js';
import {nextPapers} from '../src/next-paper.js';

const original=(id,fields)=>({id,hash:id,subject:'행정법',grade:'9급',exam:'국가직',type:'기출문제지',count:1,...fields});

test('recommendations use original administration dates, inclusive bounds and qualified published evidence',()=>{
  const docs=[
    original('before',{heldYear:'2014'}),original('first',{heldYear:'2015'}),original('last',{date:'2026-04-04'}),
    original('future',{examDate:'2027-01-01'}),original('folder',{filename:'2026 국가직 9급.pdf',year:'2026',classificationLocked:true}),
    original('unknown',{created:'2025-12-01',printed:'2026-01-01'}),original('reprint',{originalYear:'2008',title:'2026년 개정판'}),
    original('conflict',{heldYear:'2022',date:'2023-02-01'}),original('origins',{heldYear:'2024',filename:'2014 국가직 9급.pdf'}),
    original('flag',{date:'2025-09-10',heldYearConflict:true}),original('labeled',{title:'경찰간부 시행연도 2019'}),
    original('police',{year:'2027',examDate:'2026-08-01',recruitmentYear:'2027',title:'2027 경찰간부 제76기'}),
    original('cohortOnly',{year:'2026',recruitmentYear:'2026'}),original('bank',{}),original('bankConflict',{year:'2023'}),
    original('copy-old',{hash:'shared',heldYear:'2014'}),original('copy-new',{hash:'shared',heldYear:'2023'})
  ];
  const agency={year:'2025',examId:'EXM-2025-11'};
  const papers=new Map([['bank',agency],['bankConflict',agency],['cohortOnly',{year:'2026',examId:'EXM-2026-01'}]]);
  assert.deepEqual([...recommendationYears(docs,d=>papers.get(d.id))],[['first',2015],['last',2026],['labeled',2019],['police',2026],['bank',2025]]);
});

test('all subjects and both recommendation modes retain old wrong concepts and admit only eligible candidate papers',()=>{
  const index={paperFor:()=>null,notesFor:()=>new Map()};
  for(const subject of ['국어','영어','행정학','행정법']){
    const paper=(id,year,exam='국가직')=>original(id,{subject,year,heldYear:year,exam,title:year+' '+exam+' 9급'});
    const older=paper('learned','2012'),cutoff=paper('too-old','2014'),first=paper('fresh','2015'),future=paper('future','2027');
    const last=paper('last','2026','군무원'),unknown=original('pending',{subject,title:'연도 확인 중',year:'2025'});
    const docs=[older,cutoff,first,future,last,unknown],files=new Set(docs.map(d=>d.hash));
    const archive={sessions:[{id:'review',doc:older.id,date:'2026-12-10',grading:{confirmed:true,wrong:[1]}}],
      questions:docs.map(d=>({id:d.id+'#1',number:1,doc:d.id,concept:'원인과 결과의 구별',difficulty:'고난도'}))};
    const before=JSON.stringify(archive);
    for(const mode of ['weak','challenge'])for(const expanded of [false,true]){
      const results=nextPapers(archive,older,docs,files,index,{now:new Date('2026-12-10'),mode,expanded});
      assert.deepEqual(new Set(results.map(r=>r.d.id)),new Set(expanded?['fresh','last']:['fresh']));
      assert.ok(results.every(r=>r.matches===1));
      assert.deepEqual(nextPapers({}, {subject},[older,cutoff,future,unknown],files,index,
        {mode,expanded,now:new Date('2026-12-10')}),[]);
      assert.deepEqual(nextPapers({}, {subject},[older,cutoff,future,unknown],files,index,
        {mode,expanded,now:new Date('2027-01-02')}),[]);
    }
    assert.equal(JSON.stringify(archive),before);
  }
});

test('newly released originals become available on their administration date in the next exam year',()=>{
  const exams=[original('spring',{examDate:'2027-04-15'}),original('summer',{date:'2027-06-12'}),
    original('alias',{hash:'summer',heldYear:'2027'})];
  const at=day=>[...recommendationYears(exams,()=>null,day).keys()];
  assert.deepEqual(at('2027-04-14'),[]);
  assert.deepEqual(at('2027-04-15'),['spring']);
  assert.deepEqual(at('2027-06-12'),['spring','summer','alias']);
});

test('an undated current-year sitting is not a published exam on January 1',{skip:false},()=>{
  const docs=[original('onlyYear',{heldYear:'2027'}),original('current',{heldYear:'2028'})];
  const at=day=>[...recommendationYears(docs,()=>null,day)];
  assert.deepEqual(at('2027-01-01'),[]);
  assert.deepEqual(at('2028-01-01'),[['onlyYear',2027]]);
});
