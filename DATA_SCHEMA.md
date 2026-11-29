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
## 보관 문제지와 분석 결과

`worksheets[].refs`는 실제 조판·정렬을 마친 순서의 `{doc,number}` 배열이다. `hash`는 보관한 PDF의 SHA-256이다. 문제집 회차의 오답은 1부터 시작하는 출력 순번이며 원본별 별도 세션의 오답 이력으로 연결된다. `confirmed`가 참일 때만 점수 분모를 사용할 수 있다. 회차 수정에는 revision 및 부모 이력을 남긴다. `studyNotes`는 문항 ID, 자료 종류, 선지 판단, 출처와 기준일, 생성 주체와 사용자 검토 여부를 보관한다. `yu-study-request` 및 `yu-study-response`는 버전 1을 사용한다.

## 기기 교환 형식

전체 백업은 기존 `yu-study` 버전 1이다. `yu-study-inventory`의 `hashes`는 수신 기기의 원본 목록이다. `yu-study-delta` 버전 1에서 `files`는 상태에 필요한 전체 해시, `included`는 ZIP 안에 실제로 동봉한 해시다. `metadataHash`는 archive.json의 SHA-256이다. 사용자 지정 프로젝트는 `project`로 격리하며 이 필드가 없는 예전 버전은 기본 프로필로 복원한다.

`editVersions`는 수정한 필드의 버전과 선행 버전을 기록한다. `mistakeChanges`는 오답 발생 건별 휴지통 이동·복구·영구 삭제 이력이다. `bankTags`는 책형·문항 번호별 사용자 테마, 개념, 난이도 및 수정 이력을 기록한다. 정답률은 전체 채점을 확인한 회차로 계산하며, 부분 기록은 별도 근거로 표시한다.

신규·변형 문항은 검토한 노트의 ID·버전, 유형, 정답, 선지별 근거, 출처·기준일을 generatedItem으로 보관한다. 원본 시험지와 구별되는 모의고사 자료이며, 노트를 수정해도 이미 인쇄한 회차의 정답표가 달라지지 않는다.
