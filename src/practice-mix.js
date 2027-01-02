// A user-picked pair is an explicit practice request, never evidence of
// confusion. No automatic assignment from shared tags or wrong answers.
export function mixSides(rows,subject,topics,limit){
  const empty=[[],[]];
  if(!['행정법','행정학'].includes(subject)||topics.length!==2||new Set(topics).size!==2||
     topics.some(id=>!id||id==='-'))return empty;
  const candidates=[],groups=new Map();
  for(const row of rows){
    const side=topics.indexOf(row.ids[0]);
    if(side<0||row.subject!==subject||row.ids.includes(topics[1-side])||!row.primaryVerified||
        row.conflict||row.textOnly||!row.answers.length||!row.verdict||!row.distinct||!row.stable||!row.content)continue;
    let parsed;
    try{parsed=JSON.parse(row.distinct)}catch{continue}
    if(!Array.isArray(parsed)||parsed.length!==6)continue;
    const [name,,shared,stem,passage,choices]=parsed;
    if(name!==subject||!stem||!Array.isArray(choices)||choices.length!==row.size)continue;
    const signatures=['id:'+row.stable,'file:'+row.content+'#'+row.number,
      'q:'+JSON.stringify([shared,stem,passage,choices])];
    if(shared)signatures.push('shared:'+shared);
    if(passage)signatures.push('body:'+passage);
    for(const signature of signatures){
      const known=groups.get(signature);
      groups.set(signature,known===undefined||known===side?side:-1);
    }
    candidates.push({row,side,signatures});
  }
  const sides=[[],[]],seen=new Set();
  for(const {row,side,signatures} of candidates){
    if(signatures.some(k=>seen.has(k)||groups.get(k)!==side))continue;
    sides[side].push(row);
    for(const k of signatures)seen.add(k);
  }
  const count=Math.min(sides[0].length,sides[1].length,Math.floor((limit||300)/2),150);
  return sides.map(group=>group.slice(0,count));
}

export function mixOrder(sides,random=Math.random){
  // Each block has two of each. Independent permutations keep the next
  // question unpredictable, even if the original list was sorted by year.
  const rows=[];
  for(let i=0;i<sides[0].length;i+=2){
    const block=sides.flatMap(group=>group.slice(i,i+2));
    for(let k=block.length-1;k>0;k--){
      const j=Math.floor(random()*(k+1));
      [block[k],block[j]]=[block[j],block[k]];
    }
    rows.push(...block);
  }
  return rows;
}
