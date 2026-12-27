// Run every Python and C++ reference solution natively against every test case
// and compare with the same rule the site uses. Needs python3 and clang++ (or g++).
//   npm run verify
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { execFile, spawnSync } from 'node:child_process';
import { availableParallelism, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { buildAll } from './build-problems.mjs';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const sandbox = { window: {} };
vm.runInNewContext(await readFile(path.join(root, 'feedback.js'), 'utf8'), sandbox);
const { compareOutput } = sandbox.window.Feedback;
const { problems, judge } = buildAll();
const work = await mkdtemp(path.join(tmpdir(), 'coderland-verify-'));
let failures = 0;
const fail = (id, message) => { failures++; console.log(`✗ ${id}: ${message}`); };

// Python: one interpreter process runs every solution, like the in-browser judge.
const pyJobs = problems.filter(p => p.language === 'python').map(p => ({ id: p.id, code: p.solution, inputs: judge[p.slug].map(c => c.input) }));
await writeFile(path.join(work, 'jobs.json'), JSON.stringify(pyJobs));
await writeFile(path.join(work, 'run.py'), `
import io, json, sys
jobs = json.load(open(sys.argv[1], encoding="utf-8"))
results = {}
for job in jobs:
    outs = []
    for text in job["inputs"]:
        stdin, stdout = sys.stdin, sys.stdout
        sys.stdin = io.StringIO(text)
        sys.stdout = buffer = io.StringIO()
        error = ""
        try:
            exec(compile(job["code"], "main.py", "exec"), {"__name__": "__main__"})
        except SystemExit:
            pass
        except BaseException as exc:
            error = repr(exc)
        finally:
            sys.stdin, sys.stdout = stdin, stdout
        outs.append([buffer.getvalue(), error])
    results[job["id"]] = outs
json.dump(results, open(sys.argv[2], "w", encoding="utf-8"))
`);
const py = spawnSync('python3', [path.join(work, 'run.py'), path.join(work, 'jobs.json'), path.join(work, 'out.json')], { encoding: 'utf8' });
if (py.status !== 0) throw new Error(py.stderr);
const pyResults = JSON.parse(await readFile(path.join(work, 'out.json'), 'utf8'));
for (const p of problems.filter(x => x.language === 'python')) {
  judge[p.slug].forEach((c, i) => {
    const [out, error] = pyResults[p.id][i];
    if (error) fail(p.id, `case ${i} raised ${error}`);
    else if (!compareOutput(out, c.output, c.mode)) fail(p.id, `case ${i}\n  input ${JSON.stringify(c.input)}\n  want  ${JSON.stringify(c.output)}\n  got   ${JSON.stringify(out)}`);
  });
}

// C++: compile the solutions in parallel with warnings enabled, then run every case.
const compiler = ['clang++', 'g++'].find(name => spawnSync(name, ['--version']).status === 0);
if (!compiler) throw new Error('clang++ or g++ is required.');
const cppProblems = problems.filter(x => x.language === 'cpp');
const builds = new Map(), queue = [...cppProblems];
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
  for (let p; (p = queue.shift());) {
    const source = path.join(work, `${p.id}.cpp`), binary = path.join(work, p.id);
    await writeFile(source, p.solution);
    builds.set(p.id, await new Promise(resolve => execFile(compiler, ['-std=c++17', '-O1', '-Wall', '-o', binary, source],
      (error, stdout, stderr) => resolve({ ok: !error, stderr: stderr || error?.message || '' }))));
  }
}));
for (const p of cppProblems) {
  const binary = path.join(work, p.id), build = builds.get(p.id);
  if (!build.ok) { fail(p.id, `compile error\n${build.stderr}`); continue; }
  if (build.stderr.trim()) console.log(`! ${p.id} warnings:\n${build.stderr.trim()}`);
  judge[p.slug].forEach((c, i) => {
    const run = spawnSync(binary, [], { input: c.input, encoding: 'utf8', timeout: 5000 });
    if (run.status !== 0) fail(p.id, `case ${i} exited with ${run.status ?? run.signal}`);
    else if (!compareOutput(run.stdout, c.output, c.mode)) fail(p.id, `case ${i}\n  input ${JSON.stringify(c.input)}\n  want  ${JSON.stringify(c.output)}\n  got   ${JSON.stringify(run.stdout)}`);
  });
}

// Samples shown on the page must be the first test cases.
for (const p of problems) p.samples.forEach((s, i) => {
  if (s.input + '\n' !== judge[p.slug][i].input || s.output !== judge[p.slug][i].output) fail(p.id, `sample ${i + 1} differs from test case ${i}`);
});

await rm(work, { recursive: true, force: true });
const cases = Object.values(judge).reduce((n, c) => n + c.length, 0);
if (failures) { console.log(`\n${failures} problem(s) failed.`); process.exit(1); }
console.log(`All ${problems.length} reference solutions (Python + C++ via ${compiler}) pass all ${cases} cases per language.`);
