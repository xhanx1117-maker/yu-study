// These derived PDFs were checked word for word against the complete
// question bank including prompts, underlines and option order. They do
// not replace the original booklet or promote provisional answer keys.
const editions=new Map([
  ['4fa1de9624f9651ccc0636a532690ca4c8f322f2ec1ead469c52e5f04d8f0fa3',['PRB-10DFEF9646060162','행정학','B',20,
    '60677a45a3dacc5c4236014fe5c38a6e8e2311f24761bbcac1e1355bc19660b0','eab866c9995d9059e7e4ed5fca8c6e83e4833fb58c2fafe4b2fd3705b03cdba8']],
  ['556ab912c45920ffdba6e25af182c2a6c84047ded4af6a0229378f1bd5d3aca5',['PRB-14DA8E469B37D54D','행정법','A',25,
    'f2afc142bb3f80c8b4fbd01c48be4eb8d09327fdaee95789dae24a5ad84bddee','']],
  ['52fb641a2e0d7e723cd0c39989c78e0718aac9d307400ddaf2d617fd763acc84',['PRB-3F5A9859E32BE25A','행정학','C',20,
    '9a952f8f0fee90479f8aace75933642a85dcbbe52151ddd5c267d96b0109c4a1','']],
  ['bd1c771d7dfbc4e0eb36942cf1ad81f8a16af90689404bb21358f0d00215e9a7',['PRB-4820174E8A3C849D','행정학','A',20,
    '325a931fa153636b775a4ba671cdad72403b53d28d87d6bf63005d45cce75132','']],
  ['47e65f5b2078455e5c5c0d20218482398432d67ceb0eb9a7ed5b22edce261bc3',['PRB-4D6CDAB7832E2C4E','행정학','C',20,
    '812ef0f83a03d89f215305492128982fd772f25bbe95ea0b4b230e6e96953b2c','']],
  ['44739262eb0da6abb2ef17975f6308e702018e153ad4fa51b2a303a478bc6365',['PRB-4DDAC9873959A0D1','행정학','C',20,
    'c8c78f6c905f61516e0ffbd93ef7f962ded21e619af5713bc10b11f15a601204','3a8d4bdb2783cd4ec52ab0b019465506e163f98f8a901863f17e00a8ccad3a7e']],
  ['e8f8b717b0f4b9a239c8103fdbc1a354b58dc0627d54fd2b631c6b42b6facbf1',['PRB-582B7599F3E6ADEE','행정법','A',20,
    '5bddba90a7da1ad7e6a6d27b3358247b7370c90c33db6994d7114b429c369ccf','']],
  ['c3f878cf4ff16895f14c768099746d2325c9091c257e322810c17430b4b5451a',['PRB-6228258289E0CE5B','행정법','C',25,
    '621b701c1479793bfcbd6169f4c57849af7d4783589b85caeebbfb8a67a2e991','']],
  ['c0f7919998e95f8b045be50cec9182299719836d1ac828088f994488458c1a4f',['PRB-70AEF6670E213C10','행정법','C',20,
    '7f2464de4f98676b58b60ff4d323650549bebc0693b2770af05d36fdcb90de44','']],
  ['4303960b5cf3f273f62e62b175bb23d1387330cd92a0118383d3d7904aa177fc',['PRB-9ED15D3FE1B50F3A','행정법','C',20,
    '21b12640bbcc54124b9964d0143b978011224d689d522190586638f80cb185b2','3a8d4bdb2783cd4ec52ab0b019465506e163f98f8a901863f17e00a8ccad3a7e']],
  ['1bb094577e99d0179b7d86fe9bb1d31fef6abb034e94d0431c1a1da478f7c1c8',['PRB-B7D6EA0948F0BB7F','행정법','B',20,
    '5950fb794d782c520f72063b87ea72dc4c7fb312413950b07e1f955338bf0c7b','eab866c9995d9059e7e4ed5fca8c6e83e4833fb58c2fafe4b2fd3705b03cdba8']],
  ['b97a2d95ae7ac2a4c150a07a63b94759d5dfd03f9e9133a3c3dd20656bce119e',['PRB-BF8CD49F9A19EAA2','행정법','A',25,
    'cda6a9e094be953e2e09a7b844d8effa4a8d2c4d9b55227483c2760c400234c7','']],
  ['b873fef6365d00d67fede03f92f1e33e9eb865f08f425891ed843b4343f992a1',['PRB-CA68481A36764F13','행정법','C',25,
    'fa6d2555e97a2e5b4031c12591a202062c7b9a9b298ceba80eafd35779863f4c','']],
  ['217c1240e52092dd6eaa39b2bc2d31d0d73eb35a9b0ad6b4946b79d1231006c3',['PRB-CDEA0EA7F5F7BA04','행정학','A',20,
    '2c7135ad3b97c4aecbcd6fb888068d172a5c86f799357453ecaafaadb9205995','']],
]);

export function matchesReprint(doc,paper){
  const row=doc&&editions.get(doc.hash);
  if(!row||!paper||paper.pdfHash||doc.bankOnly||doc.deleted||doc.officialPaperId!==paper.id)return false;
  const [id,subject,form,count,content,answers]=row;
  return paper.id===id&&doc.subject===subject&&paper.subject===subject&&doc.form===form&&paper.form===form&&
    doc.year===paper.year&&paper.exam===doc.exam&&doc.count===count&&paper.count===count&&paper.available===count&&
    paper.contentHash===content&&paper.answerHash===answers;
}
