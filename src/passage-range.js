// "문 7. ~ 문 8." and "7~8" are both found inside printed brackets.
export const passagePrefix=/[\[(【［]\s*(?:문(?:제)?\s*)?(\d{1,3})\s*\.?\s*[~～∼–－-]\s*(?:문(?:제)?\s*)?(\d{1,3})\s*\.?\s*[\])】］]/u;

// PDF.js may emit "[8", "～" and "9]" as three runs. Join only a full
// range on the same baseline, before its digits can be mistaken for questions.
export function joinPassageRanges(lines){
  const result=[];
  for(let i=0;i<lines.length;i++){
    let line=lines[i];
    if(/[\[(【［]/u.test(line.str)&&!passagePrefix.test(line.str)){
      let str=line.str,right=line.right;
      for(let j=i+1;j<lines.length&&j<=i+20;j++){
        const part=lines[j],gap=part.x-right;
        if(Math.abs(part.base-line.base)>line.h*.45||gap<-.005||gap>.015||/[\[(【［]/u.test(part.str))break;
        str+=part.str;right=part.right;
        if(passagePrefix.test(str)){
          line={...line,str,right};i=j;break;
        }
        if(/[\])】］]/u.test(str))break;
      }
    }
    result.push(line);
  }
  return result;
}

// A selected question can be the only surviving member of [8~9].
// Cover only the verified, separate prefix at the very start of a shared
// region. A combined run, overlap or a bracket inside the reading is unsafe.
export function passageMarker(lines,part){
  const {pageWidth:w,pageHeight:h,x,y,width,height,range}=part;
  if(!range)return;
  const within=lines.filter(l=>l.right*w>x&&l.x*w<x+width&&l.base*h>=y&&l.base*h<y+Math.min(24,height));
  const first=within.sort((a,b)=>Math.abs(a.base-b.base)<.004?a.x-b.x:a.base-b.base)[0];
  if(!first||first.x*w<x-.5||first.x*w>x+22||first.right*w>x+width||first.base*h>y+21)return;
  const match=passagePrefix.exec(first.str.trim());
  if(!match||match[0]!==first.str.trim()||+match[1]>range.original||+match[2]<range.original||
     +match[1]>=+match[2]||(+match[1]===range.first&&+match[2]===range.last))return;
  const left=first.x*w,right=first.right*w,baseline=first.base*h;
  if(right-left<14||right-left>96||first.h*h>20||first.h*h<6)return;
  const top=Math.max(y,first.y*h-1),bottom=Math.min(y+height,first.bottom*h+1);
  if(within.some(l=>l!==first&&l.x*w<right+1.5&&l.right*w>left-1.5&&l.y*h<bottom&&l.bottom*h>top))return;
  return {left:Math.max(x,left-.75)-x,right:Math.min(x+width,right+.75)-x,
    top:top-y,bottom:bottom-y,base:baseline-y,text:range.first===range.last?'['+range.first+']':'['+range.first+' - '+range.last+']'};
}
