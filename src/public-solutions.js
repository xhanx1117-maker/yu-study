import {identity,compact,conflict} from './exam-identity.js';

// Public 2018 local 7급 A booklet and PMG/이명훈 commentary. All 20 numbered
// stems, four options in order and the commentary's 20 keys match the final key.
const booklet2018='514012e1692487f26f1e1d49ba556a25579b0f814954c23ef48669fbeaff5ccc';
export const commentary2018='af116e9288feee202f01a131eb6bb1471844966a0b8f6fb1cc1dae7097708cb9';
export function checkedBookletCommentary(p,a,d,b){
  if(p.hash!==booklet2018||d.hash!==commentary2018||d.fileMissing||d.autoLink===false||
     p.count!==20||a.year!=='2018'||a.subject!=='행정학'||a.exam!=='지방직'||a.grade!=='7급'||
     a.forms.length!==1||a.forms[0]!=='A'||a.date&&a.date!=='2018-10-13'||
     b.year!=='2018'||b.subject!=='행정학'||b.exam!=='지방직'||b.grade!=='7급'||
     b.forms.some(form=>form!=='A')||b.date&&b.date!=='2018-10-13'||
     (a.schedule&&a.schedule!=='정규')||(b.schedule&&b.schedule!=='정규')||conflict(a,b))return false;
  const evidence=(d.linkEvidence||[]).filter(e=>e.paper===booklet2018&&e.kind==='해설지');
  // Only the earlier, incomplete stem-only audit for this exact pair is superseded.
  // Keep a different manual hold or conflicting manifest decision in effect.
  if(d.manifestHeld&&!evidence.length)return false;
  return evidence.every(e=>!e.blocked&&(e.allow||e.reason==='등록 문제지 지문 20/20개 일치. 시험 단위 해설, 책형·문항번호 연결 검토'));
}

// Public publisher pages are references. They do not count as files saved on this device.
const sources=[
  ['2025','국가직','9급','행정학','김중규 · 카스파','https://www.kaspa.co.kr/gnu/bbs/board.php?bo_table=library&wr_id=443'],
  ['2025','지방직','9급','행정학','김중규 · 카스파','https://kaspa.co.kr/m/board.php?action=noticeview&bbs=library&no=446'],
  ['2025','국가직','7급','행정학','김중규 · 카스파','https://www.kaspa.co.kr/gnu/bbs/board.php?bo_table=library&wr_id=450'],
  ['2025','지방직','7급','행정학','김중규 · 카스파','https://www.kaspa.co.kr/gnu/bbs/board.php?bo_table=notice&wr_id=2553'],
  ['2026','국가직','9급','행정법','고시위키 · 가책형 해설','https://gosiwiki.com/exams/2026-9급-행정법총론/'],
  ['2026','지방직','9급','행정법','고시위키 · D책형 해설','https://gosiwiki.com/exams/2026-지방직9급-행정법총론/'],
  ['2025','국가직','9급','행정법','유휘운 · 넥스트공무원 해설강의','https://www.megagong.net/cast/cast_view.asp?idx=2531'],
  ['2025','군무원','7급','행정학','김중규 · 카스파','https://www.kaspa.co.kr/gnu/bbs/board.php?bo_table=library&wr_id=448'],
  ['2025','군무원','9급','행정학','김중규 · 카스파','https://www.kaspa.co.kr/m/board.php?action=noticeview&bbs=library&no=447'],
  ['2025','소방간부','','행정학','김중규 · 카스파','https://kaspa.co.kr/m/board.php?action=noticeview&bbs=library&no=441'],
  ['2025','지방직','9급','행정법','기출콕','https://gichulkok.com/jibang-9geup-haengjeongbeop/2025'],
  ['2024','국가직','9급','행정학','이형재 · 공기출','https://0gichul.com/files/attach/binaries/110186703/624/928/121/7350f4336c18ee6e4be32610fb117701_240325124903.pdf']
];
export function publicSolution(d){
  const i=identity(d);if(i.schedule&&i.schedule!=='정규')return;
  const name=compact(i.exam),grade=i.grade||compact(d.title).match(/[1-9]급/)?.[0];
  return sources.find(([y,e,g,s])=>i.year===y&&name===e&&(!g||grade===g)&&i.subject===s);
}
