# 구성

정적 PWA가 기존 Pages 경로에서 실행된다. IndexedDB 보관함과 파일 저장소를 유지하고 원본 PDF를 기준으로 열람·출력한다. 서비스 워커는 버전별 앱 파일을 캐시한다.

| 구성 | 담당 |
| --- | --- |
| scripts/build-official-bank.py | 사용자가 내려받은 공식 ZIP의 CSV를 한 줄씩 읽고 SQLite 임시 테이블로 책형별 문항을 조립한다. 원본 폴더의 시험명·과목·책형·파일 역할이 일치하는 PDF만 담는다. |
| official-model.js, official-bank.js | ZIP 구조, 문항 ID, 파일 SHA-256과 CRC를 검증한다. 여섯 책형 단위로 메타데이터와 원본을 함께 등록하며 같은 파일 및 판본은 재사용한다. |
| bank-ui.js | 과목·연도·시험·본문 검색, 문항별 정답 펼침, 원본 PDF, 기존 채점 화면 연결을 담당한다. |
| reader.js, paper-grading.js | 회차별 부분 기록과 전체 채점 확인을 처리한다. 기존 오답 이벤트와 학습 로그가 한 트랜잭션에 기록된다. |
| study-dashboard.js, review-plan.js | 한국 날짜 기준 학습량, 복습 대상, 회차별 점수, 근거 문항과 인쇄 진입점을 제공한다. |
| backup.js, material-trash.js | 복원·병합·영구 삭제 시 자료실과 공식 문제은행이 공유하는 파일을 보호한다. |

공식 자료는 개인 기기에 전달하는 별도 ZIP이다. 배포 번들이나 서비스 워커 캐시에 원문을 넣지 않는다.

## 파일 전송과 Drive

`transferPackage`는 메타데이터와 학습 로그를 같은 시점에 읽는다. 전체 백업과 변경분 ZIP은 같은 검증·복원 경로를 쓴다. 변경분은 수신 기기의 파일 해시를 대조한 뒤 부족한 원본만 전송한다. 원본 누락이나 동시 수정이 발생하면 불완전한 병합을 적용하지 않는다.

`drive-api`는 Google Identity Services의 토큰 모델과 Drive v3의 appDataFolder를 사용한다. 토큰은 현재 탭 메모리에 보관한다. 5 MiB를 넘는 파일은 서버가 확인한 위치에서 4 MiB씩 전송한다. 장기 오프라인 사용 뒤에는 계정을 다시 연결한다. `drive-sync`는 먼저 다른 기기의 기록을 병합하고 해시별 새 원본을 올린 다음 새 기록 묶음을 게시한다. 동시 전송에서 Drive에 동일한 바이트가 중복될 수 있으나 수신 측에서는 같은 해시를 한 번 반영한다. 과거 메타데이터 묶음을 자동 삭제하지 않는다.

Google 공식 문서: https://developers.google.com/workspace/drive/api/guides/appdata · https://developers.google.com/identity/oauth2/web/guides/use-token-model · https://developers.google.com/workspace/drive/api/guides/manage-uploads
