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
