import {statementKey} from './ox-model.js';

const encoder=new TextEncoder();
export async function fingerprint(item){
  const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(statementKey(item)));
  return 'ox-'+Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
