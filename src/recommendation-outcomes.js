// Only an explicit open/export is evidence of acting on a recommendation.
// Store its predictions *before* grading. No scores, titles or answers are
// copied to this cache, and no entry can change a session or an exclusion.
const dayMs=86400000;
const signals=['review','check','gap','challenge','ordinary'];
export const recommendationSource=d=>d.officialPaperId||d.id;
export function recommendationSnapshot(item,action,at=Date.now(),sheetId){
  const {d,opportunities}=item;
  if(!opportunities?.length||!d.hash||!recommendationSource(d))return;
  const entries=sheetId&&item.quick?opportunities.filter(q=>item.quick.includes(q.number)):opportunities;
  if(!entries.length)return;
  return {at,hash:d.hash,source:recommendationSource(d),action,...(sheetId?{sheetId}:{}),
    items:entries.map(q=>[q.number,q.signal])};
}
export function recentSnapshots(list,now){
  if(!Array.isArray(list))return [];
  return list.filter(r=>r&&typeof r.hash==='string'&&typeof r.source==='string'&&
    Number.isFinite(r.at)&&r.at<=now&&now-r.at<90*dayMs&&
    Array.isArray(r.items)&&r.items.length>0&&r.items.length<=500&&
    r.items.every(q=>Array.isArray(q)&&Number.isInteger(q[0])&&q[0]>0&&signals.includes(q[1])))
    .sort((a,b)=>b.at-a.at).slice(0,48);
}

function counter(){return {tested:0,missed:0,doubt:0}}
function update(target,e){
  target.tested++;
  if(!e.correct)target.missed++;
  else if(e.uncertain)target.doubt++;
}

export function trackOutcomes(list,now){
  const histories=new Map(),trials=new Set(),all=counter(),selected=counter(),signalsUsed=new Map();
  for(const r of recentSnapshots(list,+now)){
    if(!histories.has(r.hash))histories.set(r.hash,[]);
    histories.get(r.hash).push({...r,items:new Map(r.items)});
  }
  function firstGrade(d,n,e,worksheet){
    if(!histories.has(d.hash))return;
    const time=Date.parse(e.time);
    // Opening a file never counts as solving it. A targeted worksheet can
    // validate only its own saved subset, not another sheet with that source.
    const record=histories.get(d.hash).find(r=>r.source===recommendationSource(d)&&
      r.at<time&&time<=+now&&time-r.at<30*dayMs&&
      r.sheetId===worksheet&&r.items.has(n));
    if(!record)return;
    trials.add(record.source);
    const label=record.items.get(n);
    if(!signalsUsed.has(label))signalsUsed.set(label,counter());
    update(all,e);update(signalsUsed.get(label),e);
    if(label!=='ordinary')update(selected,e);
  }
  function finish(){
    // Compare subsequent first tries against other questions from recommended
    // originals. Shrink towards neutral and strictly bound the ranking effect.
    const baseline=signalsUsed.get('ordinary'),weights=new Map();
    if(trials.size>=3&&baseline?.tested>=12){
      const rate=(baseline.missed+.5*baseline.doubt+1)/(baseline.tested+4);
      for(const [label,row] of signalsUsed){
        if(label==='ordinary'||row.tested<8)continue;
        const adjusted=(row.missed+.5*row.doubt+12*rate)/(row.tested+12);
        weights.set(label,Math.max(-.2,Math.min(.2,adjusted-rate)));
      }
    }
    return {trials:trials.size,all,selected,weights};
  }
  return {firstGrade,finish};
}
