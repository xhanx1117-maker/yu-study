import {get,putMeta} from './db.js';
import {bankQuestions} from './official-bank.js';
import {partitionEdition} from './official-law-partition.js';
import {ratingTableEdition} from './official-rating-table.js';
import {remediesEdition} from './official-law-remedies.js';
import {questionEntry,relatedEntries} from './related-study.js';

// Derived files live on this device. A content hash changes whenever the original changes.
const pending=new Map();
export async function searchBook(p){
  const key=(partitionEdition(p)||ratingTableEdition(p)||remediesEdition(p)?'bank-search:2:':'bank-search:1:')+p.contentHash;
  if(pending.has(key))return pending.get(key);
  const task=(async()=>{
    const stored=await get('meta',key);if(stored)return stored;
    const rows=(await bankQuestions(p)).map(questionEntry);
    try{await putMeta(key,rows)}catch(e){if(e.name!=='QuotaExceededError')throw e}
    return rows;
  })();
  pending.set(key,task);
  try{return await task}finally{pending.delete(key)}
}
export async function relatedQuestions(s,p,q,active){
  const source={...questionEntry(q),subject:p.subject,examId:p.examId};
  const tags=new Map((s.bankTags||[]).map(t=>[t.id,t])),hits=[];
  for(const paper of s.officialPapers||[]){
    if(!active())return [];
    if(paper.subject!==p.subject||paper.examId===p.examId)continue;
    const rows=await searchBook(paper);
    hits.push(...relatedEntries(source,rows.map(row=>({paper,row})),tags,5));
  }
  hits.sort((a,b)=>b.score-a.score||b.paper.year.localeCompare(a.paper.year)||a.id.localeCompare(b.id));
  const seen=new Set();return hits.filter(r=>{if(seen.has(r.group))return false;seen.add(r.group);return true}).slice(0,5);
}
