export function exactRanges(text,ranges){
  return typeof text==='string'&&Array.isArray(ranges)&&ranges.length%2===0&&ranges.every((n,i)=>
    Number.isInteger(n)&&n>=0&&n<=text.length&&(i===0||n>ranges[i-1]||i%2===0&&n===ranges[i-1])&&!/[\uDC00-\uDFFF]/.test(text.charAt(n)));
}
export function combinationFix(text,ranges,kind,values){
  if(!Array.isArray(values)||!exactRanges(text,ranges)||!values.every(s=>typeof s==='string'&&s.trim()))return;
  if(kind!=='set'&&!values.length)return;
  if(kind==='sequence')return ['판정 순서',values.join(' ')];
  if(kind==='order')return ['바른 순서',values.join(' → ')];
  if(kind!=='set')return;
  const omit=[];
  for(let i=0;i<ranges.length;i+=2)omit.push(text.slice(ranges[i],ranges[i+1]));
  if(!omit.length&&!values.length)return;
  return ['조합 수정',[omit.length&&omit.join('·')+' 제외',values.length&&values.join('·')+' 추가'].filter(Boolean).join(' · ')];
}

// The HTML reader retains certain PDF line breaks. Work on actual text nodes,
// leave element boundaries, listeners, the numbering and the crop intact.
export function alignInk(text,ranges,rendered){
  if(!exactRanges(text,ranges)||!ranges.length||typeof rendered!=='string')return;
  const spots=s=>Array.from(s.matchAll(/\S/g),m=>m.index);
  const from=spots(text),to=spots(rendered);
  if(from.length!==to.length||from.some((p,i)=>text[p]!==rendered[to[i]]))return;
  const result=[];
  for(let i=0;i<ranges.length;i+=2){
    const start=from.findIndex(p=>p>=ranges[i]);
    if(start<0||from[start]>=ranges[i+1])return;
    let last=start;
    while(from[last+1]<ranges[i+1])last++;
    result.push(to[start],to[last]+1);
  }
  return result;
}
