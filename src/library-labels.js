const titleFieldsConflict=/^(?:과목|시험|급수|연도|시행연도|시행일|자료 유형) 불일치$|^문제지·정답지 불일치$/u;
export function paperDisplayTitle(d){
  const original=String(d.title||d.filename||'');
  const year=String(d.year||'');
  const stem=d.filename?.replace(/\.pdf$/iu,'');
  // A view-only label: never rename stored files, override manual titles, or disguise a conflict.
  if(!d.filename||!stem||!original||original.normalize('NFC')!==stem.normalize('NFC')||
    d.bankOnly||d.resourceOwner||!['기출문제지','문제지'].includes(d.type||'기출문제지')||
    !/^(?:19|20)\d{2}$/u.test(year)||!d.exam||!d.subject||['미분류','통합'].includes(d.subject)||
    d.reviewReasons?.some(value=>titleFieldsConflict.test(value)))return original;
  const exam=d.exam.trim(),grade=d.grade?.trim()||'';
  if(!exam)return original;
  const ranked=grade&&!/[1-9]급/u.test(exam)?exam+' '+grade:exam;
  return [year,ranked,d.subject].join(' ');
}
