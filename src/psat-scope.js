export function isPsatVerbal(paper){
  return paper?.track==='psat-verbal'||paper?.exam==='7급 PSAT'||paper?.exam==='민경채 PSAT';
}

export function inPracticeScope(paper,chosenExam){
  return !isPsatVerbal(paper)||paper.exam===chosenExam;
}
