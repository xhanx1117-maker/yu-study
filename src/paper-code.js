const prefixes=new Map([['국어','KO'],['영어','EN'],['행정법','AL'],['행정학','PA']]);

// A short lookup hint, never a database ID. Reprints use the same ordered
// source references. Always return all matches, including hash collisions.
export function paperCode(refs,subject){
  if(!refs?.length)return '';
  let hash=2166136261;
  for(const {doc,number} of refs){
    const part=doc+'#'+number+'\n';
    for(let i=0;i<part.length;i++)hash=Math.imul(hash^part.charCodeAt(i),16777619);
  }
  return (prefixes.get(subject)||'MX')+'-'+String((hash>>>0)%100000).padStart(5,'0');
}
export function sheetCode(sheet,docs){
  const refs=sheet.refs,first=docs.get(refs[0]?.doc)?.subject;
  return paperCode(refs,refs.every(r=>docs.get(r.doc)?.subject===first)?first:null);
}
export function parsePaperCode(input){
  const match=/^(KO|EN|AL|PA|MX)\s*[-–]?\s*([0-9]{5})$/u.exec(input.trim().toUpperCase());
  return match?match[1]+'-'+match[2]:'';
}
