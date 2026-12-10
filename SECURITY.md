# 보안 정책

보안 문제는 공개 Issues에 올리지 말고, GitHub의 비공개 취약점 신고로 알려 주세요. 저장소의 **Security** 탭에서 **Report a vulnerability**를 누르면 됩니다. 신고 내용은 저장소 관리자에게만 보입니다.

신고에는 다음을 적어 주세요.

- 문제가 있는 곳(파일, API 경로, 화면)과 영향
- 재현 방법과 사용한 버전(커밋)
- 알고 있다면 고치는 방법

다음은 의도한 동작이라 취약점으로 보지 않습니다. 운영할 때의 주의 사항은 [README.md](README.md#보안)의 "보안" 절과 [INSTALL.md](INSTALL.md#10-보안) 10절에 있습니다.

- 화면, API, MCP에 인증 기능이 없는 것
- 올린 이미지와 결과 파일을 삭제되기 전까지(기본 1시간) 주소를 아는 사람이면 누구나 받을 수 있는 것

## English

Please do not report security problems in public issues. Use GitHub's private vulnerability reporting
instead: open the **Security** tab of this repository and choose **Report a vulnerability**. Include
where the problem is, how to reproduce it and the commit you used. The lack of authentication and the
one-hour public file links are intended behaviour; see "Security" in [README.en.md](README.en.md#security).
