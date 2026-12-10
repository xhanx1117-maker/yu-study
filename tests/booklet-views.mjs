import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedBookletPairs} from '../src/booklet-catalog.js';
import {bookletGroups,collapseBooklets} from '../src/booklet-views.js';
import {setBookletPreference,validateBookletPreferences,mergeBookletPreferences} from '../src/booklet-preferences.js';

function fixture(){
  const papers=verifiedBookletPairs.flat().map(p=>({...p})),rows=papers.map(p=>({d:{...p,id:'local-'+p.id,hash:p.pdfHash}})),notes=new Map();
  const archive={sessions:[],events:[]},resources={paperFor:d=>papers.find(p=>d.id==='local-'+p.id),notesFor:d=>notes.get(d.id)||new Map(),
    originalsFor:d=>[d],aliases:new Map(),exactCopies:new Map()};
  const groups=()=>bookletGroups(rows,archive,resources,new Map());
  return {papers,rows,notes,archive,groups};
}
test('full verified sets choose explicit preference, then attempts, then linked notes, independently of paper numbers',()=>{
  const {papers,rows,notes,archive,groups}=fixture();
  const [a,b]=rows;
  notes.set(b.d.id,new Map([[3,new Map([['draft',{id:'draft',body:'연결된 해설'}]])]]));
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
  assert.equal(collapseBooklets(rows,groups()).length,2);
  assert.deepEqual(collapseBooklets([b],groups()),[b]);
});
test('unknown, trashed or changed materials remain separate; no alternate inherits a moved answer',()=>{
  for(const change of [x=>x.rows[1].d.deleted=true,x=>x.rows[1].d.hash='other',x=>x.papers[1].answerHash='other',
    x=>x.papers[1].contentHash='other',x=>x.papers[1].examId='other',x=>x.rows[1].d.form='마',x=>x.rows[1].d.year='2019']){
    const data=fixture();change(data);assert.equal(data.groups().get(data.rows[0].d.id),undefined);
    assert.equal(collapseBooklets(data.rows,data.groups()).length,3);
  }
});
