import {practiceDocuments} from './practice-paper.js';
import {guideSubject} from './b5-types.js';
import {attemptEvidence} from './mock-model.js';
import {isPsatVerbal} from './psat-scope.js';
import {passageBlocks} from './session-passages.js';
import {usableRegion} from './region-records.js';

// Link short shared readings by position or verified crops as well as text.
function passageInfo(rows){
  const map=new Map();
  for(const block of passageBlocks(rows)){
    const first=block.rows[0],linked=block.rows.length>1;
    for(const row of block.rows){
      const group=linked?'block:'+first.id:'';
      const regions=row.examRegions||row.doc?.detected?.[row.number]?.regions||row.detail?.reviewedRegions||[];
      const shared=regions.some(r=>r.shared&&usableRegion(r));
      const passage=row.detail?.parts?.[0]||'';
      map.set(row,{group,incomplete:block.incomplete,requiresPassage:shared||
        linked&&['국어','영어'].includes(row.subject)&&simplify(passage).length>=40});
    }
  }
  return map;
}

const simplify=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function identifiers({id,signature,group,passage,stem,edition}){
  const keys=[id];
  if(signature)keys.push('text:'+signature);
  if(group)keys.push('group:'+group);
  if(edition)keys.push('edition:'+edition);
  const shared=simplify(passage);
  if(shared.length>=40)keys.push('passage:'+shared);
  const text=simplify(stem);
  if(text.length>=72)keys.push('body:'+text);
  return keys;
}
export function candidateBank(s,resources,index,subject,collection,files){
  const used=new Set(),held=new Set(),pool=[],visible=new Map((resources.virtual||[]).map(d=>[d.id,d]));
  const {done,printed,reserved}=attemptEvidence(s,resources);
  for(const entry of s.outputLog||[])for(const id of entry.questions||[])held.add(id);
  for(const w of s.worksheets||[])for(const r of w.refs){
    // Even an old unanswered print is not a new passage.
    held.add(r.doc+'#'+r.number);
    const ref=index.describe(index.docs.get(r.doc),r.number);
    if(ref)held.add(ref.key);
  }
  for(const a of s.sessions)if(a.solvedAt&&a.kind!=='worksheet'&&!a.grading?.confirmed){
    const d=index.docs.get(a.doc);
    if(!d||d.subject!==subject)continue;
    for(let i=1;i<=d.count;i++)held.add(d.id+'#'+i);
  }
  const inspected=new Map(s.questions.map(q=>[q.id,q]));
  function add(row,attempted,ok){
    if(attempted||row.keys.some(k=>held.has(k))){for(const key of row.keys)used.add(key);return}
    if(ok&&row.theme)pool.push(row);
  }
  if(guideSubject(subject)){
    const drills=new Map(s.documents.filter(d=>d.generatedItem?.drill).map(d=>[d.generatedItem.noteId,d]));
    for(const note of s.studyNotes||[]){
      if(!note.drill||note.subjects[0]!==subject)continue;
      const doc=drills.get(note.id),desc=index.describe(doc,1),id=doc?doc.id+'#1':note.id;
      const keys=identifiers({id,stem:note.body,passage:note.body.split('\n').sort((a,b)=>b.length-a.length)[0]});
      const attempted=done.has(id)||printed.has(id)||index.seen.has(desc?.key)||held.has(desc?.key);
      const theme=doc?desc?.theme:'b5-'+note.b5[0];
      add({id,keys,doc,number:1,theme,note,practice:false,rank:4,year:0},attempted,
        !note.hiddenAt&&!doc?.deleted&&!doc?.libraryHidden&&!doc?.fileMissing&&
        (!doc||doc.generatedItem.revision===note.revision));
    }
    const latest=new Set(practiceDocuments(s.documents).map(d=>d.id));
    for(const doc of s.documents){
      const p=doc.practicePaper;
      if(!p||doc.subject!==subject)continue;
      const ok=latest.has(doc.id)&&files.has(doc.hash);
      for(const q of p.questions){
        const number=q.number,id=doc.id+'#'+number,desc=index.describe(doc,number);
        const keys=identifiers({id,edition:JSON.stringify([subject,p.series,p.round,number]),passage:q.passage,stem:q.prompt});
        const attempted=done.has(id)||printed.has(id)||index.seen.has(desc?.key)||held.has(desc?.key);
        add({id,keys,doc,number,theme:desc?.theme,practice:true,rank:0,year:p.round},attempted,ok);
      }
    }
  }
  const passages=passageInfo(collection.rows);
  for(const r of collection.rows){
    const doc=r.doc||visible.get(r.paper?.id),paper=r.paper;
    const desc=index.describe(doc,r.number);
    const q=r.detail;
    const keys=identifiers({id:r.id,signature:r.signature,group:q?.group,passage:q?.parts?.[0],stem:q?.parts?.slice(0,3).join(' ')||r.text});
    const info=passages.get(r);
    if(info?.group)keys.push(info.group);
    const local=inspected.get(doc?.id+'#'+r.number);
    const suppressed=local?.guideOverride||!local?.theme&&local?.editVersions?.theme||local?.classificationNeedsReview;
    const theme=desc?.theme||(!suppressed&&r.themeIds[0])||'';
    const blocked=reserved.has(doc?.id)||reserved.has(paper?.id)||r.done||r.printed||r.sourceIds.some(id=>done.has(id)||printed.has(id))||index.seen.has(desc?.key)||held.has(desc?.key)||r.sourceIds.some(id=>held.has(id));
    const ok=doc&&!doc.deleted&&!doc.libraryHidden&&!isPsatVerbal(paper)&&!info?.incomplete&&r.ready!=='missing'&&r.mockEligible!==false&&
      (!q?.number||q.number===r.number)&&(!paper?.subject||paper.subject===subject)&&doc.subject===subject&&
      !r.review&&!r.sourceReview?.blocked&&r.answer!=='정답 미등록'&&r.answer!=='검토 필요'&&r.answer!=='미확보'&&
      (!paper||!resources.trashedPapers?.has(paper.id))&&(!guideSubject(subject)||!!q?.parts?.some(Boolean)||!!r.text);
    add({id:r.id,keys,doc,paper,number:r.number,theme,practice:false,requiresPassage:info?.requiresPassage,
      rank:(r.sourceReview?.checked?3:r.ready==='ready'?2:1)+(r.explanation ? .5 : 0),
      year:Number(r.years.examYear)||0},blocked,ok);
  }
  return pool.filter(r=>!r.keys.some(k=>used.has(k)));
}

