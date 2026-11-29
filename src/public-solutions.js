import {identity,compact} from './exam-identity.js';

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
