import {inScope} from './performance.js';

// A wrong and a second copy of the same printed item in one sitting are one
// observation. A later confident answer settles that item. Keep the actual
// exam scores intact and only change the order and allocation of new drills.
export function trainingSignals(index,topics,scope={}){
  const groups=new Map(topics.map(t=>[t.theme,{items:new Map(),clear:new Set(),wrong:0,flags:0}]));
  for(const a of index.attempts){
    if(!inScope(a,scope))continue;
    const outcomes=new Map();
    for(const q of a.entries){
      const g=groups.get(q.theme);
      if(!g)continue;
      if(!outcomes.has(g))outcomes.set(g,new Map());
      const sitting=outcomes.get(g),prev=sitting.get(q.key);
      if(!prev||q.wrong||q.flag&&!prev.wrong)sitting.set(q.key,q);
    }
    for(const [g,sitting] of outcomes){
      let missed=false;
      for(const [key,q] of sitting){
        const row=g.items.get(key)||{misses:0};
        if(q.wrong){g.wrong++;row.misses++}
        if(q.flag)g.flags++;
        row.repeat=Boolean(row.repeat||q.repeatedWrong||row.misses>1);
        row.wrong=q.wrong;row.flag=q.flag;
        g.items.set(key,row);
        if(q.wrong||q.flag)missed=true;
        else if(q.first)g.clear.add(key);
      }
      // Position on one sheet does not establish a recovery after a miss.
      if(missed)g.clear.clear();
    }
  }
  return topics.map(t=>{
    const g=groups.get(t.theme),rows=[...g.items.values()];
    const open=rows.filter(q=>q.wrong||q.flag);
    const repeat=open.filter(q=>q.repeat).length;
    const resolved=rows.filter(q=>q.misses&&!q.wrong&&!q.flag).length;
    const fresh=g.clear.size,improved=fresh>=3&&g.wrong+g.flags>0;
    const unresolved=open.reduce((n,q)=>n+(q.wrong?3:1)+(q.repeat?2:0),0);
    // Retain a small review share for recovered types. Re-reading one old
    // item cannot create a streak of successful new questions.
    const base=(unresolved+.45*resolved)/(rows.length+3);
    const priority=(g.wrong||g.flags)?Math.max(.1,base*(improved ? .45 : 1)*(repeat?1.35:1)):0;
    const label=repeat?'반복 오답 '+repeat:improved?'새 문항 '+fresh+'개 연속 정답':
      resolved&&!open.length?'재풀이 회복 '+resolved:'';
    return {...t,priority,repeat,resolved,improved,fresh,label,wrong:g.wrong,flags:g.flags};
  }).sort((a,b)=>b.priority-a.priority||b.repeat-a.repeat||b.wrong-a.wrong);
}