// Offer a numbered file as a whole only if every position is still new.
// A partial import, a previously selected item or a shared passage must not
// silently shift a printed answer key.
export function completeDrills(pool){
  const groups=new Map(),result=[];
  for(const row of pool){
    const d=row.note?.drill;
    if(!d?.size||d.size>25)continue;
    if(!groups.has(d.id))groups.set(d.id,[]);
    groups.get(d.id).push(row);
  }
  for(const rows of groups.values()){
    rows.sort((a,b)=>a.note.drill.number-b.note.drill.number);
    const seen=new Set();
    if(!rows.every(({note,keys},i)=>{
      if(note.drill.number!==i+1||note.drill.size!==rows.length||keys.some(k=>seen.has(k)))return false;
      for(const key of keys)seen.add(key);
      return true;
    }))continue;
    result.push({title:rows[0].note.drill.title,hits:rows.map(r=>({key:r.id,note:r.note})),reserved:[...seen]});
  }
  return result;
}

// Weighted round robin: redistribute missing slots only to other requested
// topics. Never fill a shortage with seen questions or an unrelated theme.
export function selectTraining(pool,topics,count,{practice=false,random=Math.random}={}){
  if(!Number.isInteger(count)||count<1||count>25)throw Error('훈련 문항 수는 1~25 사이로 입력하세요.');
  const chosen=new Set(),items=[];
  const groups=topics.map(t=>({theme:t.theme,title:t.title,priority:Math.max(.1,t.priority),selected:0,
    rows:pool.filter(v=>v.theme===t.theme&&(!v.practice||practice)).map(r=>({...r,draw:random()}))
      .sort((a,b)=>b.rank-a.rank||b.year-a.year||a.draw-b.draw)}));
  for(let i=0;i<count;i++){
    for(const g of groups)while(g.rows[0]?.keys.some(k=>chosen.has(k)))g.rows.shift();
    const list=groups.filter(g=>g.rows.length).sort((a,b)=>b.priority/(b.selected+1)-a.priority/(a.selected+1));
    if(!list.length)break;
    const g=list[0],item=g.rows.shift();
    g.selected++;items.push(item);
    for(const k of item.keys)chosen.add(k);
  }
  // A complete single file also retains its order via the regular picker.
  if(items.length&&items.every(r=>r.note?.drill?.id&&r.note.drill.id===items[0].note.drill.id&&r.note.drill.size===items.length))
    items.sort((a,b)=>a.note.drill.number-b.note.drill.number);
  const hits=items.map(r=>r.note?{note:r.note,key:r.id}:({doc:r.doc,titleDoc:r.doc,paper:r.paper,number:r.number,key:r.id,
    ...(r.requiresPassage?{requiresPassage:true}:{})}));
  return {hits,reserved:[...chosen],plan:groups.map(({title,theme,selected})=>({title,theme,selected})),remaining:count-hits.length};
}
