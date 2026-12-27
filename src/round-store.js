import {transaction} from './db.js';
import {revisionKey,removeRoundLog} from './study-store.js';
import {eraseRoundInk,prefixOf,scopeOf} from './ink-records.js';
import {paperDrafts} from './grade-drafts.js';
import {forgetPaperReview} from './review-place.js';
import {paperRounds,removePaperRound} from './paper-rounds.js';
import {onPad,sendPad} from './ipad-host.js';

export async function forgetRoundState(rounds){
  let cleared=true;
  for(const {id,hash,doc} of rounds){
    paperDrafts.forget({id:doc},{id});
    forgetPaperReview(id);
    if(onPad)try{await sendPad('forgetRound',{scope:id,hash})}catch{cleared=false}
  }
  return cleared;
}

function hasHistory(s,doc,attempt){
  const owns=row=>row.session===attempt.id;
  return attempt.grading||attempt.solvedAt||attempt.kind==='review'||paperDrafts.read(doc,attempt)||
    s.events.some(owns)||s.reviews.some(owns)||s.removedMistakes?.some(b=>b.events.some(owns))||
    s.studyModes?.some(m=>m.id==='paper:'+attempt.id)||
    s.outputLog?.some(r=>[r.originalSession,r.repeatSession].includes(attempt.id));
}

export async function deleteRound(doc,attempt,selected,{index,confirm,signal}={}){
  const record={id:attempt.id,hash:doc.hash,doc:doc.id};
  const changed=()=>Error('회차가 변경됐어요. 시험지를 다시 열어 주세요.');
  // One transaction covers scores, original ink, OMR, calendar and rankings.
  // Leave both the PDF file store and unrelated question notes untouched.
  const run=approval=>transaction(['meta','studyLog'],'readwrite',({meta,studyLog},read,done)=>{
    read(meta.get('archive'),s=>{
      if(!s)throw Error('회차를 다시 열어 주세요.');
      const list=paperRounds(s,doc.id),live=list[index];
      if(!live||live.id!==attempt.id||approval&&approval.count!==list.length)throw changed();
      const recorded=hasHistory(s,doc,live);
      // Check the displayed revision against the live one. This only alters
      // our private IDB clone until commit(), including on the final round.
      const session=removePaperRound(s,doc,attempt,selected);
      function commit(){
        signal?.throwIfAborted();
        removeRoundLog(studyLog,read,s,[record],new Set([doc.id]));
        eraseRoundInk(meta,record);
        meta.put(crypto.randomUUID(),revisionKey);
        meta.put(s,'archive');
        done({session,archive:s});
      }
      function check(){
        read(meta.get(revisionKey),revision=>{
          if(!approval)return done({prompt:true,revision,count:list.length});
          if(approval.revision!==revision)throw changed();
          commit();
        });
      }
      if(approval||recorded)return check();
      // Even an ungraded attempt can have ink, OMR or older calendar rows.
      // Count keys under the write lock without loading any PencilKit blobs.
      const prefix=prefixOf(scopeOf(attempt.id,doc.hash));
      read(meta.count(IDBKeyRange.bound(prefix,prefix+'\uffff')),ink=>{
        if(ink)return check();
        read(studyLog.index('session').count(attempt.id),count=>count?check():commit());
      });
    });
  });
  let result=await run();
  // Never keep a transaction open while waiting for a person's decision.
  if(result.prompt){
    if(signal?.aborted||!await confirm?.(result.count===1))return;
    result=await run(result);
  }
  result.cleared=await forgetRoundState([record]);
  return result;
}
