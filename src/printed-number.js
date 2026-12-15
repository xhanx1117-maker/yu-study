// PDF user space (origin at the bottom left). Only the first line of the
// first body crop is eligible. Never infer a number from its shape or size.
export function printedNumber(chars,[left,bottom,right,top],number){
  const inside=chars.filter(c=>c.r>left&&c.l<right&&c.t>bottom&&c.b<top);
  if(!inside.length)return;
  const first=inside.reduce((a,b)=>a.base>b.base?a:b);
  const line=inside.filter(c=>Math.abs(c.base-first.base)<=2).sort((a,b)=>a.l-b.l);
  const prefix=line.slice(0,12).map(c=>c.char).join('');
  const match=/^(?:문제?)?(\d{1,3})[.)．](?!\d)/u.exec(prefix);
  if(!match||Number(match[1])!==number)return;
  const symbols=line.slice(0,match[0].length);
  const digits=symbols.filter(c=>/\d/.test(c.char));
  const l=symbols[0].l,r=symbols.at(-1).r;
  const t=Math.max(...symbols.map(c=>c.t)),b=Math.min(...symbols.map(c=>c.b));
  const size=Math.max(...digits.map(c=>c.t-c.b))/.72;
  // A number beside a framed English passage sits slightly above its
  // first baseline. Require the start of the passage to be alongside it.
  const beside=line.length===symbols.length;
  const next=beside?inside.filter(c=>c.l>r&&c.base<first.base&&first.base-c.base<size*.85)
    .sort((a,b)=>a.l-b.l)[0]:line[symbols.length];
  if(!(size>=5&&size<=30&&l>=left&&l-left<size*1.25&&t<=top&&top-t<size*3&&b>=bottom&&
    r<right&&r-l<=size*5))return;
  if(next&&(next.l-r<(beside?size*.6:.6)||next.l-r>=size*4||next.r>right))return;
  if(symbols.some((c,i)=>!c.object||c.l>=c.r||c.t<=c.b||i&&c.l-symbols[i-1].r>size))return;
  const other=chars.filter(c=>!symbols.includes(c));
  if(other.some(c=>c.r>l-.4&&c.l<r+.4&&c.t>b-.4&&c.b<t+.4))return;
  const objects=new Set(symbols.map(c=>c.object));
  const separate=!other.some(c=>objects.has(c.object));
  // Some dialogue questions start with just the number and a screenshot.
  // Require an isolated number object at the margin and choices below.
  if(!next&&!(separate&&l-left<size&&top-t<size&&inside.some(c=>c.t<b-size&&/^[①-⑤]$/u.test(c.char))))return;
  const limit=Math.min(next?next.l-size*.2:right,r+size*.28);
  if(limit-l<size*.55)return;
  return {objects,separate,box:{l,r,b,t,base:digits[0].base,size,limit}};
}
