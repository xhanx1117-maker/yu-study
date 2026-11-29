# 저장 형식

기존 DB 이름은 `yu-study-archive`이고 버전은 2다. 기존의 `meta`, `files`, `studyLog` 저장소와 문항 키 `자료ID#번호`를 사용한다.

| 항목 | 식별자와 의미 |
| --- | --- |
| 공식 문제은행 ZIP | `catalog.json`의 format은 `yu-study-mpm`, version은 1이다. 각 `assets/<sha256>` 항목은 책형별 JSON 또는 원본 PDF다. |
| 공식 자료 목록 | 선택 항목 `archive.officialPapers[]`에 원 시험 ID·과목행 ID·과목·책형·연도와 세 파일 해시를 보관한다. 원본 또는 최종 정답표가 없으면 해당 해시는 빈 값이다. |
| 문항 | `PRB-…-Q번호`는 개별 책형 안의 원문 번호를 보존한다. 지문·질문·보조지문·최대 다섯 선지와 원본 추출 경로, 정답 출처, 대조 결과 및 경고를 저장한다. PDF 원본이 도표·문자 서식의 기준이다. |
| 기존 문항 연결 | 보관함에서 여는 공식 시험지는 `officialPaperId`를 가질 수 있다. 기존 원본 해시와 판본 정보가 일치하면 원래 로컬 자료 ID를 재사용한다. |
| 채점 | `sessions[].grading`의 total·wrong·details·confirmed·revision·updated로 실제 채점 상태를 기록한다. 구버전 solvedAt만 있는 회차는 점수 미기록이다. |
| 복습 | 기존 `reviews[]`에 실제 재풀이 결과가 있을 때 outcome과 그 시각을 기록한다. 일반 숙지 변경과 구분한다. |
| 전체 백업 | 버전 1 ZIP에 문항 JSON과 원본·정답 PDF의 해시를 추가한다. 새 버전은 종전 백업도 읽는다. 새 문제은행이 있는 백업은 v0.7 이상에서 복원한다. |
