import {localStudySource} from './analysis-policy.js';
import {questionSignature} from './library-question-duplicates.js';
import {passageBlocks} from './session-passages.js';
import {regionRecord} from './region-records.js';

// A passage links exposure, not answer identities. Reuse the print rules
// for explicit number ranges and shared crops, once per requested original.
export function passageIndex(docs,questions,resources){
  const local=localStudySource();
  const cache=new Map(),texts=new Map(),signatures=new Map();
  function verifiedText(doc,n){
    const id=doc.id+'#'+n;
    if(!texts.has(id)){
      const q=questions.get(id)||{number:n},record=regionRecord(doc,q);
      const text=record.text;
      if(record.reviewed===true&&typeof text==='string'&&!record.visual&&!q.visual&&
          !record.warnings?.length&&!q.warnings?.length&&!/[\uE000-\uF8FF]|다음\s*(표|그림|도식|도표|그래프)/u.test(text)){
        const signature=questionSignature({text,number:n},record);
        if(signature){
          const key=doc.subject+'|'+signature;
          if(!signatures.has(key))signatures.set(key,'copy:'+id);
          texts.set(id,signatures.get(key));
        }
      }
      if(!texts.has(id))texts.set(id,undefined);
    }
    return texts.get(id);
  }
  return (id,n)=>{
    const doc=docs.get(id);
    if(!doc)return;
    if(!['영어','국어'].includes(doc.subject))return verifiedText(doc,n);
    if(!cache.has(id)){
      const rows=Array.from({length:doc.count},(_,i)=>{
        const number=i+1,q=questions.get(id+'#'+number)||{number};
        const record=regionRecord(doc,q);
        return {doc,number,text:record.text||q.text,examRegions:record.regions};
      });
      // An identified catalog sitting takes precedence over the file: a
      // combined PDF may contain multiple papers. Local copies of one PDF
      // share a context only for the same subject and the same reading range.
      const paper=resources?.paperFor?.(doc)?.id||doc.officialPaperId;
      const source=paper?['paper',paper]:['local',local(doc)];
      const shared=new Map();
      for(const {rows:block} of passageBlocks(rows))if(block.length>1){
        const key=JSON.stringify([doc.subject,...source,block[0].number,block.at(-1).number]);
        for(const r of block)shared.set(r.number,key);
      }
      cache.set(id,shared);
    }
    return cache.get(id).get(n)||verifiedText(doc,n);
  };
}

// Consume observations in time order. A wrong-note event and its grade
// can refer to the same original. Only a different member of a previously
// encountered passage loses its independent context, never its actual score.
export function repeatedReading(passage){
  const owner=new Map();
  return e=>{
    const key=passage?.(e.doc,e.number);
    if(!key)return false;
    if(!owner.has(key))owner.set(key,e.id);
    return owner.get(key)!==e.id;
  };
}

// Profiles live only for this visit. Two catalog groups can represent
// different editions of one complete question. Never compare titles, stems
// alone or numbers from two unrelated papers.
export function profileCopies(profiles,docs,resources){
  if(!profiles?.size||typeof profiles.get!=='function')return;
  const rows=new Map(),seen=new Set();
  return q=>{
    if(!rows.has(q.doc)){
      const d=docs.get(q.doc),paper=resources?.paperFor?.(d);
      const id=paper?.id||d.officialPaperId||d.id;
      const list=paper?.subject&&paper.subject!==q.subject?null:profiles.get(id);
      rows.set(q.doc,new Map((list||[]).map(r=>[r.number,r])));
    }
    const row=rows.get(q.doc).get(q.number);
    if(!row)return false;
    const group=row.group&&q.subject+'|group|'+row.group;
    const content=row.content&&q.subject+'|body|'+row.content;
    const copy=group&&seen.has(group)||content&&seen.has(content);
    if(group)seen.add(group);
    if(content)seen.add(content);
    return Boolean(copy);
  };
}
