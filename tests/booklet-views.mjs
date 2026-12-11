import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readBookletPackage,verifyBookletFiles,mergeBookletPairs} from '../src/booklet-catalog.js';
import {bookletGroups,collapseBooklets,hideUnexplainedBookletCopies} from '../src/booklet-views.js';
import {setBookletPreference,validateBookletPreferences,mergeBookletPreferences} from '../src/booklet-preferences.js';

const digest=text=>createHash('sha256').update(text).digest('hex');
const verifiedBookletPairs=Array.from({length:3},(_,track)=>['A','C'].map((form,index)=>({
  id:'PRB-'+(track*2+index+1).toString(16).toUpperCase().padStart(16,'0'),examId:'synthetic-sitting',year:'2099',
  subject:'행정학',subjectCode:'fixture-'+track,exam:'가상 시험',sourceExam:'가상 시험',subjectName:'가상 과목',
  title:'합성 예제 '+track,form,count:2,available:2,pdfHash:digest('pdf '+track+form),
  contentHash:digest('rows '+track+form),answerHash:digest('answer '+track),
})));
function fixture(){
  const papers=verifiedBookletPairs.flat().map(p=>({...p})),rows=papers.map(p=>({d:{...p,id:'local-'+p.id,hash:p.pdfHash}})),notes=new Map();
  const archive={sessions:[],events:[],verifiedBookletPairs},resources={paperFor:d=>papers.find(p=>d.id==='local-'+p.id),notesFor:d=>notes.get(d.id)||new Map(),
    originalsFor:d=>[d],aliases:new Map(),exactCopies:new Map()};
  const groups=()=>bookletGroups(rows,archive,resources,new Map());
  return {papers,rows,notes,archive,groups};
}
test('full verified sets choose explicit preference, then attempts, then linked notes, independently of paper numbers',()=>{
  const {papers,rows,notes,archive,groups}=fixture();
  const [a,b]=rows;
  notes.set(b.d.id,new Map([[2,new Map([['draft',{id:'draft',body:'연결된 해설'}]])]]));
  assert.equal(groups().get(a.d.id).representative.id,b.d.id);
  archive.sessions.push({id:'opened',doc:a.d.id});
  assert.equal(groups().get(a.d.id).representative.id,b.d.id);
  archive.events.push({session:'opened',number:1,q:a.d.id+'#1'});
  assert.equal(groups().get(a.d.id).representative.id,a.d.id);
  const before=structuredClone({sessions:archive.sessions,events:archive.events});
  const g=groups().get(a.d.id);setBookletPreference(archive,g,papers[1].id);
  assert.equal(groups().get(a.d.id).representative.id,b.d.id);
  const prefs=structuredClone(archive.bookletPreferences);validateBookletPreferences(prefs);
  setBookletPreference(archive,g,papers[1].id);assert.deepEqual(archive.bookletPreferences,prefs);
  setBookletPreference(archive,g,papers[0].id);
  assert.deepEqual(mergeBookletPreferences(archive.bookletPreferences,prefs),archive.bookletPreferences);
  assert.deepEqual(before,{sessions:archive.sessions,events:archive.events});
  assert.equal(collapseBooklets(rows,groups()).length,verifiedBookletPairs.length);
  assert.deepEqual(collapseBooklets([b],groups()),[b]);
});
test('unknown, trashed or changed materials remain separate; no alternate inherits a moved answer',()=>{
  for(const change of [x=>x.rows[1].d.deleted=true,x=>x.rows[1].d.hash='other',x=>x.papers[1].answerHash='other',
    x=>x.papers[1].contentHash='other',x=>x.papers[1].examId='other',x=>x.rows[1].d.form='마',x=>x.rows[1].d.year='2019']){
    const data=fixture();change(data);assert.equal(data.groups().get(data.rows[0].d.id),undefined);
    assert.equal(collapseBooklets(data.rows,data.groups()).length,verifiedBookletPairs.length+1);
  }
});
test('separate tracks from the same sitting retain their own pairs; empty archives show all forms',()=>{
  const {rows,groups}=fixture(),byDoc=groups(),list=collapseBooklets(rows,byDoc);
  assert.equal(new Set(list.map(r=>byDoc.get(r.d.id).id)).size,3);
  const tracks=list.filter(({d})=>d.examId==='synthetic-sitting'&&d.subject==='행정학');
  assert.deepEqual(tracks.map(({d})=>d.subjectCode).sort(),['fixture-0','fixture-1','fixture-2']);
  for(const {d} of tracks){
    const group=byDoc.get(d.id);
    assert.deepEqual(group.options.map(o=>o.form).sort(),['A','C']);
    assert.ok(group.options.every(o=>rows.find(r=>r.d.id===o.id).d.subjectCode===d.subjectCode));
  }
  for(const pair of verifiedBookletPairs){
    assert.equal(pair.length,2);
    assert.equal(pair[0].examId,pair[1].examId);assert.equal(pair[0].subjectCode,pair[1].subjectCode);
    assert.equal(pair[0].count,2);assert.equal(pair[1].count,2);assert.notEqual(pair[0].pdfHash,pair[1].pdfHash);
  }
  const plain=fixture();delete plain.archive.verifiedBookletPairs;
  assert.equal(plain.groups().size,0);
});
test('private package validates every edition, matches available files, and merges without replacing any existing pair',async()=>{
  const pkg={format:'yu-study-verified-booklets',version:1,pairs:verifiedBookletPairs};
  const pairs=readBookletPackage(pkg);
  const omitHash=pairs[2][0].answerHash,missing=pairs[1][0].id;
  const available=pairs.flat().filter(p=>p.id!==missing);
  const ready=await verifyBookletFiles(available,pairs,async key=>key!==omitHash);
  assert.deepEqual(ready,pairs.slice(0,1));
  assert.deepEqual(mergeBookletPairs(ready,ready),ready);
  assert.deepEqual(mergeBookletPairs(ready,[...pairs.slice(1),[...ready[0]].reverse()]),pairs);
  const changed=structuredClone(ready);changed[0][1].pdfHash=digest('changed');
  assert.throws(()=>mergeBookletPairs(ready,changed));
  for(const alter of [p=>p.version=2,p=>p.pairs[0][0].count=1,p=>p.pairs[0][0].pdfHash='bad',
    p=>p.pairs[0][1].subjectCode='other',p=>p.pairs[0][1].id=p.pairs[0][0].id]){
    const wrong=structuredClone(pkg);alter(wrong);assert.throws(()=>readBookletPackage(wrong));
  }
});

test('personal duplicate filter hides only an empty same-title row verified against an available annotated counterpart',()=>{
  const {rows,groups,notes,archive}=fixture(),[a,b,c,d]=rows;
  notes.set(b.d.id,new Map([[1,new Map([['note',{body:'해설 있음'}]])]]));
  archive.events.push({session:'old',number:1,q:a.d.id+'#1'});
  archive.sessions.push({id:'old',doc:a.d.id});
  const old=structuredClone(archive);
  assert.deepEqual(hideUnexplainedBookletCopies([a,b,c,d],groups()),[b,c,d]);
  // Do not hide the only search match, a different title, PDF-backed copy or unverified group.
  assert.deepEqual(hideUnexplainedBookletCopies([a],groups()),[a]);
  assert.deepEqual(hideUnexplainedBookletCopies([a,b],groups(),id=>id===a.d.id),[a,b]);
  assert.deepEqual(hideUnexplainedBookletCopies([a,b],new Map()),[a,b]);
  assert.deepEqual(hideUnexplainedBookletCopies([{d:{...a.d,title:'추가 시험'}},b],groups()).length,2);
  assert.deepEqual(archive,old);
});
