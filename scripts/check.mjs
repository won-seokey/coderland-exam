// Static checks run before every deploy: files present, JavaScript parses,
// problem data is complete and consistent with its tests. Runs without a browser.
import assert from 'node:assert/strict';
import { readFile, readdir, stat, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../public/', import.meta.url));
async function walk(dir) {
  const out = [];
  for (const name of await readdir(dir)) {
    const full = path.join(dir, name), info = await stat(full);
    if (info.isDirectory()) out.push(...await walk(full)); else out.push([full, info.size]);
  }
  return out;
}
const files = await walk(root);
for (const [file, size] of files) {
  const name = path.relative(root, file);
  assert(size < 25 * 1024 * 1024, `Cloudflare file size exceeded: ${name}`);
  if (name.endsWith('.js')) new vm.Script(await readFile(file, 'utf8'), { filename: name });
}
const html = await readFile(path.join(root, 'index.html'), 'utf8');
for (const [, reference] of html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css|svg|png|ico|webmanifest)(?:\?[^"]*)?)"/g)) await access(path.join(root, reference.split('?')[0]));

const context = vm.createContext({ window: {} });
for (const name of ['problems.js', 'judge-cases.js', 'feedback.js', 'engine-manifest.js']) {
  new vm.Script(await readFile(path.join(root, name), 'utf8'), { filename: name }).runInContext(context);
}
const { PROBLEM_SET: set, JUDGE_CASES: judge, Feedback, ENGINE_MANIFEST: engines } = context.window;
assert.equal(set.version, judge.version, 'problems.js and judge-cases.js are from different builds');
let total = 0;
for (const language of set.languages) for (const course of set.courses) {
  const list = set.problems.filter(p => p.language === language.id && p.course === course.id);
  assert.equal(list.length, 20, `${language.id} ${course.id} should have 20 problems`);
  assert.equal(list.reduce((sum, p) => sum + p.points, 0), 100, `${language.id} ${course.id} points`);
}
for (const p of set.problems) {
  const cases = judge.cases[p.slug];
  assert(cases && cases.length >= 6, `${p.id}: too few test cases`);
  for (const key of ['title', 'goal', 'solution']) assert(p[key], `${p.id}: missing ${key}`);
  for (const key of ['description', 'input', 'output', 'constraints', 'hints', 'approach']) assert(p[key].length && p[key].every(Boolean), `${p.id}: empty ${key}`);
  p.samples.forEach((s, i) => {
    assert.equal(s.input + '\n', cases[i].input, `${p.id}: sample ${i + 1} input differs from test`);
    assert(Feedback.compareOutput(s.output, cases[i].output, cases[i].mode), `${p.id}: sample ${i + 1} output differs from test`);
  });
  total += cases.length;
}
for (const info of Object.values(engines)) for (const file of Object.values(info.files)) {
  const { size } = await stat(path.join(root, info.dir, file.file));
  assert.equal(size, file.size, `${file.file}: size differs from engine-manifest.js`);
}
// Legacy bundles keep the site working when index.html is opened directly from disk.
for (const name of ['python-runtime.js', 'cpp-runtime.js', 'cpp-runtime.LICENSE.txt', 'python-runtime.LICENSE.txt']) await access(path.join(root, name));
const manifest = JSON.parse(await readFile(path.join(root, 'site.webmanifest'), 'utf8'));
for (const icon of manifest.icons) await access(path.join(root, icon.src));
console.log(`Checked ${files.length} assets, ${set.problems.length} problems (${set.problems.length / 2} per language) and ${total / 2} test cases per language.`);
