// Estimates describe observable work in the question, never a population
// pass rate. Ignore answer choices and keep the reason inspectable.
export function structuralChallenge(subject,stem,passage=''){
  if(!stem)return '';
  const prompt=String(stem).replace(/\s+/g,''),text=(passage+' '+stem).replace(/\s+/g,'');
  const claims=new Set(text.match(/[ㄱㄴㄷㄹㅁㅂ](?=[.．)])/gu)||[]);
  if(claims.size>=3&&/모두고|모두찾|것만|몇개|옳은것의개수|바르게연결|순서대로/.test(prompt))
    return '진술 '+claims.size+'개의 참거짓과 조합 판단';
  if(/사례|사안|상황/.test(prompt)&&new Set(text.match(/[甲乙丙丁]/gu)||[]).size>=2&&text.length>=70)
    return '여러 당사자가 등장하는 사례 적용';
  if(/국어|영어/.test(subject)){
    if(text.length>=100&&/삽입|문장이들어갈|글의순서|이어질순서|이어질글|배열한/.test(prompt))
      return '문맥을 추적해 문장 배치 판단';
    if(text.length>=130&&/추론|추리|반박|논증|강화|약화|빈칸에들어갈|inferredfrom/i.test(prompt))
      return '지문의 근거를 연결하는 추론';
  }
  if(/행정학|행정법/.test(subject)){
    if(/옳게짝|바르게연결|각각.*(연결|선택)|차이를.*(설명|비교)/.test(prompt)&&
      /[㉠㉡㉢]|\([가나AB]\)|\(가\).*\(나\)|이론.*이론|사례.*사례/.test(text))
      return '여러 조건을 개념과 짝짓기';
    if(/계산|산출|순현재가치|비용편익비|재정자립도/.test(prompt)&&(text.match(/\d+(?:[,.]\d+)*[%원억만년]/gu)||[]).length>=3)
      return '주어진 수치를 구분해 계산';
  }
  return '';
}

export function challengeSignal(row,link,number){
  const label=link?.label||row.tagConcept||'';
  if(row.difficulty){
    if(row.difficulty!=='고난도')return null;
    return {number,label,kind:'평가 기록',tier:3,reason:'기록한 문항별 고난도 평가'};
  }
  if(row.challenge)return {number,label,kind:'구조 추정',tier:2,reason:row.challenge};
  // Never treat a broad text hit or incidental secondary theme as a personal challenge.
  if(link&&['주 테마','세부 개념'].includes(link.kind)&&link.pending>0){
    return {number,label,kind:'개인 도전',tier:1,reason:link.repeated?'반복해서 틀린 주제':'재확인할 오답 '+link.pending+'문항과 같은 주제'};
  }
  return null;
}

// Histogram intersection of the candidate and recent papers for the next
// target. Exclude the candidate's own sitting and use one form per sitting.
export function themeSimilarity(papers,rowsFor,identify,years,goalFor){
  const history=new Map(),cache=new Map();
  function profile(d){
    if(cache.has(d.id))return cache.get(d.id);
    const map=new Map(),rows=rowsFor(d);
    let count=0;
    for(let n=1;n<=d.count;n++){
      const id=rows.get(n)?.theme;
      if(!id)continue;
      map.set(id,(map.get(id)||0)+1);count++;
    }
    const p=count>=5&&count>=d.count*.7?{map,count}:null;
    cache.set(d.id,p);return p;
  }
  for(const d of papers){
    if(!years.has(d.id)||d.deleted||d.libraryHidden)continue;
    const goal=goalFor(d);if(!goal)continue;
    const p=profile(d);if(!p)continue;
    const id=identify(d),old=history.get(id);
    if(!old||old.count<p.count)history.set(id,{...p,id,year:years.get(d.id),goal});
  }
  const catalog=[...history.values()].sort((a,b)=>b.year-a.year||a.id.localeCompare(b.id));
  return d=>{
    if(catalog.length<2)return null;
    const id=identify(d),p=profile(d);
    if(!p)return null;
    const others=catalog.filter(h=>h.id!==id);
    const goals=new Map(others.map(r=>[r.goal.name,r.goal]));
    for(const goal of [...goals.values()].sort((a,b)=>a.rank-b.rank)){
      const ref=others.filter(r=>r.goal.name===goal.name).slice(0,3);
      if(ref.length<2)continue;
      let share=0;
      for(const [theme,n] of p.map){
        const fraction=ref.reduce((sum,r)=>sum+(r.map.get(theme)||0)/r.count,0)/ref.length;
        share+=Math.min(n/p.count,fraction);
      }
      return {name:goal.name,percent:Math.round(share*100),years:ref.map(r=>r.year),tagged:p.count};
    }
    return null;
  };
}
