# Coderland Exam

코더랜드 수업용 Python·C++ 문제 풀이와 브라우저 자동 채점 사이트입니다. 언어마다 초급·중급·고급 20문제씩, 총 120문제입니다. 학생용 설명은 [사용 안내](docs/프로그래밍_실력테스트_사용안내.md)를 확인하세요.

## 파일 구성

```text
problems/        문제 원본 (beginner/intermediate/advanced.mjs, 입력 형식 도구 lib.mjs)
public/          배포되는 사이트
  index.html, app.js, app.css       화면과 동작
  editor.js, editor-tools.js        코드 편집기 (줄 번호, 구문 색상, 자동완성)
  engine.js, feedback.js            실행 엔진 관리, 출력 비교와 오류 안내
  problems.js, judge-cases.js       생성된 문제·테스트 데이터 (직접 수정하지 않음)
  engine/                           압축한 Python(Pyodide)·C++(Clang) 엔진, engine-manifest.js
  python-runtime.js, cpp-runtime*.js  index.html을 파일로 직접 열 때 쓰는 예전 엔진 번들
scripts/         로컬 서버, 문제·엔진 빌드, 검증, 배포 ZIP 생성
docs/            사용 안내, Cloudflare 자동 배포
```

## 개발

Node.js 22.12 이상이 필요합니다.

```sh
npm ci
npm run dev          # http://127.0.0.1:4173
npm run check        # 파일·문법·문제 데이터 정적 검사 (배포 빌드에서도 실행)
```

## 문제 수정 절차

문제는 `problems/*.mjs`에서만 수정합니다. 한 문제는 설명, **입력 형식(`spec`)**, 테스트 생성기, 기준 답(`solve`), 힌트, Python·C++ 참고 코드로 구성됩니다.

- `spec`(예: `int('N', 1, 100)`, `ints('a', 'N', 0, 100, '점수는')`)이 테스트 입력의 모양을 만들고, 화면의 **제한** 문구를 자동으로 만듭니다. 또한 모든 테스트가 제한을 지키는지 검사합니다. 문구로만 적을 조건은 `extra`와 `check`에 함께 적습니다.
- 테스트 생성기는 문제별 고정 시드를 사용하므로 빌드할 때마다 같은 테스트가 나옵니다.

```sh
npm run build:problems   # problems/*.mjs → public/problems.js, public/judge-cases.js
npm run verify           # Python(python3)·C++(clang++/g++) 참고 코드를 모든 테스트로 실행
npm run dev              # 다른 터미널에서 실행한 상태로
npm run e2e              # 실제 브라우저 엔진으로 모든 참고 코드와 학생식 오답·정답 변형을 채점 (Chrome 필요)
```

PR을 올리거나 `main`에 push하면 GitHub Actions(`.github/workflows/checks.yml`)가 `check`, `verify`, `e2e`를 자동으로 실행하고, `problems/`를 고친 뒤 `build:problems`를 빠뜨리지 않았는지도 확인합니다.

정답의 기준 세 가지(`solve`, Python 참고 코드, C++ 참고 코드)가 모든 테스트에서 일치해야 `verify`가 통과합니다. 문제 내용이나 테스트가 바뀌면 그 문제의 `caseVersion`이 자동으로 바뀌어, 학생의 이전 "해결" 기록이 새 기준으로 다시 채점됩니다.

## 채점 엔진

- 페이지를 열면 현재 언어의 엔진을 워커 하나에서 백그라운드로 준비하고, 이후 실행에서 계속 재사용합니다. 시간 초과·중단·엔진 오류가 나면 워커를 새로 만들어 자동으로 다시 준비합니다.
- 엔진 파일은 `public/engine/<버전>/`에 gzip으로 저장되어 있습니다. 브라우저가 `DecompressionStream`으로 풉니다. `public/_headers`가 이 폴더를 1년간 캐시하도록 설정합니다(버전 폴더라 안전함).
- 엔진을 바꾸려면 `python-runtime.js`·`cpp-runtime*.js`를 교체한 뒤 `npm run build:engines`로 `engine/`과 `engine-manifest.js`를 다시 만듭니다.
- `file://`로 열면 압축 파일을 fetch할 수 없으므로 예전 번들을 `<script>`로 읽습니다.
- 출력 비교는 `feedback.js`의 `compareOutput` 하나로 합니다. 같은 코드를 워커, `verify`, `check`가 모두 사용합니다.

## Cloudflare 배포

`wrangler.jsonc`는 기존 Worker `coderland-python`과 `public/` 정적 파일 폴더를 사용합니다. `main`에 push하면 Cloudflare Builds가 `npm run build`(=`check`) 후 `npm run deploy`를 실행합니다. [연결 방법](docs/cloudflare-auto-deploy.md)을 참고하세요. 모든 파일은 Cloudflare의 파일당 25MiB 제한보다 작습니다.

수동 업로드용 ZIP은 `npm run package`로 `releases/`에 생성합니다(Git 제외).

## 아이콘

`public/favicon.svg`를 수정하고 `python scripts/generate-icons.py`로 PNG·ICO를 갱신합니다.
