import {get,putMeta,hash,digestBytes,transaction} from './db.js';
import {bankQuestions} from './official-bank.js';
import {findAutomaticBooklets,questionEdition} from './automatic-booklets.js';

const memo=new WeakMap();
export async function automaticBooklets(s,{subject='',active=()=>true}={}){
  const papers=(s.officialPapers||[]).filter(p=>!subject||p.subject===subject);
  if(!papers.length||!active())return [];
  if(!memo.has(s))memo.set(s,new Map());
  const cached=memo.get(s);
  if(cached.has(subject))return cached.get(subject);
  const files=new Set(await transaction(['files'],'readonly',({files},read,done)=>read(files.getAllKeys(),done)));
  const checked=new Map();
  const sameFile=key=>{
    if(!checked.has(key))checked.set(key,(async()=>{const blob=await get('files',key);return !!blob&&await hash(blob)===key})());
    return checked.get(key);
  };
  const groups=await findAutomaticBooklets(papers,async p=>{
    const hashes=[p.contentHash,p.pdfHash,p.answerHash];
    if(hashes.some(key=>!files.has(key)))return;
    // Keep only a derived digest of the verified text/answer permutation. No
    // app version changes, PDF replacement or learning ID rewrites.
    const cacheKey='booklet-fingerprint:v1:'+p.id+'|'+hashes.join('|');
    const old=await get('meta',cacheKey);
    if(old&&/^[a-f0-9]{64}$/.test(old))return old;
    if(!(await Promise.all(hashes.map(sameFile))).every(Boolean))return;
    const edition=questionEdition(await bankQuestions(p),p.count);
    if(!edition)return;
    const signature=await digestBytes(new TextEncoder().encode(edition.canonical));
    try{await putMeta(cacheKey,signature)}catch{/* optional derived index */}
    return signature;
  },active);
  if(active())cached.set(subject,groups);
  return groups;
}
