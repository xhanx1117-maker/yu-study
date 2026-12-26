// Addresses are one-based printed serials. The original may repeat at
// several positions, or share a passage with another printed question.
const positive=(v,limit)=>Number.isSafeInteger(v)&&v>0&&v<=limit;
const unit=v=>Number.isFinite(v)&&v>=0&&v<=1;
const round=v=>Math.round(v*1e7)/1e7;
export const itemId=ref=>ref.occurrence||ref.doc+'#'+ref.number;
export function validLayout(data,count){
  if(!data||data.version!==1||!positive(data.pages,3000)||!positive(count,300)||
     !Array.isArray(data.sizes)||data.sizes.length!==count||!data.sizes.every(n=>n===4||n===5)||
     !Array.isArray(data.targets)||!Array.isArray(data.zones)||data.zones.length>count*32)return false;
  const seen=new Set();
  const valid=v=>positive(v?.n,count)&&positive(v.page,data.pages)&&[v.x,v.y,v.w,v.h].every(unit)&&v.w>0&&v.h>0;
  for(const t of data.targets){
    if(!valid(t)||!Number.isInteger(t.choice)||t.choice<0||t.choice>data.sizes[t.n-1]||t.w>=.3||t.h>=.2||seen.has(t.n*10+t.choice))return false;
    seen.add(t.n*10+t.choice);
  }
  for(const [i,size] of data.sizes.entries()){
    const present=Array.from({length:size},(_,c)=>seen.has((i+1)*10+c+1));
    if(present.some(Boolean)&&!present.every(Boolean))return false;
  }
  return data.zones.every(z=>valid(z)&&z.x+z.w<=1.00001&&z.y+z.h<=1.00001);
}
export function projectWorkbook(book,indices,defaults=[]){
  const {plan,questionOrder:refs}=book;
  const {width,height}=plan;
  const ids=new Map(refs.map((r,i)=>[itemId(r),i]));
  const anchors=refs.map(()=>new Map()),ambiguous=new Set(),zones=[];
  const sizes=refs.map((r,i)=>{
    const size=indices.get(r.doc)?.size(r.number);
    return size===4||size===5?size:defaults[i]===4?4:5;
  });
  for(const [j,sheet] of plan.pages.entries())for(const item of sheet.placements){
    const i=ids.get(item.item);
    if(i===undefined||item.part?.wholePage)continue;
    const n=i+1,page=j+1,r=refs[i],part=item.part;
    const out=anchors[i],stamp=(choice,x,y,w,h)=>{
      if(choice&&out.has(choice))ambiguous.add(i);
      out.set(choice,{n,page,choice,x:round(x/width),y:round(y/height),w:round(w/width),h:round(h/height)});
    };
    const head=item.printedHead;
    if(head&&(item.kind==='crop'||!out.has(0)))stamp(0,head.x,head.y,head.w,head.h);
    if(item.kind!=='crop'||part.shared)continue;
    zones.push({n,page,x:round(item.x/width),y:round(item.y/height),w:round(item.w/width),h:round(item.h/height)});
    const left=part.x+item.sourceX,top=part.y+item.sourceY;
    for(const t of indices.get(r.doc)?.numbers.get(r.number)||[]){
      if(t.page!==part.region.page||(!t.choice&&(head||out.has(0))))continue;
      const x=t.x*part.pageWidth-left,y=t.y*part.pageHeight-top;
      if(x<0||x>=item.sourceW||y<0||y>=item.sourceH)continue;
      stamp(t.choice,item.x+x*item.scale,item.y+y*item.scale,t.w*part.pageWidth*item.scale,t.h*part.pageHeight*item.scale);
    }
  }
  const targets=[];
  for(const [i,out] of anchors.entries()){
    if(out.has(0))targets.push(out.get(0));
    // A cut-off or ambiguous set is never partly interactive. The OMR
    // still accepts every answer even on an image-only source.
    const choices=Array.from({length:sizes[i]},(_,c)=>out.get(c+1));
    if(ambiguous.has(i)||!choices.every(Boolean))continue;
    if(!out.has(0))choices[0].gradeMargin=true;
    targets.push(...choices);
  }
  const geometry={version:1,pages:plan.pages.length,sizes,targets,zones};
  if(!validLayout(geometry,refs.length))throw Error('시험지의 문항 위치를 확인할 수 없어요.');
  return geometry;
}

// Optional, numeric-only positioning data for older prints. Every lookup is
// by the complete immutable PDF digest. A similar title is not a match.
export function readPrintLayout(raw,count){
  if(!Array.isArray(raw)||raw.length!==3||!Array.isArray(raw[2])||raw[2].length>count*38)return;
  const [pages,sizes,rects]=raw,targets=[],zones=[];
  for(const a of rects){
    if(!Array.isArray(a)||a.length!==7||!a.every(Number.isSafeInteger))return;
    const [n,choice,page,x,y,w,h]=a,t={n,page,x:x/1e6,y:y/1e6,w:w/1e6,h:h/1e6};
    if(choice===-1)zones.push(t);
    else targets.push({...t,choice});
  }
  const result={version:1,pages,sizes,targets,zones};
  if(validLayout(result,count))return result;
}
