import {readingPosition} from './session-format.js';

export function siblingQuestion(row,items,serial){
  const {doc,number}=row;
  const q=doc.practicePaper?.questions[number-1],stem=doc.practiceLessons?.cards[number-1]?.stem;
  // A booklet can reuse a short instruction above several unrelated items.
  const shared=q?.passage&&!(stem?stem.at===0:/^[^\n]{1,100}것은\?$/u.test(q.passage))&&q.passage;
  return shared&&items.find(r=>r.serial!==serial&&r.ref.doc===doc.id&&
    doc.practicePaper.questions[r.ref.number-1]?.passage===shared);
}

// The printed serial indexes grades, while the source number indexes notes.
// A filtered position is neither one. Never use it to look up an answer.
export function reviewItems(sheet,marks,rows){
  return marks.map(mark=>{
    const {serial}=mark,slot=readingPosition(sheet,serial);
    const subject=slot.subject||rows.get(serial)?.doc.subject||'';
    return {serial,subject,ref:sheet.refs[serial-1],number:slot.number,
      label:mark.heading||slot.label,mark:mark.mark==='wrong'?'오답':'△'};
  });
}
