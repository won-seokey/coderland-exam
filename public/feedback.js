/* Output comparison and student-friendly explanations. compareOutput also runs inside the judge workers. */
(() => {
  'use strict';

  // Self-contained: its source is injected into the workers, so it must not use outer variables.
  function compareOutput(actual, expected, mode) {
    const tokens = text => String(text).trim().split(/\s+/u).filter(Boolean);
    if (mode === 'lines') {
      const lines = text => String(text).replace(/\r/g, '').split('\n').map(line => line.replace(/\s+$/u, '')).join('\n').replace(/\n+$/u, '').replace(/^\n+/u, '');
      return lines(actual) === lines(expected);
    }
    const a = tokens(actual), b = tokens(expected);
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      // Decimal answers: 7.5 = 7.50, and 7 = 7.0. Integer answers stay exact.
      if (mode === 'number' && /^-?\d+(\.\d+)?$/.test(a[i]) && /^-?\d+(\.\d+)?$/.test(b[i]) && Math.abs(Number(a[i]) - Number(b[i])) <= 1e-6 * Math.max(1, Math.abs(Number(b[i])))) continue;
      return false;
    }
    return true;
  }

  const tokens = text => String(text ?? '').trim().split(/\s+/u).filter(Boolean);

  // Explain a wrong answer in terms a beginner can act on.
  function diagnose(actual, expected, mode, language) {
    const a = tokens(actual), b = tokens(expected);
    if (!a.length) return language === 'cpp' ? '아무것도 출력되지 않았어요. cout으로 결과를 출력했는지 확인하세요.' : '아무것도 출력되지 않았어요. print()로 결과를 출력했는지 확인하세요.';
    if (mode === 'lines' && a.join(' ') === b.join(' ')) return '값은 맞지만 줄 바꿈이나 앞쪽 공백(들여쓰기) 위치가 달라요. 모양을 예제와 똑같이 맞춰 보세요.';
    if (a.join(' ').toLowerCase() === b.join(' ').toLowerCase()) return '대문자·소문자가 달라요. 출력 설명에 나온 글자를 그대로 출력하세요.';
    if (a.length === b.length && a.every((t, i) => t === b[i] || (/^-?\d+\.0+$/.test(t) && t.replace(/\.0+$/, '') === b[i]))) {
      return language === 'cpp' ? '정수로 출력해야 하는데 소수점이 붙었어요. int 자료형을 사용하세요.' : '정수로 출력해야 하는데 .0이 붙었어요. 나눗셈은 / 대신 //를 쓰거나 int()로 바꿔 보세요.';
    }
    if (a.length > b.length && a.slice(a.length - b.length).join(' ') === b.join(' ')) return '정답 앞에 다른 글자가 더 출력됐어요. 안내 문구나 확인용 출력을 지워 보세요.';
    if (a.length > b.length && a.slice(0, b.length).join(' ') === b.join(' ')) return '정답 뒤에 다른 글자가 더 출력됐어요. 필요한 것만 출력하세요.';
    if (a.length < b.length && b.slice(0, a.length).join(' ') === a.join(' ')) return '출력이 중간에 끝났어요. 반복 횟수나 출력할 항목이 빠지지 않았는지 확인하세요.';
    if (a.length === 1 && b.length === 1 && /[가-힣]/.test(a[0] + b[0])) return '출력한 글자가 달라요. 띄어쓰기와 맞춤법까지 출력 설명과 똑같이 맞춰 보세요.';
    const index = a.findIndex((t, i) => t !== b[i]);
    if (index >= 0 && index < b.length) return `${index + 1}번째 값이 달라요. 정답은 ${b[index]}인데 ${a[index]}를 출력했어요.`;
    return '출력이 정답과 달라요. 입력을 손으로 따라가며 계산해 보세요.';
  }

  const pythonErrors = [
    [/IndentationError|TabError/, '들여쓰기가 맞지 않아요. if·for·while·def 다음 줄은 같은 칸만큼 들여 써야 해요.'],
    [/SyntaxError: .*(never closed|unterminated|EOF)/, '괄호나 따옴표가 닫히지 않았어요. 짝이 맞는지 확인하세요.'],
    [/SyntaxError: expected ':'/, 'if·for·while·def·else 줄 끝에 콜론(:)이 빠졌어요.'],
    [/SyntaxError/, '파이썬 문법에 맞지 않는 곳이 있어요. 오류 줄 번호 근처를 확인하세요.'],
    [/NameError: name '(\w+)' is not defined/, m => `'${m[1]}'라는 이름을 찾을 수 없어요. 철자나 대소문자, 변수를 먼저 만들었는지 확인하세요.`],
    [/ValueError: invalid literal for int\(\) with base 10: '([^']*)'/, m => (/\s/.test(m[1].trim()) ? `한 줄에 있는 여러 값('${m[1]}')을 int()로 한꺼번에 바꾸려 했어요. input().split()으로 나눈 뒤 바꾸세요.` : m[1].trim() === '' ? '빈 줄을 int()로 바꾸려 했어요. 입력이 몇 줄인지 확인하세요.' : `'${m[1]}'은(는) 정수로 바꿀 수 없어요. 입력 형식을 다시 확인하세요.`)],
    [/ValueError: not enough values to unpack/, '한 줄에 있는 값의 개수보다 많은 변수에 나눠 담으려 했어요. 입력 형식을 확인하세요.'],
    [/ValueError: too many values to unpack/, '한 줄에 값이 변수보다 많아요. 입력 형식(한 줄에 몇 개인지)을 확인하세요.'],
    [/EOFError/, '입력이 더 없는데 input()을 또 호출했어요. 입력이 몇 줄인지, 한 줄에 여러 값이 있는지 확인하세요.'],
    [/TypeError: can only concatenate str|TypeError: unsupported operand type\(s\) for [+-]: '(int|str)' and '(str|int)'/, '문자열과 숫자를 바로 더할 수 없어요. int()나 str()로 자료형을 맞추세요.'],
    [/TypeError: '(<|>|<=|>=)' not supported between instances of 'str' and 'int'|between instances of 'int' and 'str'/, '문자열과 숫자를 비교했어요. input()으로 받은 값은 int()로 바꿔야 해요.'],
    [/ZeroDivisionError/, '0으로 나누었어요. 나누는 수가 0이 되는 경우를 확인하세요.'],
    [/IndexError/, '리스트나 문자열의 범위를 벗어난 위치를 사용했어요. 인덱스는 0부터 시작해요.'],
    [/KeyError/, '딕셔너리에 없는 키를 사용했어요. 키가 있는지 먼저 확인하세요.'],
    [/RecursionError/, '함수가 자기 자신을 너무 많이 호출했어요. 멈추는 조건을 확인하세요.'],
    [/AttributeError: '(\w+)' object has no attribute '(\w+)'/, m => `${m[1]} 자료형에는 ${m[2]} 기능이 없어요. 철자나 자료형을 확인하세요.`],
    [/ModuleNotFoundError/, '이 사이트에서는 파이썬 기본 모듈만 사용할 수 있어요.']
  ];
  const cppErrors = [
    [/expected ';'/, '문장 끝에 세미콜론(;)이 빠졌어요.'],
    [/use of undeclared identifier '(cout|cin|endl|string|vector)'/, m => `${m[1]}을(를) 찾을 수 없어요. #include와 using namespace std;를 확인하세요.`],
    [/use of undeclared identifier '(\w+)'/, m => `'${m[1]}'이(가) 선언되지 않았어요. 변수 이름 철자와 선언 위치를 확인하세요.`],
    [/expected '}'|expected '\)'|expected ']'/, '괄호 짝이 맞지 않아요. 여는 괄호와 닫는 괄호를 확인하세요.'],
    [/redefinition of '(\w+)'/, m => `'${m[1]}'을(를) 두 번 선언했어요. 같은 이름의 변수를 다시 만들지 마세요.`],
    [/invalid operands to binary expression/, '이 자료형끼리는 그 연산을 할 수 없어요. 자료형을 확인하세요.'],
    [/no matching function|no viable/, '함수에 전달한 값의 개수나 자료형이 맞지 않아요.'],
    [/undefined symbol: main|undefined reference to `?main/, 'int main() 함수가 없어요.'],
    [/missing terminating/, '따옴표가 닫히지 않았어요.'],
    [/file not found/, '#include 할 수 없는 헤더예요. iostream, string, vector, algorithm 같은 표준 헤더를 사용하세요.']
  ];
  function explainError(text, language) {
    if (!text) return '';
    for (const [pattern, message] of language === 'cpp' ? cppErrors : pythonErrors) {
      const match = text.match(pattern);
      if (match) return typeof message === 'function' ? message(match) : message;
    }
    return '';
  }
  // Clang prints its own command lines and color codes; keep only the diagnostics.
  function cleanCompilerLog(text) {
    return String(text).replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter(line => !/^> |^\s*done\.?$|Untarring|Fetching and compiling|^Error: process exited with code/.test(line)).join('\n').replace(/student\.cc/g, 'main.cpp').trim();
  }

  window.Feedback = Object.freeze({ compareOutput, compareSource: compareOutput.toString(), diagnose, explainError, cleanCompilerLog });
})();
