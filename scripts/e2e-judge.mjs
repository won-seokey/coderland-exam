// End-to-end check of the in-browser judge: every reference solution must be
// accepted by the real Python/C++ engines, and common student mistakes must be
// rejected. Requires a local Chrome; `npm run e2e` installs playwright-core without saving it.
//   npm run dev   (in another terminal)
//   npm run e2e
import { chromium } from 'playwright-core';

const url = process.env.SITE_URL || 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
const page = await browser.newPage();
page.on('pageerror', error => console.log('page error:', error.message));
await page.goto(url);
await page.waitForFunction(() => window.__appReady);

const report = await page.evaluate(async () => {
  const failures = [], timing = {};
  const run = (language, code, cases) => window.Engines.get(language).run({ code, cases }).promise;
  await Promise.all(['python', 'cpp'].map(async language => {
    const started = performance.now();
    await window.Engines.get(language).preload();
    timing[language + ' ready ms'] = Math.round(performance.now() - started);
    const t = performance.now();
    for (const p of window.PROBLEM_SET.problems.filter(x => x.language === language)) {
      const result = await run(language, p.solution, window.JUDGE_CASES.cases[p.slug]);
      if (result.status !== 'AC') failures.push(`${p.id} reference solution: ${result.status} ${result.passed}/${result.total} ${result.error || ''}`);
    }
    timing[language + ' 60 problems ms'] = Math.round(performance.now() - t);
  }));
  // Student-style variants that must be ACCEPTED.
  const cases = slug => window.JUDGE_CASES.cases[slug];
  const accepted = [
    ['python', 'b02', 'a = int(input("첫 번째 수: "))\nb = int(input("두 번째 수: "))\nprint(a + b)'],
    ['python', 'b02', 'import sys\nnums = sys.stdin.read().split()\nprint(int(nums[0]) + int(nums[1]))'],
    ['python', 'b04', 'n = int(input())\nk = int(input())\nprint(n // k)\nprint(n % k)'],
    ['python', 'b09', 'a=int(input());b=int(input());c=int(input())\nprint(a+b+c, int((a+b+c)/3), sep="\\n")'],
    ['python', 'i04', 'n = int(input())\nfor i in range(1, 10):\n    print(f"{n} * {i} = {n*i}")'],
    ['python', 'i15', 'input()\nprint(" ".join(reversed(input().split())))'],
    ['python', 'a02', 'n = int(input())\nfor i in range(1, n + 1):\n    print(" " * (n - i) + "*" * (2 * i - 1) + " " * (n - i))'],
    ['python', 'i11', 'n = int(input())\nprint(sum(map(int, input().split())))\nexit()'],
    ['cpp', 'b02', '#include <bits/stdc++.h>\nusing namespace std;\nint main(){long long a,b;scanf("%lld %lld",&a,&b);printf("%lld\\n",a+b);}'],
    ['cpp', 'i08', '#include <iostream>\nusing namespace std;\nint main(){int n;cin>>n;for(int i=1;i<=n;i++)if(n%i==0)cout<<i<<"\\n";}'],
  ];
  for (const [language, slug, code] of accepted) {
    const r = await run(language, code, cases(slug));
    if (r.status !== 'AC') failures.push(`variant should pass (${language} ${slug}): ${r.status} ${r.error || ''}\n${code}`);
  }
  // Wrong programs that must be REJECTED with the expected verdict.
  const rejected = [
    ['python', 'b12', 's = int(input())\nprint("합격" if s > 60 else "불합격")', 'WA'],
    ['python', 'b09', 'a=int(input());b=int(input());c=int(input())\nprint(a+b+c)\nprint((a+b+c)/3)', 'WA'],
    ['python', 'i09', 'n = int(input())\nr = 0\nfor i in range(1, n + 1):\n    r *= i\nprint(r)', 'WA'],
    ['python', 'i12', 'input()\nnums = list(map(int, input().split()))\nbig = 0\nfor x in nums:\n    big = max(big, x)\nprint(big, min(nums))', 'WA'],
    ['python', 'i11', 'n = int(input())\nprint(int(input()))', 'RE'],
    ['python', 'i01', 'n = int(input())\nwhile True:\n    pass', 'TLE'],
    ['python', 'b01', 'print("Hello, " + input() + "!"', 'CE'],
    ['python', 'a02', 'n = int(input())\nfor i in range(1, n + 1):\n    print("*" * (2 * i - 1))', 'WA'],
    ['cpp', 'b02', '#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a-b;}', 'WA'],
    ['cpp', 'b02', 'int main(){ return 0 }', 'CE'],
  ];
  for (const [language, slug, code, want] of rejected) {
    const r = await run(language, code, cases(slug));
    if (r.status !== want) failures.push(`variant should be ${want} (${language} ${slug}) but was ${r.status}\n${code}`);
  }
  return { failures, timing };
});
await browser.close();
console.log(report.timing);
if (report.failures.length) { console.log(report.failures.join('\n\n')); process.exit(1); }
console.log('All reference solutions accepted by the browser engines; student-style variants judged as expected.');
