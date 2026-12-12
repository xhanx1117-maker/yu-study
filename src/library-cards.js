// A catalogue entry can be used without creating a PDF document or a study session.
// Keep its library state separate from immutable question data.
const flags=['favorite','libraryHidden','deleted','excluded'];
export function checkLibraryCards(cards){
  const seen=new Set();
  if(!Array.isArray(cards))throw Error('자료실 표시 설정 오류');
  for(const card of cards){
    if(!card||typeof card.id!=='string'||!card.id||seen.has(card.id)||card.deleted&&card.excluded||
      Object.keys(card).some(k=>k!=='id'&&(!flags.includes(k)||typeof card[k]!=='boolean')))throw Error('자료실 시험지 설정 오류');
    seen.add(card.id);
  }
}
export function cardMap(s){return new Map((s.libraryCards||[]).map(c=>[c.id,c]))}
export function updateCards(s,docs,field,value){
  if(!['favorite','libraryHidden','deleted'].includes(field))throw Error('자료실 동작 오류');
  const local=new Map(s.documents.map(d=>[d.id,d])),bank=new Map((s.officialPapers||[]).map(p=>[p.id,p]));
  const cards=cardMap(s),claimed=new Set(s.documents.map(d=>d.officialPaperId));
  const edits=[];
  for(const snapshot of docs){
    const {id,bankOnly}=snapshot;
    const source=bankOnly?bank.get(id):local.get(id);
    const item=bankOnly?cards.get(id)||{id}:source;
    if(!source||item.excluded||!!item.deleted!==!!snapshot.deleted||source.exam!==snapshot.exam||source.title!==snapshot.title||
      (bankOnly?claimed.has(id)||local.has(id)||source.contentHash!==snapshot.contentHash||source.pdfHash!==snapshot.pdfHash:
        source.hash!==snapshot.hash||source.officialPaperId!==snapshot.officialPaperId))
      throw Error('시험지 정보가 바뀌었습니다. 자료실을 다시 열어 확인하세요.');
    edits.push(item);
    if(bankOnly)cards.set(id,item);
  }
  for(const item of edits)item[field]=value;
  if(cards.size)s.libraryCards=[...cards.values()];
}

export function excludeCards(s,paperIds){
  const cards=cardMap(s);
  for(const id of paperIds)cards.set(id,{id,excluded:true});
  if(cards.size)s.libraryCards=[...cards.values()];
}
