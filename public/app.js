/* Coderland problem solving: navigation, problem view, editor state and judging. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const DATA = window.PROBLEM_SET, CASES = window.JUDGE_CASES.cases, Feedback = window.Feedback;
  const problems = DATA.problems;
  const byId = new Map(problems.map(p => [p.id, p]));
  const KEY = 'coderland-exam-v4', OLD_KEY = 'coderland-python-assessment-easy20-v3', PREFS = 'coderland-exam-prefs';
  const workspace = $('workspace'), editor = $('code-editor');

  /* ------------------------------ storage ------------------------------ */
  const readJSON = key => { try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { return {}; } };
  const saved = readJSON(KEY), prefs = readJSON(PREFS);
  const obj = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
  const state = {
    codes: obj(saved.codes), memos: obj(saved.memos), results: obj(saved.results), solved: obj(saved.solved),
    exam: saved.exam === true, elapsed: Number.isFinite(saved.elapsed) ? saved.elapsed : 0,
    startedAt: Number.isFinite(saved.startedAt) && saved.startedAt <= Date.now() ? saved.startedAt : null,
    last: typeof saved.last === 'string' ? saved.last : '', filter: 'all'
  };
  let storageOK = true;
  function save() {
    try {
      const {filter, ...data} = state;
      localStorage.setItem(KEY, JSON.stringify(data));
      storageOK = true;
      $('save-status').textContent = '자동 저장됨';
    } catch {
      if (storageOK) toast('이 브라우저에 저장할 수 없어요. 메뉴에서 풀이를 내려받아 보관하세요.');
      storageOK = false;
      $('save-status').textContent = '저장 안 됨';
    }
  }
  const savePrefs = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch {} };

  /* ------------------------------ helpers ------------------------------ */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  let toastTimer;
  function toast(message) {
    clearTimeout(toastTimer);
    $('toast').textContent = message;
    $('toast').classList.add('visible');
    toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 2600);
  }
  const isSolved = p => state.solved[p.id] === p.caseVersion;
  const isWrong = p => !isSolved(p) && state.results[p.id] && state.results[p.id].caseVersion === p.caseVersion && state.results[p.id].status !== 'AC';
  const courseOf = (language, course) => problems.filter(p => p.language === language && p.course === course);
  const starter = p => p.language === 'cpp'
    ? `#include <iostream>\nusing namespace std;\n\nint main() {\n    \n    return 0;\n}\n`
    : `# ${p.index}. ${p.title}\n\n`;
  const codeFor = p => (typeof state.codes[p.id] === 'string' ? state.codes[p.id] : starter(p));

  /* ------------------------------ routing ------------------------------ */
  let current = byId.get(location.hash.slice(1)) || byId.get(state.last) || problems[0];
  function go(id, focus = true) {
    const next = byId.get(id);
    if (!next || next === current) return;
    storeCode();
    current = next;
    if (location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
    render(focus);
  }
  window.addEventListener('hashchange', () => { const p = byId.get(location.hash.slice(1)); if (p && p !== current) { storeCode(); current = p; render(true); } });

  /* ------------------------------ top bar ------------------------------ */
  function renderTopbar() {
    $('language-tabs').replaceChildren(...DATA.languages.map(language => {
      const button = el('button', '', language.label);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(language.id === current.language));
      button.addEventListener('click', () => {
        if (language.id === current.language) return;
        const twin = problems.find(p => p.language === language.id && p.slug === current.slug);
        go(twin.id, false);
      });
      return button;
    }));
    $('course-tabs').replaceChildren(...DATA.courses.map(course => {
      const list = courseOf(current.language, course.id);
      const button = el('button', 'course-tab');
      button.type = 'button';
      button.title = course.summary;
      button.append(el('span', '', course.label), el('small', '', `${list.filter(isSolved).length}/${list.length}`));
      if (course.id === current.course) button.setAttribute('aria-current', 'true');
      button.addEventListener('click', () => {
        if (course.id === current.course) return;
        const target = list.find(p => !isSolved(p)) || list[0];
        go(target.id);
      });
      return button;
    }));
  }

  /* ------------------------------ sidebar ------------------------------ */
  function renderSidebar() {
    const list = courseOf(current.language, current.course);
    const solved = list.filter(isSolved).length;
    const score = list.filter(isSolved).reduce((sum, p) => sum + p.points, 0);
    $('score-label').textContent = `${current.languageLabel} ${current.courseLabel} 점수`;
    $('score-value').textContent = String(score);
    $('score-fill').style.width = `${score}%`;
    $('score-detail').textContent = `${solved} / ${list.length} 문제 해결`;
    for (const button of $('filter-tabs').children) button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter));
    const query = $('problem-search').value.trim().toLowerCase();
    const nav = $('problem-list'), scroll = nav.scrollTop, nodes = [];
    let unit = '';
    for (const p of list) {
      if (query && !`${p.title} ${p.index} ${p.unit} ${p.topics.join(' ')}`.toLowerCase().includes(query)) continue;
      if (state.filter === 'todo' && isSolved(p)) continue;
      if (state.filter === 'wrong' && !isWrong(p)) continue;
      if (p.unit !== unit) { unit = p.unit; nodes.push(el('h2', 'unit-heading', unit)); }
      const button = el('button', 'problem-link');
      button.type = 'button';
      button.dataset.id = p.id;
      const status = isSolved(p) ? 'solved' : isWrong(p) ? 'wrong' : '';
      const dot = el('span', 'status-dot ' + status, status === 'solved' ? '✓' : status === 'wrong' ? '!' : '');
      dot.setAttribute('aria-hidden', 'true');
      button.append(el('span', 'num', String(p.index).padStart(2, '0')), el('span', 'name', p.title), dot);
      button.setAttribute('aria-label', `${p.index}번 ${p.title}${status === 'solved' ? ', 해결함' : status === 'wrong' ? ', 아직 틀림' : ''}`);
      if (p === current) button.setAttribute('aria-current', 'page');
      nodes.push(button);
    }
    if (!nodes.length) nodes.push(el('p', 'list-empty', state.filter === 'todo' ? '모든 문제를 해결했어요! 🎉' : '해당하는 문제가 없어요.'));
    nav.replaceChildren(...nodes);
    nav.scrollTop = scroll;
    nav.querySelector('[aria-current="page"]')?.scrollIntoView({block: 'nearest'});
  }
  $('problem-list').addEventListener('click', event => {
    const button = event.target.closest('[data-id]');
    if (!button) return;
    go(button.dataset.id);
    workspace.classList.remove('sidebar-open');
    setView('problem');
  });
  $('filter-tabs').addEventListener('click', event => {
    const button = event.target.closest('[data-filter]');
    if (button) { state.filter = button.dataset.filter; renderSidebar(); }
  });
  $('problem-search').addEventListener('input', renderSidebar);

  /* ------------------------------ problem ------------------------------ */
  function section(title, paragraphs) {
    const node = el('section');
    node.append(el('h2', '', title));
    for (const text of paragraphs) node.append(el('p', '', text));
    return node;
  }
  function renderProblem() {
    const p = current;
    document.title = `${p.title} · ${p.languageLabel} ${p.courseLabel} | 코더랜드 문제풀이`;
    $('problem-course').textContent = `${p.languageLabel} ${p.courseLabel} ${String(p.index).padStart(2, '0')}`;
    $('problem-unit').textContent = p.unit;
    $('problem-title').textContent = `${p.index}. ${p.title}`;
    const stars = $('problem-stars');
    stars.replaceChildren(document.createTextNode('★'.repeat(p.stars)), el('span', '', '★'.repeat(3 - p.stars)));
    stars.setAttribute('aria-label', `난이도 ${p.stars} / 3`);
    $('problem-minutes').textContent = `권장 ${p.minutes}분`;
    $('problem-points').textContent = `${p.points}점`;
    const badge = $('problem-state');
    badge.className = 'state-badge ' + (isSolved(p) ? 'solved' : isWrong(p) ? 'wrong' : '');
    badge.textContent = isSolved(p) ? '✓ 해결함' : isWrong(p) ? '다시 도전' : '';
    $('problem-goal').textContent = p.goal;
    const content = $('problem-content');
    content.replaceChildren(section('문제', p.description), section('입력', p.input), section('출력', p.output));
    const limits = el('section');
    limits.append(el('h2', '', '제한'));
    const ul = el('ul', 'constraints');
    for (const c of p.constraints) ul.append(el('li', '', c));
    limits.append(ul);
    content.append(limits);
    const samples = el('section');
    samples.append(el('h2', '', '예제'));
    p.samples.forEach((sample, i) => {
      const box = el('div', 'sample'), grid = el('div', 'sample-grid');
      for (const kind of ['input', 'output']) {
        const cell = el('div'), head = el('div', 'sample-head');
        head.append(el('span', '', `예제 ${kind === 'input' ? '입력' : '출력'} ${i + 1}`));
        const actions = el('span');
        const copy = el('button', '', '복사');
        copy.type = 'button'; copy.dataset.copy = kind; copy.dataset.sample = i;
        copy.setAttribute('aria-label', `예제 ${kind === 'input' ? '입력' : '출력'} ${i + 1} 복사`);
        actions.append(copy);
        if (kind === 'input') {
          const use = el('button', '', '직접 실행에 넣기');
          use.type = 'button'; use.dataset.use = i;
          actions.prepend(use);
        }
        head.append(actions);
        cell.append(head, el('pre', '', sample[kind]));
        grid.append(cell);
      }
      box.append(grid);
      if (sample.note) box.append(el('p', 'sample-note', sample.note));
      samples.append(box);
    });
    content.append(samples);
    // Hints and solution
    const hints = $('hint-list');
    hints.replaceChildren(...p.hints.map((hint, i) => {
      const d = el('details', 'hint');
      d.append(el('summary', '', `힌트 ${i + 1}${i === p.hints.length - 1 ? ` · ${p.language === 'cpp' ? 'C++' : '파이썬'} 문법` : ''}`), el('p', '', hint));
      return d;
    }));
    $('solution-details').open = false;
    const steps = el('ol');
    for (const step of p.approach) steps.append(el('li', '', step));
    const code = el('pre');
    code.append(el('code', '', p.solution));
    $('solution-content').replaceChildren(steps, code);
    $('learning').hidden = state.exam;
    $('exam-notice').hidden = !state.exam;
    $('problem-memo').value = state.memos[p.id] || '';
    const list = courseOf(p.language, p.course);
    $('pager-label').textContent = `${p.index} / ${list.length}`;
    $('prev-button').disabled = p.index === 1;
    $('next-button').disabled = p.index === list.length;
  }
  $('problem-content').addEventListener('click', async event => {
    const copy = event.target.closest('[data-copy]'), use = event.target.closest('[data-use]');
    if (copy) {
      const text = current.samples[Number(copy.dataset.sample)][copy.dataset.copy];
      try { await navigator.clipboard.writeText(text); toast('복사했어요.'); }
      catch { toast('복사할 수 없어요. 직접 선택해서 복사해 주세요.'); }
    }
    if (use) {
      $('custom-input').value = current.samples[Number(use.dataset.use)].input;
      setConsoleTab('custom'); setView('code');
      $('custom-input').focus();
    }
  });
  $('prev-button').addEventListener('click', () => step(-1));
  $('next-button').addEventListener('click', () => step(1));
  function step(delta) {
    const list = courseOf(current.language, current.course);
    const next = list[list.indexOf(current) + delta];
    if (next) go(next.id);
  }
  $('problem-memo').addEventListener('input', () => { state.memos[current.id] = $('problem-memo').value; save(); });

  /* ------------------------------ editor ------------------------------ */
  function renderEditor() {
    const p = current;
    editor.dataset.language = p.language;
    editor.value = codeFor(p);
    editor.scrollTop = 0; editor.scrollLeft = 0;
    $('editor-filename').textContent = p.language === 'cpp' ? 'main.cpp' : 'main.py';
    $('language-dot').className = 'language-dot ' + p.language;
    editor.setAttribute('aria-label', `${p.languageLabel} 코드 편집기`);
    window.EditorTools?.close();
    window.CodeEditor?.sync();
  }
  function storeCode() {
    if (editor.value !== codeFor(current)) { state.codes[current.id] = editor.value; save(); }
  }
  let saveTimer;
  editor.addEventListener('input', () => {
    state.codes[current.id] = editor.value;
    $('save-status').textContent = '저장 중…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
    if (views[current.id] && views[current.id].code !== editor.value && !views[current.id].stale) { views[current.id].stale = true; renderConsole(); }
  });
  $('reset-code').addEventListener('click', () => {
    if (!confirm('이 문제의 코드를 처음 상태로 되돌릴까요? 지금 코드는 사라져요.')) return;
    delete state.codes[current.id];
    renderEditor(); save(); editor.focus();
  });
  $('download-code').addEventListener('click', () => {
    download(`${current.id}.${current.language === 'cpp' ? 'cpp' : 'py'}`, editor.value, 'text/plain;charset=utf-8');
  });
  function applyFontSize(size) {
    workspace.style.setProperty('--editor-font-size', size + 'px');
    $('font-size').value = String(size);
    window.CodeEditor?.sync();
  }
  $('font-size').addEventListener('change', event => { prefs.fontSize = Number(event.target.value); savePrefs(); applyFontSize(prefs.fontSize); });
  function jumpToLine(line) {
    const lines = editor.value.split('\n');
    if (line < 1 || line > lines.length) return;
    const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
    setView('code');
    editor.focus();
    editor.setSelectionRange(start, start + lines[line - 1].length);
    const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || 24;
    editor.scrollTop = Math.max(0, (line - 4) * lineHeight);
    window.CodeEditor?.sync();
  }

  /* ------------------------------ engine status ------------------------------ */
  const engineFor = p => window.Engines.get(p.language);
  let unsubscribe = null, engineInfo = null;
  function watchEngine() {
    unsubscribe?.();
    const engine = engineFor(current);
    unsubscribe = engine.subscribe(info => {
      engineInfo = info;
      const box = $('engine-status'), name = engine.label;
      box.className = 'engine-status ' + info.status;
      box.replaceChildren();
      if (info.status === 'ready') box.append(`${name} 실행 준비 완료`);
      else if (info.status === 'loading') box.append(`${name} 실행 준비 중 ${Math.round(info.progress * 100)}%`);
      else if (info.status === 'error') {
        const retry = el('button', 'link-button', '다시 시도');
        retry.type = 'button';
        retry.addEventListener('click', () => engine.preload().catch(() => {}));
        box.append(`${name} 준비 실패 `, retry);
      } else box.append(`${name} 실행 대기`);
      const view = views[current.id];
      if (view && view.status === 'loading') renderConsole();
    });
    // Download the engine in the background while the student reads the problem.
    setTimeout(() => engine.preload().catch(() => {}), 300);
  }

  /* ------------------------------ judging ------------------------------ */
  const views = {};            // problem id -> last run view (memory only)
  let active = null;           // {id, runner}
  const TITLES = {AC: '정답이에요!', WA: '틀렸어요', RE: '실행 중 오류가 났어요', CE: '문법 오류가 있어요', TLE: '시간이 너무 오래 걸려요', OLE: '출력이 너무 많아요', CANCELLED: '실행을 멈췄어요', ENGINE_ERROR: '실행 환경에 문제가 생겼어요'};
  const LABEL = {WA: '틀림', RE: '실행 오류', TLE: '시간 초과', OLE: '출력 초과'};
  const SHORT = {AC: '통과', WA: '오답', RE: '오류', CE: '문법', TLE: '시간', OLE: '출력', DONE: '완료'};
  const title = (status, p) => (status === 'CE' && p.language === 'cpp' ? '컴파일 오류가 있어요' : TITLES[status] || status);

  function startRun(kind) {
    if (active) return;
    const p = current, code = editor.value;
    if (!code.trim() || code.trim() === starter(p).trim()) { toast('먼저 코드를 작성해 주세요.'); editor.focus(); return; }
    state.codes[p.id] = code; save();
    const all = CASES[p.slug];
    let cases;
    if (kind === 'samples') cases = all.slice(0, p.samples.length);
    else if (kind === 'submit') cases = all;
    else {
      let input = $('custom-input').value;
      if (input && !input.endsWith('\n')) input += '\n';
      cases = [{input, output: null}];
    }
    const view = {kind, code, status: 'running', phase: 'start', total: cases.length, passed: 0, results: [], prompt: false, error: '', selected: null};
    if (kind === 'custom') customView = view; else views[p.id] = view;
    setConsoleTab(kind === 'custom' ? 'custom' : 'result');
    setView('code');
    const runner = engineFor(p).run({code, cases, onEvent(event) {
      if (event.type === 'loading') view.phase = event.phase;
      else if (event.type === 'ready') view.phase = 'run';
      else if (event.type === 'case-start') { view.phase = 'run'; view.index = event.index; }
      else if (event.type === 'case-result') {
        view.results[event.index] = event;
        if (event.status === 'AC' || event.status === 'DONE') view.passed++;
        if (event.prompt) view.prompt = true;
      } else if (event.type === 'complete') {
        Object.assign(view, {status: event.status, error: event.error || '', passed: event.passed});
        if (event.status === 'TLE' && event.index >= 0 && !view.results[event.index]) view.results[event.index] = {index: event.index, status: 'TLE', error: event.error};
        active = null;
        if (kind === 'submit' && !['CANCELLED', 'ENGINE_ERROR'].includes(event.status)) {
          state.results[p.id] = {status: event.status, passed: event.passed, total: event.total, at: new Date().toISOString(), caseVersion: p.caseVersion};
          if (event.status === 'AC') state.solved[p.id] = p.caseVersion;
          save();
          if (event.status === 'AC') toast(`🎉 ${p.title} 해결! +${p.points}점`);
          renderTopbar(); renderSidebar();
          if (p === current) { const badge = $('problem-state'); badge.className = 'state-badge ' + (isSolved(p) ? 'solved' : 'wrong'); badge.textContent = isSolved(p) ? '✓ 해결함' : '다시 도전'; }
        }
        updateButtons();
      }
      if (kind === 'custom') renderCustom(); else if (p === current) renderConsole();
    }});
    active = {id: p.id, runner, kind};
    updateButtons();
    if (kind === 'custom') renderCustom(); else renderConsole();
  }
  function updateButtons() {
    const busy = Boolean(active);
    for (const id of ['run-samples', 'submit', 'custom-run']) $(id).disabled = busy;
    $('stop').hidden = !busy;
  }
  $('run-samples').addEventListener('click', () => startRun('samples'));
  $('submit').addEventListener('click', () => startRun('submit'));
  $('custom-run').addEventListener('click', () => startRun('custom'));
  $('stop').addEventListener('click', () => active?.runner.cancel());

  function loadingText(view, p) {
    if (view.phase === 'engine' || (view.phase === 'start' && engineInfo?.status !== 'ready')) {
      const percent = engineInfo?.status === 'loading' ? ` ${Math.round(engineInfo.progress * 100)}%` : '';
      return [`${p.language === 'cpp' ? 'C++ 컴파일러' : 'Python'}를 준비하고 있어요${percent}`, '처음 한 번만 준비하면 다음부터는 바로 실행돼요.'];
    }
    if (view.phase === 'compiling') return ['코드를 컴파일하고 있어요…', 'C++ 코드는 실행 전에 기계어로 바꾸는 과정이 필요해요.'];
    return [`테스트 ${Math.min(view.results.filter(Boolean).length + 1, view.total)} / ${view.total} 실행 중…`, `${view.passed}개 통과`];
  }
  function errorLine(text, language) {
    const matches = language === 'cpp' ? [...String(text).matchAll(/main\.cpp:(\d+):/g)] : [...String(text).matchAll(/File "main\.py", line (\d+)/g)];
    return matches.length ? Number(matches[language === 'cpp' ? 0 : matches.length - 1][1]) : 0;
  }
  function errorBlock(text, p, parent) {
    const clean = p.language === 'cpp' ? Feedback.cleanCompilerLog(text) : String(text).trim();
    const explain = Feedback.explainError(clean, p.language);
    if (explain) { const tip = el('p', 'tip'); tip.append(el('strong', '', '도움말'), explain); parent.append(tip); }
    parent.append(el('pre', 'error-box', clean || '(오류 메시지 없음)'));
    const line = errorLine(clean, p.language);
    if (line) {
      const jump = el('button', 'link-button line-jump', `${line}번째 줄로 이동 →`);
      jump.type = 'button';
      jump.addEventListener('click', () => jumpToLine(line));
      parent.append(jump);
    }
  }
  function caseDetail(p, view, index, parent, isSample) {
    const result = view.results[index], test = CASES[p.slug][index];
    if (!result) return;
    if (result.status === 'WA') {
      const tip = el('p', 'tip');
      tip.append(el('strong', '', '도움말'), Feedback.diagnose(result.actual, test.output, test.mode, p.language));
      parent.append(tip);
    }
    if (result.status === 'TLE') parent.append(el('p', 'tip', result.error || '시간 제한을 넘었어요.'));
    if (result.status === 'RE' || result.status === 'OLE') errorBlock(result.error, p, parent);
    if (result.status === 'WA' || result.status === 'RE' || result.status === 'OLE') {
      const grid = el('div', 'compare');
      const cell = (label, text, cls) => { const d = el('div'); d.append(el('div', 'compare-label', label), el('pre', cls || '', text === '' ? '(비어 있음)' : text)); return d; };
      grid.append(cell(isSample ? '예제 입력' : '테스트 입력', test.input.replace(/\n$/, '')), cell('기대한 출력', test.output), cell('내 출력', result.actual ?? '', 'mine-bad'));
      parent.append(grid);
      if (result.truncated) parent.append(el('p', 'verdict-sub', '출력이 길어서 앞부분만 보여 줘요.'));
    }
  }
  function renderConsole() {
    const p = current, view = views[p.id], box = $('result-view');
    box.replaceChildren();
    if (!view) {
      const empty = el('div', 'console-empty');
      const record = state.results[p.id];
      empty.innerHTML = '<p><strong>▶ 예제로 실행</strong>으로 예제가 맞는지 먼저 확인하고,<br><strong>제출하고 채점</strong>으로 숨겨진 테스트까지 모두 확인해요.</p>';
      if (isSolved(p)) empty.append(el('p', '', '✓ 이미 해결한 문제예요. 다른 방법으로도 풀어 보세요.'));
      else if (record && record.caseVersion === p.caseVersion) empty.append(el('p', '', `지난 채점: 테스트 ${record.total}개 중 ${record.passed}개 통과`));
      box.append(empty);
      return;
    }
    const head = el('div', 'verdict');
    if (view.status === 'running') {
      const [main, sub] = loadingText(view, p);
      head.classList.add('wait');
      head.append(el('span', 'verdict-title', main), el('span', 'verdict-sub', sub));
      box.append(head);
      const bar = el('div', 'progress'), fill = el('i');
      const done = view.phase === 'engine' || view.phase === 'start' ? (engineInfo?.progress || 0) : view.results.filter(Boolean).length / view.total;
      fill.style.width = `${Math.round(done * 100)}%`;
      bar.append(fill); box.append(bar);
      if (view.kind === 'submit') box.append(chips(view, p));
      return;
    }
    const ok = view.status === 'AC';
    head.classList.add(ok ? 'ok' : view.status === 'CANCELLED' ? 'wait' : 'bad');
    if (view.kind === 'samples') {
      head.append(el('span', 'verdict-title', ok ? `예제 ${view.total}개 모두 맞았어요` : title(view.status, p)),
        el('span', 'verdict-sub', ok ? '이제 제출해서 숨겨진 테스트까지 확인해 보세요.' : view.status === 'WA' ? `예제 ${view.total}개 중 ${view.passed}개 통과` : ''));
      if (ok) { const b = el('button', 'button primary', '제출하고 채점'); b.type = 'button'; b.addEventListener('click', () => startRun('submit')); head.append(b); }
    } else {
      head.append(el('span', 'verdict-title', ok ? '🎉 정답이에요!' : title(view.status, p)),
        el('span', 'verdict-sub', ok ? `테스트 ${view.total}개 모두 통과 · +${p.points}점` : view.status === 'CE' || view.status === 'CANCELLED' ? '' : `테스트 ${view.total}개 중 ${view.passed}개 통과`));
      if (ok) {
        const list = courseOf(p.language, p.course), next = list.slice(list.indexOf(p) + 1).find(x => !isSolved(x)) || list[list.indexOf(p) + 1];
        if (next) { const b = el('button', 'button success', '다음 문제 →'); b.type = 'button'; b.addEventListener('click', () => go(next.id)); head.append(b); }
        head.classList.add('celebrate');
      }
    }
    box.append(head);
    if (view.stale) box.append(el('p', 'tip info', '코드를 고쳤어요. 아래 결과는 고치기 전 코드의 결과예요.'));
    if (view.prompt) box.append(el('p', 'tip info', 'input() 안의 안내 문구는 채점할 때 빼고 비교했어요. 문제에서는 안내 문구 없이 input()만 써도 돼요.'));
    if (view.status === 'CE') { errorBlock(view.error, p, box); return; }
    if (view.status === 'ENGINE_ERROR') { box.append(el('p', 'tip', '실행 엔진을 다시 준비하고 있어요. 잠시 후 다시 실행해 주세요. 계속되면 새로고침해 보세요.'), el('pre', 'error-box', view.error)); return; }
    if (view.kind === 'samples') {
      view.results.forEach((result, i) => {
        if (!result) return;
        const card = el('div', 'sample-result'), h = el('h3', '', `예제 ${i + 1}`);
        h.append(el('span', 'pill ' + (result.status === 'AC' ? 'pass' : 'fail'), result.status === 'AC' ? '통과' : LABEL[result.status] || result.status));
        card.append(h);
        if (result.status !== 'AC') caseDetail(p, view, i, card, true);
        box.append(card);
      });
      return;
    }
    if (ok) return;
    box.append(chips(view, p));
    const failing = view.selected ?? view.results.findIndex(r => r && r.status !== 'AC');
    if (failing >= 0) {
      const label = failing < p.samples.length ? `예제 ${failing + 1}` : `테스트 ${failing + 1}`;
      box.append(el('p', 'compare-label', `${label}에서 틀렸어요`));
      caseDetail(p, view, failing, box, failing < p.samples.length);
    }
  }
  function chips(view, p) {
    const strip = el('div', 'case-strip');
    for (let i = 0; i < view.total; i++) {
      const r = view.results[i];
      const running = view.status === 'running' && view.index === i && !r;
      const failed = r && r.status !== 'AC';
      const chip = el(failed ? 'button' : 'span', 'case-chip ' + (r ? (r.status === 'AC' ? 'pass' : 'fail') : running ? 'run' : ''), r ? (r.status === 'AC' ? '✓' : SHORT[r.status] || '✗') : String(i + 1));
      chip.title = `${i < p.samples.length ? '예제' : '테스트'} ${i + 1}${r ? ' · ' + (r.status === 'AC' ? '통과' : title(r.status, p)) : ''}`;
      if (failed) {
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String((view.selected ?? view.results.findIndex(x => x && x.status !== 'AC')) === i));
        chip.addEventListener('click', () => { view.selected = i; renderConsole(); });
      }
      strip.append(chip);
    }
    return strip;
  }
  let customView = null;
  function renderCustom() {
    const out = $('custom-output'), view = customView;
    if (!view) { out.textContent = '입력을 적고 [▶ 이 입력으로 실행]을 누르면 여기에 출력이 나와요.'; return; }
    if (view.status === 'running') { out.textContent = loadingText(view, current)[0]; return; }
    const result = view.results[0];
    if (view.status === 'CE' || view.status === 'ENGINE_ERROR') {
      const explain = Feedback.explainError(view.error, current.language);
      out.textContent = (explain ? `💡 ${explain}\n\n` : '') + (current.language === 'cpp' ? Feedback.cleanCompilerLog(view.error) : view.error);
      return;
    }
    let text = result?.actual ?? '';
    if (result && result.status !== 'DONE' && result.status !== 'AC') {
      const explain = Feedback.explainError(result.error, current.language);
      text += (text ? '\n\n' : '') + `⚠ ${title(result.status, current)}\n` + (explain ? `💡 ${explain}\n` : '') + (result.error || '');
    }
    out.textContent = text === '' ? '(출력 없음)' : text;
  }
  function setConsoleTab(tab) {
    const custom = tab === 'custom';
    $('console-tab-result').setAttribute('aria-selected', String(!custom));
    $('console-tab-custom').setAttribute('aria-selected', String(custom));
    $('result-view').hidden = custom;
    $('custom-view').hidden = !custom;
    $('custom-run').hidden = !custom;
    if (custom && !$('custom-input').value) $('custom-input').value = current.samples[0].input;
    renderCustom();
  }
  $('console-tab-result').addEventListener('click', () => setConsoleTab('result'));
  $('console-tab-custom').addEventListener('click', () => setConsoleTab('custom'));

  /* ------------------------------ layout ------------------------------ */
  const narrow = () => matchMedia('(max-width: 1080px)').matches;
  function setView(view) {
    workspace.dataset.view = view;
    $('tab-problem').setAttribute('aria-selected', String(view === 'problem'));
    $('tab-code').setAttribute('aria-selected', String(view === 'code'));
  }
  $('tab-problem').addEventListener('click', () => { workspace.classList.remove('sidebar-open'); setView('problem'); });
  $('tab-code').addEventListener('click', () => { workspace.classList.remove('sidebar-open'); setView('code'); });
  $('tab-list').addEventListener('click', () => workspace.classList.toggle('sidebar-open'));
  $('sidebar-toggle').addEventListener('click', () => {
    if (narrow()) { workspace.classList.toggle('sidebar-open'); return; }
    prefs.sidebarHidden = workspace.classList.toggle('sidebar-hidden');
    $('sidebar-toggle').setAttribute('aria-expanded', String(!prefs.sidebarHidden));
    savePrefs();
  });
  document.addEventListener('click', event => {
    if (narrow() && workspace.classList.contains('sidebar-open') && !event.target.closest('#sidebar,#sidebar-toggle,#tab-list')) workspace.classList.remove('sidebar-open');
    if (!event.target.closest('.menu')) closeMenu();
  });
  function drag(handle, onMove, onEnd) {
    handle.addEventListener('pointerdown', event => {
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      document.body.classList.add('resizing');
      const move = e => onMove(e);
      const up = () => { document.body.classList.remove('resizing'); handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); onEnd(); window.CodeEditor?.sync(); };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
  }
  function setSplit(percent) {
    prefs.split = Math.max(25, Math.min(70, percent));
    workspace.style.setProperty('--split', prefs.split + '%');
    $('split-handle').setAttribute('aria-valuenow', String(Math.round(prefs.split)));
  }
  drag($('split-handle'), event => {
    const box = workspace.getBoundingClientRect(), side = $('sidebar').getBoundingClientRect();
    const left = narrow() || workspace.classList.contains('sidebar-hidden') ? box.left : side.right;
    setSplit(100 * (event.clientX - left) / (box.right - left));
  }, savePrefs);
  $('split-handle').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault(); setSplit((prefs.split || 45) + (event.key === 'ArrowRight' ? 3 : -3)); savePrefs();
  });
  function setConsole(percent) {
    prefs.console = Math.max(15, Math.min(75, percent));
    $('code-panel').style.setProperty('--console', prefs.console + '%');
  }
  drag($('console-handle'), event => {
    const box = $('code-panel').getBoundingClientRect();
    setConsole(100 * (box.bottom - event.clientY - 52) / box.height);
  }, savePrefs);
  $('console-handle').addEventListener('keydown', event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault(); setConsole((prefs.console || 38) + (event.key === 'ArrowUp' ? 4 : -4)); savePrefs();
  });

  /* ------------------------------ mode, timer, menu ------------------------------ */
  function renderMode() {
    $('practice-mode').setAttribute('aria-pressed', String(!state.exam));
    $('exam-mode').setAttribute('aria-pressed', String(state.exam));
    $('learning').hidden = state.exam;
    $('exam-notice').hidden = !state.exam;
  }
  $('practice-mode').addEventListener('click', () => { state.exam = false; renderMode(); save(); });
  $('exam-mode').addEventListener('click', () => { state.exam = true; renderMode(); save(); toast('평가 모드: 힌트와 해설을 숨겼어요.'); });
  const elapsed = () => state.elapsed + (state.startedAt ? Date.now() - state.startedAt : 0);
  function renderTimer() {
    const s = Math.floor(elapsed() / 1000);
    $('timer-display').textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(v => String(v).padStart(2, '0')).join(':');
    $('timer-toggle').textContent = state.startedAt ? '멈춤' : '시작';
  }
  $('timer-toggle').addEventListener('click', () => {
    if (state.startedAt) { state.elapsed = elapsed(); state.startedAt = null; } else state.startedAt = Date.now();
    renderTimer(); save();
  });
  $('timer-reset').addEventListener('click', () => {
    closeMenu();
    if (elapsed() > 0 && !confirm('풀이 시간을 0으로 되돌릴까요? 코드는 그대로 남아요.')) return;
    state.elapsed = 0; state.startedAt = null; renderTimer(); save();
  });
  function closeMenu() { $('menu-list').hidden = true; $('menu-button').setAttribute('aria-expanded', 'false'); }
  $('menu-button').addEventListener('click', () => {
    const open = $('menu-list').hidden;
    $('menu-list').hidden = !open;
    $('menu-button').setAttribute('aria-expanded', String(open));
  });
  $('print-button').addEventListener('click', () => { closeMenu(); setView('problem'); window.print(); });
  const dialog = $('guide-dialog');
  $('guide-button').addEventListener('click', () => { closeMenu(); dialog.showModal(); });
  $('guide-close').addEventListener('click', () => { dialog.close(); prefs.guided = true; savePrefs(); });
  dialog.addEventListener('close', () => { prefs.guided = true; savePrefs(); });

  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], {type}));
    const a = el('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  $('export-button').addEventListener('click', () => {
    closeMenu(); storeCode();
    const lines = ['# 코더랜드 문제풀이 · 내 풀이', '', `내려받은 시각: ${new Date().toLocaleString('ko-KR')}`, `풀이 시간: ${$('timer-display').textContent}`, ''];
    for (const language of DATA.languages) for (const course of DATA.courses) {
      const list = courseOf(language.id, course.id);
      lines.push(`- ${language.label} ${course.label}: ${list.filter(isSolved).length * 5} / 100점 (${list.filter(isSolved).length}/${list.length} 해결)`);
    }
    lines.push('', '> 이 기록은 브라우저 안에서 채점한 결과예요.', '');
    for (const p of problems) {
      if (typeof state.codes[p.id] !== 'string' && !state.memos[p.id]) continue;
      const r = state.results[p.id];
      lines.push(`## ${p.languageLabel} ${p.courseLabel} ${p.index}. ${p.title} (${p.id})`, `상태: ${isSolved(p) ? '해결함' : r ? `${r.passed}/${r.total} 통과` : '제출 안 함'}`, '', '```' + (p.language === 'cpp' ? 'cpp' : 'python'), codeFor(p), '```');
      if (state.memos[p.id]) lines.push('', '메모: ' + state.memos[p.id]);
      lines.push('');
    }
    // Drafts from the previous problem set stay in the browser; include them for safekeeping.
    const old = readJSON(OLD_KEY);
    if (old.codes && Object.keys(old.codes).length) {
      lines.push('# 이전 문제 세트의 풀이', '');
      for (const [id, code] of Object.entries(old.codes)) lines.push(`## ${id}`, '```', code, '```', old.memos?.[id] ? '메모: ' + old.memos[id] : '', '');
    }
    download('코더랜드_내풀이.md', lines.join('\n'), 'text/markdown;charset=utf-8');
    toast('내 풀이 파일을 내려받아요.');
  });

  /* ------------------------------ keyboard ------------------------------ */
  document.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      if (!$('custom-view').hidden && !event.shiftKey) startRun('custom');
      else startRun(event.shiftKey ? 'submit' : 'samples');
    }
    if (event.key === 'Escape') { closeMenu(); workspace.classList.remove('sidebar-open'); }
  });

  /* ------------------------------ render ------------------------------ */
  function render(focus = false) {
    state.last = current.id;
    renderTopbar();
    renderSidebar();
    renderProblem();
    renderEditor();
    renderConsole();
    renderCustom();
    renderMode();
    watchEngine();
    if (!$('custom-view').hidden) $('custom-input').value = current.samples[0].input;
    if (focus) { $('problem-panel').querySelector('.problem-scroll').scrollTop = 0; $('problem-title').focus({preventScroll: true}); }
    save();
  }

  applyFontSize(prefs.fontSize || 16);
  if (prefs.split) setSplit(prefs.split);
  if (prefs.console) setConsole(prefs.console);
  if (prefs.sidebarHidden && !narrow()) { workspace.classList.add('sidebar-hidden'); $('sidebar-toggle').setAttribute('aria-expanded', 'false'); }
  if (location.hash.slice(1) !== current.id) history.replaceState(null, '', '#' + current.id);
  render();
  updateButtons();
  renderTimer();
  setInterval(renderTimer, 1000);
  window.addEventListener('pagehide', () => { storeCode(); save(); });
  window.__appReady = true;
  clearTimeout(window.__bootTimer);
  $('startup-status').hidden = true;
  if (!prefs.guided) dialog.showModal();
})();
