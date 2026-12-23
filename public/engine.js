/* Python/C++ judge engines. Each engine lives in one long-running worker that is
 * started in the background as soon as the page opens, so the first "run" does not
 * wait for a download. A worker is only replaced after a timeout or a crash. */
(() => {
  'use strict';
  const here = new URL('.', document.currentScript.src);
  const manifest = window.ENGINE_MANIFEST;
  // Compressed binary files over HTTP(S); the legacy base64 bundles remain for file:// use.
  const useFiles = /^https?:$/.test(location.protocol) && 'DecompressionStream' in window && !!manifest;

  /* ---------- shared worker helpers (stringified into each worker) ---------- */
  function workerHelpers() {
    self.decodeBase64 = text => {
      const binary = atob(text), bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    };
    self.downloadAll = async (base, files, names) => {
      const total = names.reduce((sum, name) => sum + files[name].size, 0), got = {};
      let last = 0;
      const report = () => {
        const value = Math.min(0.97, Object.values(got).reduce((a, b) => a + b, 0) / total);
        const now = Date.now();
        if (now - last > 120) { last = now; self.postMessage({type: 'progress', value}); }
      };
      const one = async name => {
        const url = base + files[name].file;
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${files[name].file} 파일을 받지 못했어요 (HTTP ${response.status}).`);
        const reader = response.body.getReader(), chunks = [];
        let length = 0;
        for (;;) {
          const {done, value} = await reader.read();
          if (done) break;
          chunks.push(value); length += value.length; got[name] = length; report();
        }
        let bytes = new Uint8Array(length), at = 0;
        for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
        // Some servers already undo the gzip layer; only decompress real gzip data.
        if (files[name].file.endsWith('.gz') && bytes[0] === 0x1f && bytes[1] === 0x8b) {
          bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        }
        return [name, bytes];
      };
      return Object.fromEntries(await Promise.all(names.map(one)));
    };
    self.importSource = source => {
      const url = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
      try { importScripts(url); } finally { URL.revokeObjectURL(url); }
    };
    self.tick = () => new Promise(resolve => setTimeout(resolve, 0));
  }

  /* ---------------------------- Python worker ---------------------------- */
  function pythonWorker() {
    let py = null;
    const BASE = 'https://pyodide-bundled.invalid/';
    async function init(data) {
      let loader, asm, wasm, stdlib, lock;
      if (data.legacy) {
        const a = data.assets;
        loader = a['pyodide.js']; asm = a['pyodide.asm.js']; lock = JSON.parse(a['pyodide-lock.json']);
        wasm = decodeBase64(a['pyodide.asm.wasm']); stdlib = decodeBase64(a['python_stdlib.zip']);
      } else {
        const got = await downloadAll(data.base, data.files, ['pyodide.js', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']);
        const text = bytes => new TextDecoder().decode(bytes);
        loader = text(got['pyodide.js']); asm = text(got['pyodide.asm.js']); lock = JSON.parse(text(got['pyodide-lock.json']));
        wasm = got['pyodide.asm.wasm']; stdlib = got['python_stdlib.zip'];
      }
      const binary = {'pyodide.asm.wasm': wasm, 'python_stdlib.zip': stdlib};
      const nativeFetch = self.fetch.bind(self);
      self.fetch = async (input, options) => {
        const url = typeof input === 'string' ? input : (input.url || String(input));
        if (url.startsWith(BASE)) {
          const name = url.slice(BASE.length);
          if (!(name in binary)) throw new Error(`Bundled runtime asset missing: ${name}`);
          return new Response(binary[name], {headers: {'Content-Type': name.endsWith('.wasm') ? 'application/wasm' : 'application/zip'}});
        }
        return nativeFetch(input, options);
      };
      importSource(loader); importSource(asm);
      py = await loadPyodide({indexURL: BASE, stdLibURL: BASE + 'python_stdlib.zip', lockFileContents: lock, stdout: () => {}, stderr: () => {}});
      py.runPython(`
import sys as _sys, io as _io, json as _json, traceback as _traceback
import types as _types, linecache as _linecache, builtins as _builtins

class _OutputLimitExceeded(Exception):
    pass

class _LimitedBytes(_io.BytesIO):
    def __init__(self, limit):
        super().__init__()
        self.limit = limit
        self.written = 0
    def write(self, data):
        self.written += len(data)
        if self.written > self.limit:
            raise _OutputLimitExceeded("출력이 너무 많아요. 반복문이 끝나는지 확인하세요.")
        return super().write(data)

class _Output(_io.TextIOBase):
    def __init__(self, limit):
        self.buffer = _LimitedBytes(limit)
    @property
    def encoding(self):
        return "utf-8"
    def write(self, text):
        if not isinstance(text, str):
            raise TypeError("write() argument must be str")
        self.buffer.write(text.encode("utf-8"))
        return len(text)
    def flush(self):
        pass
    def writable(self):
        return True
    def value(self):
        return self.buffer.getvalue().decode("utf-8", "replace")

def _check(source):
    try:
        compile(source, "main.py", "exec")
        return ""
    except (SyntaxError, ValueError) as exc:
        return "".join(_traceback.format_exception_only(type(exc), exc))

def _make_runner(source):
    compiled = compile(source, "main.py", "exec")
    _linecache.cache["main.py"] = (len(source), None, source.splitlines(True), "main.py")
    def execute(input_text):
        old_streams = _sys.stdin, _sys.stdout, _sys.stderr
        old_argv = _sys.argv
        old_builtins = _builtins.__dict__.copy()
        old_io_open = _io.open
        old_recursion_limit = _sys.getrecursionlimit()
        old_main = _sys.modules.get("__main__")
        reader = _io.TextIOWrapper(_io.BytesIO(input_text.encode("utf-8")), encoding="utf-8")
        out, err = _Output(1024 * 1024), _Output(256 * 1024)
        module = _types.ModuleType("__main__")
        module.__file__ = "main.py"
        _sys.modules["__main__"] = module
        _sys.stdin, _sys.stdout, _sys.stderr = reader, out, err
        _sys.argv = ["main.py"]
        prompts = []
        # input("안내: ") is common in class; the prompt is not part of the answer.
        def judge_input(prompt=""):
            if str(prompt) != "":
                prompts.append(1)
            line = reader.readline()
            if not line:
                raise EOFError("EOF when reading a line")
            return line[:-1] if line.endswith("\\n") else line
        native_open = _builtins.open
        def standard_open(file, mode="r", *args, **kwargs):
            if isinstance(file, int) and file in (0, 1, 2):
                stream = (reader, out, err)[file]
                if file == 0 and any(flag in mode for flag in "wa+"):
                    raise _io.UnsupportedOperation("stdin is read-only")
                if file != 0 and "r" in mode:
                    raise _io.UnsupportedOperation("output stream is write-only")
                return stream.buffer if "b" in mode else stream
            return native_open(file, mode, *args, **kwargs)
        _builtins.open = _io.open = standard_open
        _builtins.input = judge_input
        status, message = "OK", ""
        try:
            exec(compiled, module.__dict__)
        except SystemExit as exc:
            if exc.code not in (None, 0):
                status, message = "RE", "SystemExit: " + str(exc.code)
        except _OutputLimitExceeded as exc:
            status, message = "OLE", str(exc)
        except BaseException as exc:
            tb = exc.__traceback__.tb_next if exc.__traceback__ else None
            status, message = "RE", "".join(_traceback.format_exception(type(exc), exc, tb))[-4000:]
        finally:
            _sys.stdin, _sys.stdout, _sys.stderr = old_streams
            _sys.argv = old_argv
            _builtins.__dict__.clear()
            _builtins.__dict__.update(old_builtins)
            _io.open = old_io_open
            _sys.setrecursionlimit(old_recursion_limit)
            if old_main is None:
                _sys.modules.pop("__main__", None)
            else:
                _sys.modules["__main__"] = old_main
        return _json.dumps({"status": status, "output": out.value(), "error": message, "prompt": bool(prompts)})
    return execute
`);
      // Warm up the compiler and runner once so the first real run is fast.
      const warm = py.globals.get('_make_runner')('print(int(input()) + 1)');
      warm('1\n'); warm.destroy();
    }
    async function run({id, code, cases}) {
      const check = py.globals.get('_check');
      const syntax = check(code); check.destroy();
      if (syntax) { self.postMessage({type: 'done', id, status: 'CE', error: syntax}); return; }
      const make = py.globals.get('_make_runner');
      const execute = make(code); make.destroy();
      let failure = null, passed = 0;
      try {
        for (let index = 0; index < cases.length; index++) {
          const test = cases[index];
          self.postMessage({type: 'case-start', id, index});
          const started = performance.now();
          const result = JSON.parse(execute(test.input));
          let status = result.status;
          if (status === 'OK') status = test.output === null ? 'DONE' : (compareOutput(result.output, test.output, test.mode) ? 'AC' : 'WA');
          if (status === 'AC' || status === 'DONE') passed++; else failure ||= status;
          const show = status !== 'AC';
          self.postMessage({type: 'case-result', id, index, status, prompt: result.prompt, ms: Math.round(performance.now() - started), error: result.error,
            actual: show ? result.output.slice(0, 6000) : null, truncated: show && result.output.length > 6000});
          await tick();
        }
      } finally { execute.destroy(); }
      self.postMessage({type: 'done', id, status: failure || (cases.every(c => c.output === null) ? 'DONE' : 'AC'), passed});
    }
    self.onmessage = async ({data}) => {
      if (data.type === 'init') {
        try { await init(data); self.postMessage({type: 'ready'}); }
        catch (error) { self.postMessage({type: 'init-error', error: String(error && error.message || error)}); }
      } else if (data.type === 'run') {
        try { await run(data); }
        catch (error) { self.postMessage({type: 'done', id: data.id, status: 'ENGINE_ERROR', error: String(error && error.stack || error).slice(-3000)}); }
      }
    };
  }

  /* ------------------------------ C++ worker ------------------------------ */
  function cppWorker() {
    let modules = null, sysroot = null;
    const latin = text => new TextDecoder().decode(Uint8Array.from(text, c => c.charCodeAt(0) & 255));
    async function init(data) {
      let api, bytes;
      if (data.legacy) {
        api = data.shared;
        bytes = {};
        for (const [name, parts] of Object.entries(data.parts)) {
          const chunks = parts.map(decodeBase64), all = new Uint8Array(chunks.reduce((n, a) => n + a.length, 0));
          let at = 0; for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
          bytes[name] = all;
        }
      } else {
        bytes = await downloadAll(data.base, data.files, ['api.js', 'clang', 'lld', 'memfs', 'sysroot.tar']);
        api = new TextDecoder().decode(bytes['api.js']);
      }
      importSource(api);
      const [clang, lld, memfs] = await Promise.all(['clang', 'lld', 'memfs'].map(name => WebAssembly.compile(bytes[name])));
      modules = {clang, lld, memfs};
      sysroot = bytes['sysroot.tar'].slice().buffer;
    }
    async function run({id, code, cases}) {
      let sink = 'log', log = '', out = '', err = '';
      // A fresh in-memory file system per run; the compiled compiler modules are reused.
      const api = new self.CppAPI({readBuffer: async () => sysroot, compileStreaming: async name => modules[name], hostWrite: (text, fd) => {
        if (sink === 'log') { log += text; return; }
        if (fd === 2) err += text; else out += text;
        if (out.length + err.length > 1024 * 1024) throw new Error('OUTPUT_LIMIT');
      }});
      await api.ready;
      self.postMessage({type: 'compiling', id});
      let program;
      try { program = await api.build(code); }
      catch (error) { self.postMessage({type: 'done', id, status: 'CE', error: latin(log) || String(error.message)}); return; }
      self.postMessage({type: 'compiled', id});
      sink = 'program';
      let failure = null, passed = 0;
      for (let index = 0; index < cases.length; index++) {
        const test = cases[index];
        out = ''; err = '';
        self.postMessage({type: 'case-start', id, index});
        const started = performance.now();
        let status = 'OK', error = '';
        try { await api.execute(program, test.input); }
        catch (e) {
          status = e.message === 'OUTPUT_LIMIT' ? 'OLE' : 'RE';
          error = e.message === 'OUTPUT_LIMIT' ? '출력이 너무 많아요. 반복문이 끝나는지 확인하세요.' : String(e.message);
          const code = /process exited with code (\d+)/.exec(error);
          if (code) error = `main 함수가 0이 아닌 값(${code[1]})을 돌려주며 끝났어요. 마지막에 return 0;을 사용하세요.`;
        }
        const actual = latin(out);
        if (status === 'OK') status = test.output === null ? 'DONE' : (compareOutput(actual, test.output, test.mode) ? 'AC' : 'WA');
        if (status === 'AC' || status === 'DONE') passed++; else failure ||= status;
        const show = status !== 'AC';
        self.postMessage({type: 'case-result', id, index, status, ms: Math.round(performance.now() - started), error: error || (show && err ? latin(err).slice(-2000) : ''),
          actual: show ? actual.slice(0, 6000) : null, truncated: show && actual.length > 6000});
        await tick();
      }
      self.postMessage({type: 'done', id, status: failure || (cases.every(c => c.output === null) ? 'DONE' : 'AC'), passed});
    }
    self.onmessage = async ({data}) => {
      if (data.type === 'init') {
        try { await init(data); self.postMessage({type: 'ready'}); }
        catch (error) { self.postMessage({type: 'init-error', error: String(error && error.message || error)}); }
      } else if (data.type === 'run') {
        try { await run(data); }
        catch (error) { self.postMessage({type: 'done', id: data.id, status: 'ENGINE_ERROR', error: String(error && error.stack || error).slice(-3000)}); }
      }
    };
  }

  /* -------------------- legacy (file://) bundle loading -------------------- */
  const script = src => new Promise((resolve, reject) => {
    const node = document.createElement('script');
    node.src = new URL(src, here).href;
    node.onload = resolve;
    node.onerror = () => { node.remove(); reject(new Error(`${src.split('?')[0]} 파일을 불러오지 못했어요. 배포 파일이 모두 있는지 확인하세요.`)); };
    document.head.append(node);
  });
  async function legacyPayload(language) {
    if (language === 'python') {
      if (!window.PYTHON_RUNTIME) await script('python-runtime.js');
      return {assets: window.PYTHON_RUNTIME.assets};
    }
    if (!window.CPP_RUNTIME) await script('cpp-runtime.js');
    if (!window.CPP_RUNTIME.loaded) {
      window.CPP_RUNTIME.parts = {};
      for (const name of window.CPP_RUNTIME.files) await script(name);
      window.CPP_RUNTIME.loaded = true;
    }
    return {shared: window.CPP_RUNTIME.shared, parts: window.CPP_RUNTIME.parts};
  }

  /* ------------------------------ engine host ------------------------------ */
  class Engine {
    constructor(language) {
      this.language = language;
      this.label = language === 'cpp' ? 'C++' : 'Python';
      this.status = 'idle'; this.progress = 0; this.error = '';
      this.listeners = new Set(); this.worker = null; this.booting = null; this.job = null; this.sequence = 0;
    }
    subscribe(listener) { this.listeners.add(listener); listener(this.info()); return () => this.listeners.delete(listener); }
    info() { return {language: this.language, status: this.status, progress: this.progress, error: this.error}; }
    set(patch) { Object.assign(this, patch); for (const listener of this.listeners) listener(this.info()); }
    kill() {
      if (this.worker) this.worker.terminate();
      this.worker = null; this.booting = null; this.job = null;
      if (this.status !== 'error') this.set({status: 'idle', progress: 0});
    }
    preload() {
      if (!this.booting) {
        this.booting = this.boot().catch(error => {
          this.kill();
          this.set({status: 'error', error: error.message});
          throw error;
        });
      }
      return this.booting;
    }
    async boot() {
      this.set({status: 'loading', progress: 0, error: ''});
      const body = `${workerHelpers.toString()};workerHelpers();\nconst compareOutput = ${window.Feedback.compareSource};\n(${(this.language === 'cpp' ? cppWorker : pythonWorker).toString()})();`;
      const url = URL.createObjectURL(new Blob([body], {type: 'text/javascript'}));
      const worker = new Worker(url);
      URL.revokeObjectURL(url);
      this.worker = worker;
      let message;
      if (useFiles) {
        const info = manifest[this.language];
        message = {type: 'init', base: new URL(info.dir, here).href, files: info.files};
      } else {
        message = {type: 'init', legacy: true, ...await legacyPayload(this.language)};
      }
      await new Promise((resolve, reject) => {
        let stall;
        // Fail only when nothing arrives for a while, not merely because the network is slow.
        const arm = () => { clearTimeout(stall); stall = setTimeout(() => reject(new Error(`${this.label} 실행 엔진을 준비하지 못했어요. 인터넷 연결을 확인하고 다시 시도하세요.`)), 60000); };
        arm();
        worker.onmessage = ({data}) => {
          if (data.type === 'progress') { arm(); this.set({progress: data.value}); }
          else if (data.type === 'ready') { clearTimeout(stall); worker.onmessage = event => this.dispatch(event.data); resolve(); }
          else if (data.type === 'init-error') { clearTimeout(stall); reject(new Error(data.error)); }
        };
        worker.onerror = event => { event.preventDefault(); clearTimeout(stall); reject(new Error(event.message || `${this.label} 실행 엔진 오류`)); };
        worker.postMessage(message);
      });
      worker.onerror = event => { event.preventDefault(); this.job?.handle({type: 'done', status: 'ENGINE_ERROR', error: event.message || '실행 엔진 오류'}); };
      this.set({status: 'ready', progress: 1});
    }
    dispatch(data) { if (this.job && data.id === this.job.id) this.job.handle(data); }

    /* cases: [{input, output|null, mode}]. output null = custom run, returns the program output. */
    run({code, cases, onEvent = () => {}, caseTimeoutMs = 5000}) {
      const id = ++this.sequence;
      let settled = false, timer = null, passed = 0, index = -1, started = false, resolve;
      const promise = new Promise(r => { resolve = r; });
      const restart = () => { this.kill(); this.preload().catch(() => {}); };
      const finish = result => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (this.job?.id === id) this.job = null;
        const event = {type: 'complete', passed, total: cases.length, ...result};
        onEvent(event); resolve(event);
        if (started && ['TLE', 'CANCELLED', 'ENGINE_ERROR'].includes(result.status)) restart();
      };
      const arm = (ms, status, error) => { clearTimeout(timer); timer = setTimeout(() => finish({status, index, error}), ms); };
      if (this.status !== 'ready') onEvent({type: 'loading', phase: 'engine'});
      this.preload().then(() => {
        if (settled) return;
        started = true;
        this.job = {id, handle: data => {
          if (settled) return;
          if (data.type === 'compiling') { onEvent({type: 'loading', phase: 'compiling'}); arm(90000, 'TLE', '컴파일 시간이 너무 오래 걸려요. 잠시 후 다시 실행해 보세요.'); }
          else if (data.type === 'compiled') clearTimeout(timer);
          else if (data.type === 'case-start') {
            index = data.index; onEvent(data);
            arm(caseTimeoutMs, 'TLE', `실행 시간이 ${caseTimeoutMs / 1000}초를 넘어서 멈췄어요. 반복문이 끝나는지, 입력을 다 읽었는지 확인하세요.`);
          } else if (data.type === 'case-result') {
            clearTimeout(timer);
            if (data.status === 'AC' || data.status === 'DONE') passed++;
            onEvent(data);
          } else if (data.type === 'done') finish({status: data.status, error: data.error || ''});
        }};
        onEvent({type: 'ready'});
        arm(30000, 'TLE', '코드를 준비하는 시간이 너무 오래 걸려요.');
        this.worker.postMessage({type: 'run', id, code, cases: cases.map(c => ({input: c.input, output: c.output ?? null, mode: c.mode || 'tokens'}))});
      }).catch(error => finish({status: 'ENGINE_ERROR', error: error.message}));
      return {promise, cancel: () => finish({status: 'CANCELLED', index})};
    }
  }

  const engines = {python: new Engine('python'), cpp: new Engine('cpp')};
  window.Engines = Object.freeze({get: language => engines[language], usesFiles: useFiles});
})();
