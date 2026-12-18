// Each height already includes the blank space for handwriting. Keep a
// statement and its context on one side of the gutter, in printed order.
function pack(heights,area){
  const pages=[[[]]];
  let cols=pages[0],col=cols[0],used=0;
  for(const [i,height] of heights.entries()){
    if(height>area)throw Error((i+1)+'번은 한 단을 넘어가요. 긴 사례는 원문에서 복습해 주세요.');
    if(used+height>area){
      if(cols.length===2){cols=[];pages.push(cols)}
      col=[];cols.push(col);used=0;
    }
    col.push({i,height});used+=height;
  }
  for(const page of pages){
    const all=page.flat(),sum=all.reduce((s,b)=>s+b.height,0);
    let left=0,diff=Infinity,pos=all.length;
    for(let j=0;j<all.length;j++){
      left+=all[j].height;
      if(left>area)break;
      const gap=Math.abs(sum-2*left);
      if(sum-left<=area&&gap<diff){diff=gap;pos=j+1}
    }
    page.splice(0,page.length,all.slice(0,pos),all.slice(pos));
  }
  return pages;
}

// Line up answers and questions on the desk whenever both sides can
// retain their minimum page count. Otherwise compact the longer side independently.
export function oxLayout(questions,answers,area){
  const q=pack(questions,area),a=pack(answers,area);
  if(q.length===a.length){
    const shared=pack(questions.map((height,i)=>Math.max(height,answers[i])),area);
    if(shared.length===q.length)return [shared,shared];
  }
  return [q,a];
}
