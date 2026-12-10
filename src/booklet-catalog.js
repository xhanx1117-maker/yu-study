const shared=['examId','year','subject','subjectCode','exam','sourceExam','subjectName','title','count','available','answerHash'];
const fields=['id','form','pdfHash','contentHash',...shared];
const hashes=['pdfHash','contentHash','answerHash'];
const invalid=()=>Error('책형 대응표의 시험·과목·책형·파일 정보를 확인하세요.');

export function checkBookletPairs(pairs){
  if(!Array.isArray(pairs)||pairs.length>5000)throw invalid();
  const seen=new Set();
  for(const pair of pairs){
    if(!Array.isArray(pair)||pair.length!==2)throw invalid();
    for(const p of pair){
      if(!p||Object.keys(p).length!==fields.length||fields.some(k=>!Object.hasOwn(p,k))||
        fields.some(k=>k!=='count'&&k!=='available'&&(typeof p[k]!=='string'||!p[k].trim()||p[k].length>500))||
        !/^PRB-[0-9A-F]{16}$/.test(p.id)||!/^\d{4}$/.test(p.year)||hashes.some(k=>!/^[a-f0-9]{64}$/.test(p[k]))||
        !Number.isSafeInteger(p.count)||p.count<1||p.count>1000||p.available!==p.count||seen.has(p.id))throw invalid();
      seen.add(p.id);
    }
    const [a,b]=pair;
    if(shared.some(k=>a[k]!==b[k])||['form','contentHash','pdfHash'].some(k=>a[k]===b[k]))throw invalid();
  }
  return pairs;
}

export function readBookletPackage(pkg){
  if(pkg?.format!=='yu-study-verified-booklets'||pkg.version!==1)throw invalid();
  return checkBookletPairs(pkg.pairs);
}

export function matchesBooklet(p,edition){
  return !!p&&fields.every(k=>p[k]===edition[k]);
}

export function mergeBookletPairs(local=[],incoming=[]){
  checkBookletPairs(local);checkBookletPairs(incoming);
  const byId=new Map(local.flatMap(pair=>pair.map(p=>[p.id,pair]))),result=[...local];
  for(const pair of incoming){
    const [a,b]=pair,known=byId.get(a.id)||byId.get(b.id);
    if(known){
      if(!pair.every(e=>known.some(p=>matchesBooklet(p,e))))throw Error('이미 등록된 책형 대응표와 충돌합니다.');
    }else result.push(pair);
  }
  return checkBookletPairs(result);
}

export function matchingBookletPairs(catalog=[],pairs=[]){
  const bank=new Map(catalog.map(p=>[p.id,p]));
  return pairs.filter(pair=>pair.every(edition=>matchesBooklet(bank.get(edition.id),edition)));
}

export async function verifyBookletFiles(catalog,pairs,verify){
  const checked=new Map(),ready=[];
  for(const pair of matchingBookletPairs(catalog,pairs)){
    const keys=new Set(pair.flatMap(p=>hashes.map(k=>p[k])));
    for(const key of keys)if(!checked.has(key))checked.set(key,await verify(key));
    if([...keys].every(k=>checked.get(k)))ready.push(pair);
  }
  return ready;
}
