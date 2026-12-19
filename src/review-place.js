// Session-only view state. No question text, answers, PDF nodes or grading
// objects are retained here. A new attempt must always start independently.
const places=new Map();
export function reviewPlace(sheet,attempt,scope='review'){
  const id=sheet.id||sheet.refs[0]?.doc;
  const key=attempt?.id&&id?JSON.stringify([scope,id,attempt.id]):null;
  return {
    read(){
      const saved=key&&places.get(key);
      if(!saved)return;
      const ref=sheet.refs[saved.serial-1];
      if(ref?.doc!==saved.doc||ref?.number!==saved.number)return;
      const includes=values=>new Set(values).has(saved.serial);
      if(saved.mark!==(includes(attempt.wrong)?'wrong':includes(attempt.uncertain)?'flag':''))return;
      return saved;
    },
    write(serial,mark,mode){
      if(!key)return;
      places.delete(key);
      const ref=sheet.refs[serial-1];
      if(!ref||!mark)return;
      places.set(key,{serial,mode,mark,doc:ref.doc,number:ref.number});
      if(places.size>32)places.delete(places.keys().next().value);
    }
  };
}

export function showMyChoice(solution,choice,wrong){
  if(!Number.isInteger(choice)||choice<1||choice>10)return;
  const answer=solution.querySelector('.lesson-content .review-answer>b, .reading-answer .correct-number:last-of-type');
  if(!answer)return;
  const badge=document.createElement('span');
  badge.className='review-pick';
  badge.dataset.result=wrong?'wrong':'flag';
  badge.textContent='내 답 '+choice+'번';
  answer.after(badge);
}
