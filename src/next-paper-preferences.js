import {versioned} from './replica.js';

export function validateNextPreferences(rows){
  if(!Array.isArray(rows)||new Set(rows.map(r=>r?.id)).size!==rows.length||rows.some(r=>
    !r||typeof r.id!=='string'||!r.id||!Array.isArray(r.keys)||!r.keys.includes(r.id)||
    r.keys.some(k=>typeof k!=='string'||!k)||typeof r.title!=='string'||typeof r.subject!=='string'||
    !['solved','skip','reserved','available'].includes(r.mode)||typeof r.revision!=='string'||!r.revision||
    !Array.isArray(r.parents)||r.parents.some(p=>typeof p!=='string')))throw Error('추천 제외 설정 형식 오류');
}

export function setNextPreference(archive,entry,mode){
  const rows=archive.nextPaperPreferences??=[];
  // Keep released entries as tombstones so that merging an older backup cannot restore an exclusion.
  const matches=rows.filter(r=>r.subject===entry.subject&&r.keys.some(k=>entry.keys.includes(k)));
  if(!matches.length){
    rows.push({id:entry.id,subject:entry.subject,title:entry.title,keys:[...entry.keys],mode,revision:crypto.randomUUID(),parents:[]});
    return;
  }
  for(const r of matches){
    r.keys=[...new Set([...r.keys,...entry.keys])];
    r.title=entry.title;
    r.parents=[...new Set([...r.parents,r.revision])];
    r.revision=crypto.randomUUID();
    r.mode=mode;
  }
}

export function mergeNextPreferences(local=[],incoming=[],choices){
  const rows=[...local];
  for(const remote of incoming){
    const position=rows.findIndex(r=>r.id===remote.id||r.subject===remote.subject&&(r.keys.includes(remote.id)||remote.keys.includes(r.id)));
    if(position<0){rows.push(remote);continue}
    const current=rows[position],merged=versioned(current,remote,'추천 제외 · '+remote.title,choices);
    rows[position]={...merged,keys:[...new Set([...merged.keys,...current.keys,...remote.keys])]};
  }
  return rows;
}
