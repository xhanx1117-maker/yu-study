import {inScope} from './performance.js';
import {rangeFor} from './diagnosis-model.js';

// Look at distinct questions, with the latest sitting deciding each one.
// Include the whole boundary sitting. Numbering inside a test is arbitrary.
function recentWindow(rows,since){
  const recent=rows.filter(q=>q.day&&q.day>=since).sort((a,b)=>b.order-a.order);
  const cutoff=recent[4]?.order??0;
  const sample=recent.filter(q=>q.order>=cutoff);
  return {tested:sample.length,misses:sample.filter(q=>q.wrong).length};
}

// A wrong and a second copy of the same printed item in one sitting are one
// observation. A later confident answer settles that item. Keep the actual
// exam scores intact and only change the order and allocation of new drills.
export function trainingSignals(index,topics,scope={}){
  const groups=new Map(topics.map(t=>[t.theme,{concept:t.concept,items:new Map(),clear:new Set(),wrong:0,flags:0}]));
  const holds=index.trainingHolds,independent=index.independent?.(scope.to,scope.profiles,scope.pace)??(q=>q.first);
  // A second clean-looking copy cannot override a recorded hint on the first.
  const severity=q=>q.wrong?3:q.flag?2:holds?.has(q)?1:0;
  let order=0,last='';
  for(const a of index.attempts){
    if(!inScope(a,scope))continue;
    order++;if(a.day>last)last=a.day;
    const outcomes=new Map();
    for(const q of a.entries){
      const g=groups.get(q.theme);
      if(!g||g.concept&&q.concept!==g.concept||holds?.get(q)==='omitted'||holds?.get(q)==='support')continue;
      if(!outcomes.has(g))outcomes.set(g,new Map());
      const sitting=outcomes.get(g),prev=sitting.get(q.key);
      if(!prev||severity(q)>severity(prev))sitting.set(q.key,q);
    }
    for(const [g,sitting] of outcomes){
      let interrupted=false;
      for(const [key,q] of sitting){
        // Help breaks this theme's streak without recording a new error,
        // inventing a flag or resolving a previous miss on the same item.
        if(holds?.has(q)){interrupted=true;continue}
        const row=g.items.get(key)||{misses:0};
        if(q.wrong){g.wrong++;row.misses++}
        if(q.flag)g.flags++;
        row.repeat=Boolean(row.repeat||(index.priorMiss?.has(q)??q.repeatedWrong)||row.misses>1);
        row.wrong=q.wrong;row.flag=q.flag;row.order=order;row.day=a.day;
        g.last=a.day;
        g.items.set(key,row);
        if(q.wrong||q.flag)interrupted=true;
        else if(independent(q))g.clear.add(key);
      }
      // Position on one sheet does not establish a recovery after a miss.
      if(interrupted)g.clear.clear();
    }
  }
  const to=scope.to||last,since=to?rangeFor('30일',to)[0]:'';
  return topics.map(t=>{
    const g=groups.get(t.theme),rows=[...g.items.values()];
    const open=rows.filter(q=>q.wrong||q.flag);
    const repeat=open.filter(q=>q.wrong&&q.repeat).length;
    const resolved=rows.filter(q=>q.misses&&!q.wrong&&!q.flag).length;
    const fresh=g.clear.size,improved=fresh>=3&&g.wrong+g.flags>0;
    const recent=recentWindow(rows,since);
    const rate=recent.misses/(recent.tested||1);
    const surge=recent.misses>=2&&rate>=.4;
    const status=improved?'회복 중':repeat?'반복 취약':surge?'최근 취약':'';
    const label=improved?'회복 중 · 새 문항 '+fresh+'개 연속 정답':
      repeat?'반복 취약 · 다시 틀린 문항 '+repeat+'개':
      surge?'최근 취약 · '+recent.tested+'문항 중 '+recent.misses+'개 오답':
      resolved&&!open.length?'재풀이 정답 '+resolved+'개':'';
    const unresolved=open.reduce((n,q)=>n+(q.wrong?3:1)+(q.wrong&&q.repeat?2:0),0);
    // One old item revisited often cannot prove recovery. Three clean new
    // items lower the drill share without discarding the historical misses.
    const base=(unresolved+.45*resolved)/(rows.length+3);
    const weight=improved?Math.min(.25,base*.35):base+(repeat ? .65 : 0)+(surge ? .5+rate : 0);
    const priority=g.wrong||g.flags?Math.max(.1,weight):0;
    return {...t,priority,repeat,resolved,improved,fresh,label,status,recent,signalDay:g.last||'',wrong:g.wrong,flags:g.flags};
  }).sort((a,b)=>b.priority-a.priority||b.repeat-a.repeat||b.wrong-a.wrong);
}
