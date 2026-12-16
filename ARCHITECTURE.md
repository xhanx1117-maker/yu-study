# 구성

정적 PWA가 기존 Pages 경로에서 실행된다. IndexedDB 보관함과 파일 저장소를 유지하고 원본 PDF를 기준으로 열람·출력한다. 서비스 워커는 버전별 앱 파일을 캐시한다.

| 구성 | 담당 |
| --- | --- |
| b5-types.js, b5-data.js, b5-recall.js | 국어·영어 88유형과 과목별 쪽수, 확인한 판본별 번호표와 복습 단서. 기존 파일을 다시 서명하거나 내용을 재작성하지 않고 수동 분류를 먼저 적용한다. |
| performance.js, history-loop.js | 확정한 원본 회차와 인쇄 회차의 과목별 시간·성적을 계산한다. 인쇄 회차에서 파생한 세션은 제외하고, 전체 이력에서 처음 본 문항을 식별한 다음 기간 필터를 적용한다. |
| mark-details.js, quick-marks.js, review-plan.js | 채점 상태와 선택 메모를 분리한다. 홈·오답 복습·요약 자료가 같은 재풀이 근거와 일자 규칙을 사용한다. |
| weak-training.js, drill-pack.js, generated-source.js | 이미 푼 문항과 인쇄한 문항, 확인 가능한 공통 지문을 제외한다. 별도 문항 묶음은 로컬 검증 후 선택한 문항만 출력 원본으로 만든다. |
| learning-report.js, final-review.js, final-review-pdf.js | 기록과 현재 오답을 문항·발생 이력별로 대조하고 통계와 복습 목록을 만든다. 줄노트용 PDF는 머리칸과 줄을 다시 그리지 않는다. |
| scripts/build-official-bank.py | 사용자가 내려받은 공식 ZIP의 CSV를 한 줄씩 읽고 SQLite 임시 테이블로 책형별 문항을 조립한다. 원본 폴더의 시험명·과목·책형·파일 역할이 일치하는 PDF만 담는다. |
| official-model.js, official-bank.js | ZIP 구조, 문항 ID, 파일 SHA-256과 CRC를 검증한다. 여섯 책형 단위로 메타데이터와 원본을 함께 등록하며 같은 파일 및 판본은 재사용한다. |
| bank-ui.js | 과목·연도·시험·본문 검색, 문항별 정답 펼침, 원본 PDF, 기존 채점 화면 연결을 담당한다. |
| subject-picker.js, grading-queue.js, review-print.js | 복수 과목 선택, 출력 후 채점 대기, 복습 회차별 PDF 보관과 한 파일로 묶기를 처리한다. |
| practice-import.js, practice-paper.js, practice-print.js | 개인 파일 전체의 문항·정답·공통 지문·PDF를 검사하고 보관한 원본 페이지를 실전지 앞에 조합한다. |
| mock-session.js, session-format.js, session-passages.js | 선택 과목만 조회하고 지문 묶음을 분리하지 않는 문항 수를 계산한다. 새 실전지의 과목과 출력 번호를 결정한다. |
| worksheet-model.js, worksheet-ui.js | 출력한 문항의 원문 참조 순서에 맞춰 채점 번호와 오답 이벤트를 연결한다. |
| sheet-readings.js, reading-navigation.js, mock-reading.js | 미리보기와 채점 화면에서 정답표와 문항 해설을 연다. 화면에는 과목별·회차별 번호를 표시하고 원문과 채점 표시는 출력 순서로 찾는다. |
| grade-drafts.js | 같은 탭의 저장 전 표시 차이만 보관한다. 파일 해시, 회차 또는 저장 버전이 바뀐 표시는 복구하지 않는다. |
| reader-pdf.js | 연결 자료를 이동하는 동안 작업자와 직전 화면을 관리하고 열람 종료 시 해제한다. |
| reader.js, paper-grading.js | 회차별 부분 기록과 전체 채점 확인을 처리한다. 기존 오답 이벤트와 학습 로그가 한 트랜잭션에 기록된다. |
| study-dashboard.js, dashboard-detail.js, daily-select.js, review-plan.js | 한국 날짜 기준 학습량, 복습 대상, 회차별 점수, 근거 문항과 인쇄 진입점을 제공한다. |
| backup.js, material-trash.js | 복원·병합·영구 삭제 시 자료실과 공식 문제은행이 공유하는 파일을 보호한다. |

공식 자료는 개인 기기에 전달하는 별도 ZIP이다. 배포 번들이나 서비스 워커 캐시에 원문을 넣지 않는다.

## 실전지 식별과 저장

새로 구성하는 실전지에만 `worksheets[].numbering`을 기록한다. 행정법은 `admin-law-v1`, 행정학은 `public-admin-v1`, 행정법·행정학은 `admin-pair-v1`, 네 과목은 `four-subject-v1`이다. 추가된 11개 조합은 국어 1, 영어 2, 행정법 4, 행정학 8의 합으로 만든 `subjects-{합}-v1`이다. 과목 순서와 문항 수를 조판 전과 보관 전에 검증한다. 없는 값은 기존 연속 번호를 뜻한다. 제목이나 원본 과목을 수정해도 기존 회차에 새 번호 규칙을 부여하지 않는다.

채점에는 계속 `refs`의 1부터 시작하는 순번을 사용한다. 예를 들어 두 과목 실전에서 행정법 1번은 1, 행정학 1번은 26이다. 각 항목의 원본 문서 ID와 원문 번호로 기록을 남긴다. 동일 ID에 번호 규칙이 다른 경우 병합을 중단한다. 기기의 마지막 구성 선택과 탭에서 복구할 임시 표시는 백업에 포함하지 않는다.

## 파일 전송과 Drive

`transferPackage`는 메타데이터와 학습 로그를 같은 시점에 읽는다. 전체 백업과 변경분 ZIP은 같은 검증·복원 경로를 쓴다. 변경분은 수신 기기의 파일 해시를 대조한 뒤 부족한 원본만 전송한다. 원본 누락이나 동시 수정이 발생하면 불완전한 병합을 적용하지 않는다.

`drive-api`는 Google Identity Services의 토큰 모델과 Drive v3의 appDataFolder를 사용한다. 토큰은 현재 탭 메모리에 보관한다. 5 MiB를 넘는 파일은 서버가 확인한 위치에서 4 MiB씩 전송한다. 장기 오프라인 사용 뒤에는 계정을 다시 연결한다. `drive-sync`는 먼저 다른 기기의 기록을 병합하고 해시별 새 원본을 올린 다음 새 기록 묶음을 게시한다. 동시 전송에서 Drive에 동일한 바이트가 중복될 수 있으나 수신 측에서는 같은 해시를 한 번 반영한다. 과거 메타데이터 묶음을 자동 삭제하지 않는다.

Google 공식 문서: https://developers.google.com/workspace/drive/api/guides/appdata · https://developers.google.com/identity/oauth2/web/guides/use-token-model · https://developers.google.com/workspace/drive/api/guides/manage-uploads
