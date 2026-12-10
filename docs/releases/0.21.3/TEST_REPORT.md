# v0.21.3 검증 기록

운영판 v0.21.3 빌드 `5fc697083605621e`, 소스 `c8cc861d30cbd4becc7ebb7f6f92453d7d2396fd`. 단위 검사 197개 통과, 실패 0개. build, companions, performance, deploy 네 작업이 성공했다. 배포 검사에서 Chromium으로 운영 주소를 열어 설정의 v0.21.3, HTTP 200, 오프라인 재실행, PDF 가져오기·채점, ZIP 중복 처리와 A4 미리보기를 확인했다. [GitHub Actions](https://github.com/xhanx1117-maker/yu-study/actions/runs/48540125384)

0.20.3에서 0.21.2로 업데이트한 설치 앱의 Chromium·WebKit 오프라인 재실행에서 기존 파일과 이력 보존을 확인했다. iPad·iPhone 크기 다섯 종에서 블랙 배경, 화면 가장자리의 연도 레일, 터치 영역, 해설 본문 크기를 비교했다. [디자인 및 업데이트 시험](../0.21.2/TEST_REPORT.md)

합성 PDF 두 판본의 순서·문자·이미지 차이와 개인 자료 보호 조건을 확인했다. 실제 사용자의 iOS·iPadOS 설치 결과는 별도의 기기 진단으로 확인한다.
