import {transaction} from './db.js';
import {revisionKey,removeRoundLog} from './study-store.js';
import {eraseRoundInk} from './ink-records.js';
import {paperDrafts} from './grade-drafts.js';
import {forgetPaperReview} from './review-place.js';
import {removePaperRound} from './paper-rounds.js';
import {onPad,sendPad} from './ipad-host.js';

export async function forgetRoundState(rounds){
  for(const {id,hash,doc} of rounds){
    paperDrafts.forget({id:doc},{id});
    forgetPaperReview(id);
    if(onPad)await sendPad('forgetRound',{scope:id,hash}).catch(()=>{});
  }
}

export async function deleteRound(doc,attempt,selected){
  const record={id:attempt.id,hash:doc.hash,doc:doc.id};
  // One transaction covers scores, original ink, OMR, calendar and rankings.
  // Leave both the PDF file store and unrelated question notes untouched.
  const result=await transaction(['meta','studyLog'],'readwrite',({meta,studyLog},read,done)=>{
    read(meta.get('archive'),s=>{
      if(!s)throw Error('회차를 다시 열어 주세요.');
      const session=removePaperRound(s,doc,attempt,selected);
      removeRoundLog(studyLog,read,s,[record],new Set([doc.id]));
      eraseRoundInk(meta,record);
      meta.put(crypto.randomUUID(),revisionKey);
      meta.put(s,'archive');
      done({session,archive:s});
    });
  });
  await forgetRoundState([record]);
  return result;
}
