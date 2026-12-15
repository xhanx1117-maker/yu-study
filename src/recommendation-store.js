import {get,transaction} from './db.js';
import {recentSnapshots,recommendationSnapshot} from './recommendation-outcomes.js';

const key=subject=>'next-paper:feedback:'+subject;
export async function feedbackRecords(subject){
  const storageKey=key(subject),saved=await get('meta',storageKey);
  const records=recentSnapshots(saved,Date.now());
  if(!Array.isArray(saved)||saved.length===records.length)return records;
  // Prune expired entries even if no new paper is opened. An older read
  // cannot overwrite a more recent write from a different tab.
  try{
    return await transaction(['meta'],'readwrite',({meta},read,done)=>{
      read(meta.get(storageKey),current=>{
        const rows=recentSnapshots(current,Date.now());
        if(rows.length)meta.put(rows,storageKey);
        else meta.delete(storageKey);
        done(rows);
      });
    });
  }catch{return records}
}

export function logRecommendation(item,action,sheetId){
  const at=Date.now(),entry=recommendationSnapshot(item,action,at,sheetId);
  if(!entry)return;
  const storageKey=key(item.d.subject);
  return transaction(['meta'],'readwrite',({meta},read)=>{
    read(meta.get(storageKey),old=>{
      const rows=recentSnapshots(old,at);
      // Don't let repeated taps on one original fill the local journal.
      const last=rows[0];
      if(last?.hash===entry.hash&&last.source===entry.source&&last.action===action&&last.sheetId===sheetId&&at-last.at<60000)return;
      meta.put([entry,...rows].slice(0,48),storageKey);
    });
  });
}

export function clearFeedback(subject){
  return transaction(['meta'],'readwrite',({meta})=>meta.delete(key(subject)));
}
