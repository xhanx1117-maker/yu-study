import {versioned} from './replica.js';

export function setBookletPreference(s,group,paperId){
  if(!group.options.some(o=>o.paperId===paperId))throw Error('선택할 책형을 확인하세요.');
  const rows=s.bookletPreferences??=[],old=rows.find(r=>r.id===group.id);
  if(old?.paperId===paperId)return;
  const next={id:group.id,paperId,revision:crypto.randomUUID(),parents:old?[...new Set([...old.parents,old.revision])]:[]};
  if(old)Object.assign(old,next);else rows.push(next);
}
export function validateBookletPreferences(rows){
  const id=v=>typeof v==='string'&&/^PRB-[0-9A-F]{16}$/.test(v);
  if(!Array.isArray(rows)||new Set(rows.map(r=>r?.id)).size!==rows.length||rows.some(r=>!r||!id(r.id)||!id(r.paperId)||
      typeof r.revision!=='string'||!r.revision||!Array.isArray(r.parents)||r.parents.some(p=>typeof p!=='string'||!p)))throw Error('대표 책형 설정을 확인하세요.');
}
export function mergeBookletPreferences(local=[],incoming=[],choices){
  const rows=new Map(local.map(r=>[r.id,r]));
  for(const r of incoming)rows.set(r.id,versioned(rows.get(r.id),r,'대표 책형 '+r.id,choices));
  return [...rows.values()];
}
