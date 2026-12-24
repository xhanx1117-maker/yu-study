// Display data only. A schedule belongs to the statement for its entire
// lifetime. Its annotations belong to one specific reading of that statement.
const hex=n=>(n>>>0).toString(16).padStart(8,'0');
export function checksum(text){
  let h=2166136261;
  for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);
  return hex(h);
}
export function cueKey({heading='',id}){
  return id.slice(3,19)+checksum(heading.normalize('NFC').replace(/\s+/gu,''));
}

// The statement id ignores whitespace. Offsets cannot. Verify the raw text,
// dependencies and the actual string to be displayed, including whitespace.
export function reviewKey(item,text){
  const {id,subject,heading,context='',statement,verdict,reason}=item;
  return cueKey(item)+checksum(JSON.stringify([id,subject,heading,context,statement,verdict,reason,text]));
}
