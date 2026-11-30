// Used for both on-device reading and printed explanations.
export function explanationView(note) {
  const personal = note.personalExplanation === true;
  const label = note.origin || '사용자';
  const credit = personal
    ? [label, note.verified && '사용자 검토 완료'].filter(Boolean).join(' · ')
    : label + ' · ' + (note.verified ? '검토 완료' : '검토 전');
  const dates = [
    note.asOf && note.asOf + ' 기준',
    personal && note.checkedAt && '자료 확인 ' + note.checkedAt,
  ].filter(Boolean);
  const law = note.law ? [
    '출제 당시 · ' + (note.law.atExam || '미확인'),
    (note.asOf ? note.asOf + ' 기준' : '비교 기준') + ' · ' + (note.law.current || '미확인'),
    !personal && [note.law.status, note.law.checkedAt].filter(Boolean).join(' · '),
  ].filter(Boolean) : [];
  return {personal, credit, dates, law, title: note.title || '핵심 해설', body: note.body,
    options: note.options || [], sources: note.sources || [], takeaway: note.takeaway || ''};
}

export function explanationLines(note, question, {includeStem = false, grade = ''} = {}) {
  const v = explanationView(note);
  const official = question?.answer;
  const lines = [
    includeStem && question?.parts?.[1],
    official ? [note.answerComparison && official === note.answer ? '출제 당시 정답 · 원본 대조' : question.status || '출제 당시 정답', official].join(' · ')
      : note.answer && (v.personal ? '제작 시 대조한 출제 당시 정답 · ' : '해설에 적힌 정답 · ') + note.answer,
    grade, v.credit, v.body,
  ].filter(Boolean);
  for (const o of v.options) {
    const choice = question?.parts?.[o.number + 2];
    lines.push([o.number + '번 선지', o.ox, choice].filter(Boolean).join(' · '), o.reason);
  }
  lines.push(...v.law);
  if (v.takeaway) lines.push('학습 정리 · ' + v.takeaway);
  if (v.dates.length || v.sources.length) lines.push('근거와 검토 정보', ...v.dates, ...v.sources);
  return lines;
}
