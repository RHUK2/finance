# AGENTS.md

Finance 저장소의 규약·용어·이슈 문서를 찾는 안내다.

## 정본

| 대상                          | 정본                               |
| ----------------------------- | ---------------------------------- |
| 코드 규약·아키텍처            | `docs/conventions.md`              |
| 용어                          | `GLOSSARY.md`                      |
| 모델·구조 판단과 그 근거      | `docs/adr/`                        |
| 원문과 대조한 수치·연도       | `docs/fact-check-log.md`           |
| 명령어                        | `package.json`의 `scripts`         |
| 워크트리 포트                 | `scripts/worktree-ports.mjs`       |
| 워크트리가 공유하는 로컬 파일 | `link-worktree-files.sh`의 `ITEMS` |

커밋 전에 `pnpm inspect`를 돌린다. CI가 없어 이것이 유일한 게이트다.

## Agent skills

| 스킬          | 이 레포의 대응                                      | 정본                           |
| ------------- | --------------------------------------------------- | ------------------------------ |
| Issue tracker | GitHub Issues (`gh` CLI). 작업 산출물은 `.scratch/` | `docs/agents/issue-tracker.md` |
| Triage labels | 기본 다섯 라벨을 그대로 쓴다                        | `docs/agents/triage-labels.md` |
| Domain docs   | 단일 컨텍스트. 루트 `GLOSSARY.md` + `docs/adr/`     | `docs/agents/domain.md`        |

## 문서

아래 작업을 시작하기 전에 [코드 규약과 아키텍처](docs/conventions.md)에서 해당 절을 읽는다.

| 작업                                                     | 읽을 절                                     |
| -------------------------------------------------------- | ------------------------------------------- |
| 개발·검사·빌드 명령을 실행할 때                          | 명령어                                      |
| 워크트리를 만들거나 포트·공유 파일을 바꿀 때             | 워크트리와 로컬 설정                        |
| 환경변수·로컬 캐시·응답 보안 헤더를 바꿀 때              | 환경변수                                    |
| 외부 API·캐시·로더·Route Handler·데이터 훅을 바꿀 때     | 데이터 흐름, 컨벤션                         |
| 비트코인 지표를 계산하거나 모델의 위치를 정할 때         | 비트코인 지표 모델, 설명 페이지의 모델 배치 |
| LTV·DSR·세율 같은 정책 수치를 바꿀 때                    | 규제·법률·세율 수치                         |
| 차트·시세·팔레트를 바꿀 때                               | 차트, 컨벤션                                |
| 사이드바·모바일 내비를 바꾸거나 페이지를 추가할 때       | 레이아웃, 페이지 두 갈래                    |
| 설명형 화면·슬라이더·시뮬레이션 재생을 만들거나 바꿀 때  | 페이지 두 갈래, 시뮬레이션 공용 프리미티브  |
| UI 부품·색·숫자 표기·커밋 형식이나 린트 규약을 확인할 때 | 컨벤션                                      |

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
