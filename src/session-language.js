// Coarse, local cues for sampling. Never use an answer, solution, secondary
// theme or a word from a multiple-choice option as evidence of a question type.
export function languageType(row){
  const parts=row.detail?.parts;
  const body=(parts?parts.slice(0,3).join('\n'):String(row.text||'').split(/[①②③④⑤]/u)[0]).normalize('NFKC');
  const stem=(parts?.[1]||body.slice(0,240)).replace(/\s+/gu,'').toLowerCase();
  if(row.subject==='영어'){
    if(/(?:e-?mail|전자\s*우편|이메일|편지|공고문|안내문|공지문|홍보물|광고문|신청서|업무\s*메모|보도\s*자료|웹\s*페이지)|\b(?:dear\s+[a-z]|from\s*:\s*\S+@|subject\s*:|notice\b|memorandum\b|application form\b|job posting\b)/iu.test(body))return '실용문';
    if(/대화|응답|대답|conversation|dialogue/u.test(stem)||/\b[Aa]\s*:\s*.+\b[Bb]\s*:/su.test(body))return '대화';
    if(/어법|문법|어휘|단어|뜻이|의미가가장|문맥상.*쓰임|유의어|grammatical|closestinmeaning/u.test(stem))return '어휘·어법';
    if(/삽입|글의순서|이어질순서|들어갈위치|들어가기에|무관한문장|글의흐름|bestorder/u.test(stem))return '구성·흐름';
    if(/빈칸|추론|추리|함축|의미하는|inferred|intheblank/u.test(stem))return '추론·빈칸';
    if(/제목|목적|요지|주제|내용|일치|mainidea|besttitle/u.test(stem))return '내용 이해';
  }
  if(row.subject==='국어'){
    if(/반박|반론|논증|비판|논거|강화|약화|오류를지적|평가한/u.test(stem))return '비판·논증';
    if(/추론|추리|빈칸|전제|결론|조건에따라|반드시참|참일때|논리|알수있는|알수없는/u.test(stem))return '추론·논리';
    if(/다듬|고쳐|수정|표현|개요|맞춤법|띄어쓰기|공공언어|공문서|어법|문법|어휘|바꾸어|작성/u.test(stem))return '표현·작문';
    if(/배열|순서|이어질|문장의위치|들어갈위치|삽입|문단|글의흐름/u.test(stem))return '구성·흐름';
    if(/내용|일치|이해|요지|제목|주제|중심생각|설명으로|윗글|읽은|서술방식/u.test(stem))return '내용 이해';
  }
  return '유형 미확인';
}

// Balance against the observed pool, not a presumed 2027 category quota.
// An unidentified prompt remains eligible and is counted explicitly.
export function typeBalance(pool){
  const total=new Map(),used=new Map();
  for(const {kind} of pool)total.set(kind,(total.get(kind)||0)+1);
  return {
    priority(kind,drawn){
      if(!kind||total.size===1)return 0;
      const expected=(drawn+1)*total.get(kind)/pool.length;
      return Math.max(-12,Math.min(12,6*(expected-(used.get(kind)||0))));
    },
    record(kind){if(kind)used.set(kind,(used.get(kind)||0)+1)},
    counts:used
  };
}
