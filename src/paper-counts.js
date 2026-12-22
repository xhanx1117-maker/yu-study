// Numbering checked against the printed originals, including image-only PDFs.
// Same SHA-256 prefix convention as pdf-guide-pins. Titles and grades are not
// evidence: a 7급 booklet can have either 20 or 25 questions.
const printedTotals=new Map([
  ['22f2bdc74190e60b44a62f82ce2551d4',25],
  ['ef9a4d7bf26155ed541fcd26e32a4e76',25],
  ['fd29ef702d34d0e58768aaef769a1908',40],
  ['d35e4d1b5ceac2a7fe771dfe03980a27',25],
  ['f6b7ba70fcc385ad974739ee6bcb2351',25],
  ['7cf841d00f120109f5a65c3c01f4e64e',25],
  ['a8f7c5601ec85fd6f932f16a97315bb9',25],
  ['b4b1744f18ef1bf86517691b064d35e8',40],
  ['9543e1760360f0bb05aa5cd65fb42ffe',25],
  ['9b1f8d881b927d7dda9665060f4be8d0',25],
  ['d32d2c80a586977ac46779a2a047d8e8',25],
  ['bd9dcdca89e71b6cb59281cb489e9fed',25],
  ['07b8240596e3d8dc40c1f2f0e98bc2b4',25],
  ['356eac441e91ebe8b6e2b5e87461d10c',25],
  ['fac63d989e10cfce340feb0ea52636d6',25],
  ['1657a34b8b3f80c8fecb1ca047e77f97',25],
  ['30a1bfc5e70a92c3fa138c48844b17f9',25],
  ['2146434ecfa8e0b75658675212c3f55a',25],
  ['78c5c522023eefb8279165f7fb69fa18',25],
  ['4a2c65980a745f950326b41ccdc26c54',25],
  ['f575df84cf3515dd7b24d24943aa760c',25],
  ['552630656f986c5cdfb34506c8ea9e8d',25],
  ['6afe156390faed60285190342c001b50',25],
  ['33757866d001d84ac99d628de2d1adc4',25],
  ['713bb70b48c5f54ba69fed2827d4a1da',25],
  ['d5f2c075945137bda0d8da678c1218f8',40],
  ['6007a5cc8e0ef419da92710cd43ef475',25],
  // Re-importing the original without its saved metadata. These PDFs include
  // scans, trailing blank pages and extra circled numbers in the question text.
  ['d236eb94535135ca14dccec899af2acd',25],
  ['17cfadf2320d743d043ea600d4367f29',25],
  ['b351bf9e413ce718b1d1af5f76aaa872',25],
  ['9a043a14a0c5ab790b6f18a8dce2a17f',25],
  ['1dbf8677d785568c420fb60c5c501890',25],
  ['416c8eb7bc5d3e41186dd7f67bbc296a',25],
  ['058b7b6e212b90812bb54d46d73969f8',25],
  ['88678dca961c19690015ce2b42249e7c',25],
  ['93443f2e0b51f750e3085fcdbb25c151',25],
  ['08ce26f4a1d0831fce82f461ad6aee77',40],
  ['3069767a7950708f024d34c8f5a53740',25],
  ['b8aeb09dfcbc4ac3c5c161f227c23637',25],
  ['d7e98a54213390b8bf429d599c0eb7c3',25],
  ['451bd786a0e6644616014892e3bdf915',25],
  ['03ef17e76c35304319b2547031a30422',25],
  ['bd6f685683b70114ceb0bc0685fde45d',25],
  ['1f0378af85509cd681f99a3cce5e8fb4',25],
  ['4c162df5bbbfd1cd3c47bbca29433ea0',25],
  ['5b0c5b6dfec1c38085886518165c0be6',25],
  ['94ac8e9b0a9884a4fb2d9952142bf6e7',25],
  ['cbe1079170e8f90eb33d54802830840d',25],
]);

function eligible(d){
  return d.count===20&&!d.countKnown&&!d.countLocked&&!d.deleted&&!d.combined&&
    !d.generatedItem&&!d.practicePaper&&!d.bankOnly&&
    ['기출문제지','기출문제','시험지','문제지'].includes(d.type)&&/^[a-f0-9]{64}$/.test(d.hash);
}

// Read the original links, not notesFor(): notesFor already filters out
// numbers above the stored count. Require one uninterrupted set for this PDF.
export function reconcilePaperCounts(s){
  const pending=new Map();
  for(const d of s.documents)if(eligible(d))pending.set(d.id,{d,totals:new Set(),numbers:new Set(),last:0});
  if(!pending.size)return 0;
  const byHash=new Map();
  for(const p of s.officialPapers||[])if(p.pdfHash){
    if(!byHash.has(p.pdfHash))byHash.set(p.pdfHash,[]);
    byHash.get(p.pdfHash).push(p);
  }
  for(const {d,totals} of pending.values()){
    const printed=printedTotals.get(d.hash.slice(0,32));
    if(printed)totals.add(printed);
    const matching=(byHash.get(d.hash)||[]).filter(p=>p.subject===d.subject&&(!d.officialPaperId||p.id===d.officialPaperId));
    if(d.officialPaperId&&!matching.length){pending.delete(d.id);continue}
    for(const p of matching)totals.add(p.count);
  }
  for(const note of s.studyNotes||[]){
    if(!note.localPaperHash||note.hiddenAt||note.kind!=='explanation')continue;
    for(const key of note.questionIds||[]){
      const match=/^(.+)#([1-9]\d*)$/.exec(key),entry=match&&pending.get(match[1]);
      if(!entry||entry.d.hash!==note.localPaperHash)continue;
      const n=Number(match[2]);
      entry.last=Math.max(entry.last,n);
      if(note.answer&&note.body?.trim())entry.numbers.add(n);
    }
  }
  for(const q of s.questions||[]){
    const entry=pending.get(q.doc);
    if(entry)entry.last=Math.max(entry.last,q.number);
  }
  let updated=0;
  for(const {d,totals,numbers,last} of pending.values()){
    if(!totals.size&&(last===25||last===40)&&numbers.size===last)totals.add(last);
    const [total]=totals;
    if(totals.size!==1||!Number.isInteger(total)||total<=d.count||total>300||last>total)continue;
    // Existing attempts keep their original denominators until explicitly regraded.
    d.count=total;d.countKnown=true;updated++;
  }
  return updated;
}
