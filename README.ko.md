# agent-ops-fieldnotes

![MIT](https://img.shields.io/badge/license-MIT-blue) ![Chapters](https://img.shields.io/badge/chapters-23-brightgreen) ![Checks](https://img.shields.io/badge/checks-node%2022%20%7C%2024-informational)

[English](README.md) · [증상 색인](#증상-색인) · [구조](#구조) · [근거 등급](#근거-등급)

워커가 응답을 멈췄을 때 마지막 작업을 다시 실행해도 되는지 어떻게 판단할까?

자체 호스팅 멀티에이전트 AI 시스템에서 겪은 장애를 정리했다. 각 장은 증상을 일으킨 판단을 추적하고 합성 데이터로 그 판단을 시험하는 방법을 제시한다.

에이전트 하네스를 만드는 개발자와 SRE, 플랫폼 엔지니어를 위한 글이다. 전체 23장을 증상별로 찾거나 주제별로 읽을 수 있다.

## 증상 색인

| 증상 | 추정 원인 | 장 |
| --- | --- | --- |
| 재부팅 뒤 작업 결과가 비어 있다 | 반영 직후 응답 유실 | [01](chapters/01-unknown-outcome-after-reboot.md) |
| 사용 중인 탭이 정리 대상에 든다 | 주소만 보고 소유권 추정 | [02](chapters/02-browser-tab-ownership-before-cleanup.md) |
| 같은 발화가 여러 번 저장된다 | 수집기별 식별자 발급 | [03](chapters/03-canonical-event-id-dedupe.md) |
| 빌드 중 상태 조회가 멈춘다 | 실행 부하가 제어 호스트에 집중 | [04](chapters/04-small-arm-vm-control-plane.md) |
| 이전 버전이 뒤늦게 배포된다 | 검사 완료 순서로 배포 | [05](chapters/05-parallel-checks-serialized-deploy.md) |
| 유닛 수정이 반영되지 않는다 | 관리자가 다른 설정을 로드 | [06](chapters/06-systemd-dropins-symlink-cycles.md) |
| 등록한 도구가 보이지 않는다 | 프로필 필터나 순서 변경 | [07](chapters/07-tool-list-first-screen-budget.md) |
| 늦은 승인이 다른 작업에 붙는다 | 대상 또는 만료 조건 누락 | [08](chapters/08-approval-ticket-lifetime.md) |
| 다른 창에 입력된다 | 관찰 뒤 포커스 이동 | [09](chapters/09-observation-to-click-race.md) |
| 교체 중 실행 작업이 사라진다 | 종료 중 신규 접수 | [10](chapters/10-restart-drain-with-live-jobs.md) |
| 추적 기록에 민감한 값이 남는다 | 인자 원문 기록 | [11](chapters/11-logs-as-second-secret-store.md) |
| 이전 작성자가 이관한 데이터를 바꾼다 | 이전 세대 쓰기 허용 | [12](chapters/12-memory-authority-handover.md) |
| 검색 중 비공개 노트가 외부로 나간다 | 저장 시점에만 필터 적용 | [13](chapters/13-memory-search-egress-boundary.md) |
| 검색이 재정렬 응답을 기다린다 | 하위 호출 제한이 전체 예산 초과 | [14](chapters/14-reranker-circuit-breaker.md) |
| 출력을 줄이자 호출이 늘어난다 | 판단에 필요한 정보 손실 | [15](chapters/15-token-diet.md) |
| 저렴한 등급에서 완료 비용이 오른다 | 재시도 비용 누락 | [16](chapters/16-model-tier-routing.md) |
| 에이전트마다 지침이 다르다 | 생성본의 개별 수정 | [17](chapters/17-instruction-drift.md) |
| 워커가 서로를 계속 깨운다 | 전달을 작업 배정으로 해석 | [18](chapters/18-multi-agent-wake-loop.md) |
| 자동 수정이 다음 리뷰를 부른다 | 봇이 자기 이벤트를 수락 | [19](chapters/19-pr-bot-self-reply-loop.md) |
| 취소 뒤 화면이 도착한다 | 늦은 결과의 세대 검사 누락 | [20](chapters/20-remote-job-queue-cancel-expiry.md) |
| 승인된 후보가 재시작 뒤에도 같은 오류를 낸다 | 실패한 버전이 계속 후보로 남음 | [21](chapters/21-approved-candidate-quarantine.md) |
| 재시작 뒤 중지 영수증이 없다 | 같은 세션을 이어갈 근거가 필요함 | [22](chapters/22-bounded-restart-reconciliation.md) |
| 실패율이 갑자기 0으로 내려간다 | 일부 소스의 수집 구간이 비어 있다 | [23](chapters/23-incomplete-observation-windows.md) |

## 구조

```mermaid
flowchart TD
  A["제어 호스트 [Ch. 4, 6, 7, 15, 16, 17]"] --> B["작업과 이벤트 큐 [Ch. 18, 20]"]
  B --> C["실행 워커 [Ch. 10]"]
  C --> D["브라우저와 화면 조작 [Ch. 2, 8, 9]"]
  D --> E["실행 영수증 저널 [Ch. 1]"]
  E --> A
  C --> F["수집기 [Ch. 3, 11]"]
  F --> G["표준 이벤트 [Ch. 3]"]
  G --> H["저장소 [Ch. 12]"]
  H --> I["읽기 경로 [Ch. 13, 14, 21]"]
  I --> A
  J["PR 검토와 배포 [Ch. 5, 19]"] --> A
```

## Part I — 장애 복구

- [01 · 재부팅 뒤 결과를 알 수 없는 작업](chapters/01-unknown-outcome-after-reboot.md) — 재실행 전에 대상에서 변경 내역을 확인한다.
- [02 · 정리 전 브라우저 탭 소유권 확인](chapters/02-browser-tab-ownership-before-cleanup.md) — 유휴 후보 선정과 닫기 권한 검사를 나눈다.
- [03 · 표준 이벤트 ID로 중복 제거](chapters/03-canonical-event-id-dedupe.md) — 저장 성공 뒤에만 읽은 위치를 갱신한다.

## Part II — 제어와 배포

- [04 · 소형 ARM VM을 제어 서버로 쓰기](chapters/04-small-arm-vm-control-plane.md) — 상주 메모리 예산을 잡고 무거운 실행을 워커로 옮긴다.
- [05 · 병렬 검사와 순차 배포](chapters/05-parallel-checks-serialized-deploy.md) — 배포 잠금을 얻은 뒤 대상 커밋을 다시 읽는다.
- [06 · systemd 추가 설정, 심볼릭 링크 순환과 오래된 유닛](chapters/06-systemd-dropins-symlink-cycles.md) — 생성본과 설치본을 실제 로드된 설정과 대조한다.

## Part III — 외부 시스템 조작

- [07 · 도구 목록 첫 화면의 공간 예산](chapters/07-tool-list-first-screen-budget.md) — 노출 목록과 서버 실행 권한을 따로 검사한다.
- [08 · 승인 티켓은 언제까지 유효한가?](chapters/08-approval-ticket-lifetime.md) — 승인을 변경 내용과 시각에 묶는다.
- [09 · 화면 관찰과 클릭 사이의 경쟁 상태](chapters/09-observation-to-click-race.md) — 입력권을 한 작업에 주고 직전에 화면을 다시 본다.
- [10 · 실행 중인 작업을 고려한 재시작 준비](chapters/10-restart-drain-with-live-jobs.md) — 접수를 막고 세션 복구를 확인한다.

## Part IV — 기억과 검색, 로그

- [11 · 로그가 또 하나의 비밀 저장소가 될 때](chapters/11-logs-as-second-secret-store.md) — 기록 전에 필드를 제한하고 민감한 값을 가린다.
- [12 · 메모리 쓰기 권한 이관](chapters/12-memory-authority-handover.md) — 쓰기 권한을 넘길 때 전환 증명을 검사한다.
- [13 · 메모리 검색의 외부 전송 경계](chapters/13-memory-search-egress-boundary.md) — 검색 권한을 확인하고 전송 후보를 가린다.
- [14 · 검색 응답 시한과 재정렬 회로 차단기](chapters/14-reranker-circuit-breaker.md) — 시간이 부족하면 전문 검색 결과를 반환한다.

## Part V — 여러 에이전트와 하나의 시스템

- [15 · 토큰을 줄이자 일이 더 오래 걸린 이유](chapters/15-token-diet.md) — 같은 과제에서 재작업과 최종 품질을 비교한다.
- [16 · 실패 비용을 포함한 모델 등급 선택](chapters/16-model-tier-routing.md) — 성공 기준을 고정하고 상위 등급 호출까지 합산한다.
- [17 · 에이전트별 지침 불일치](chapters/17-instruction-drift.md) — 엔진별 적용본을 다시 만들기 전에 변경을 찾는다.
- [18 · 에이전트가 서로를 계속 깨우는 문제](chapters/18-multi-agent-wake-loop.md) — 재호출 전에 점유 상태와 영수증을 확인한다.
- [19 · PR 봇이 자기 수정에 다시 반응할 때](chapters/19-pr-bot-self-reply-loop.md) — 검토할 커밋을 고정하고 수정 횟수를 제한한다.
- [20 · 원격 작업 큐의 취소와 만료](chapters/20-remote-job-queue-cancel-expiry.md) — 작업 취소와 화면 폐기를 따로 검증한다.
- [21 · 실패한 승인 후보를 다이제스트로 격리](chapters/21-approved-candidate-quarantine.md) — 기준 경로를 유지하고 실패한 버전만 계속 차단한다.
- [22 · 중지 영수증 없이 재시작된 세션의 재개 판정](chapters/22-bounded-restart-reconciliation.md) — 복구 관측, 남은 예산, 재개 시도 기록을 대조한다.
- [23 · 관측 누락이 있으면 실패 0건도 개선 근거가 될 수 없다](chapters/23-incomplete-observation-windows.md) — 수집 공백이 있으면 비교를 보류한다.

## 읽는 법

가장 가까운 증상에서 시작한다. 수정 전에 판별 절차를 따라간다. 마지막 표에서 현장 검증이 필요한 전제를 확인한다.

## 근거 등급

| 등급 | 의미 |
| --- | --- |
| Observed | 저자가 운영 중 관찰한 현상. |
| Reference default | 참고 구현의 설정값 또는 상한. |
| Generalized | 각 환경에서 시험할 설계 제안. |
| Not measured | 측정으로 확인하지 못한 결과. |

[근거 표기 규칙](docs/verification-levels.md)

## 적용 순서

1. 결과를 확정할 원본 기록을 찾는다.
2. 폐기 가능한 환경에서 중단 상황을 재현한다.
3. 제안한 판정을 읽기 전용으로 돌려 기존 결과와 대조한다.
4. 복구 절차를 시험하고 중단 조건을 정한 뒤 쓰기를 켠다.

## 관측 구간 비교 데모 실행

일부 구간만 읽어 실패가 0건으로 보이면 `HOLD`가 나온다. 수집을 마친 두 구간에서 각각 2/100과 0/100을 기준 8/100과 비교하면 `LOWER_OBSERVED_RATE`가 나온다.

```bash
npm run demo:observation-windows
```

## 기여

[재개 판정 데모](README.md#run-the-restart-decision-demo)에서 합성 복구 기록으로 재개 시도를 검토할 수 있는 경우와 보류하는 경우를 확인한다.

Node 22 또는 24에서 `npm test`를 실행한다. [기여 안내](CONTRIBUTING.md)와 [제보 안내](SECURITY.md)를 참고한다.

## 라이선스

[MIT](LICENSE)
