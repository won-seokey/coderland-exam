// Declarative input formats. One format drives the rendered test input, the
// constraint text shown to students, and validation of every test case, so the
// three can never disagree.

export const int = (name, lo, hi, label) => ({ kind: 'int', name, lo, hi, label });
export const ints = (name, count, lo, hi, label) => ({ kind: 'ints', name, count, lo, hi, label });
export const word = (name, lo, hi, label, chars = 'abcdefghijklmnopqrstuvwxyz', charsText = '영문 소문자') => ({ kind: 'word', name, lo, hi, label, chars, charsText });
// A line of text checked by a regular expression; its constraint is written by hand.
export const text = (name, pattern) => ({ kind: 'text', name, pattern });
// `count` lines, each holding `items` (int/word) separated by spaces.
export const rows = (name, count, items) => ({ kind: 'rows', name, count, items });
// `count` lines of numbers: each line has `width` numbers.
export const grid = (name, count, width, chars, label) => ({ kind: 'grid', name, count, width, chars, label });
// `count` lines of `width` integers each.
export const matrix = (name, count, width, lo, hi, label) => ({ kind: 'matrix', name, count, width, lo, hi, label });

// 받침이 있으면 '이에요', 없으면 '예요'.
const ieyo = word => { const code = word.charCodeAt(word.length - 1) - 0xac00; return code >= 0 && code <= 11171 && code % 28 ? '이에요' : '예요'; };
const fmt = n => (Math.abs(n) >= 10000 ? n.toLocaleString('en-US') : String(n));
const size = (count, v) => (typeof count === 'number' ? count : v[count]);

export function render(spec, v) {
  const out = [];
  for (const line of spec) {
    if (!Array.isArray(line)) {
      if (line.kind === 'rows') for (const row of v[line.name]) out.push(line.items.map(item => String(row[item.name])).join(' '));
      if (line.kind === 'grid') for (const row of v[line.name]) out.push(row);
      if (line.kind === 'matrix') for (const row of v[line.name]) out.push(row.join(' '));
      continue;
    }
    out.push(line.map(item => (item.kind === 'ints' ? v[item.name].join(' ') : String(v[item.name]))).join(' '));
  }
  return out.join('\n') + '\n';
}

function checkItem(item, value, where) {
  const fail = message => { throw new Error(`${where} ${item.name}: ${message} (${JSON.stringify(value)})`); };
  if (item.kind === 'int') {
    if (!Number.isInteger(value) || value < item.lo || value > item.hi) fail(`not an int in [${item.lo}, ${item.hi}]`);
  } else if (item.kind === 'word') {
    if (typeof value !== 'string' || value.length < item.lo || value.length > item.hi || [...value].some(c => !item.chars.includes(c))) fail('bad word');
  } else if (item.kind === 'text') {
    if (typeof value !== 'string' || !item.pattern.test(value)) fail('text does not match pattern');
  }
}

export function validate(spec, v, where) {
  for (const line of spec) {
    const items = Array.isArray(line) ? line : [line];
    for (const item of items) {
      const value = v[item.name];
      if (item.kind === 'ints') {
        if (!Array.isArray(value) || value.length !== size(item.count, v)) throw new Error(`${where} ${item.name}: length must be ${size(item.count, v)}`);
        value.forEach(x => checkItem({ ...item, kind: 'int' }, x, where));
      } else if (item.kind === 'rows') {
        if (!Array.isArray(value) || value.length !== size(item.count, v)) throw new Error(`${where} ${item.name}: needs ${size(item.count, v)} rows`);
        for (const row of value) for (const inner of item.items) {
          if (inner.kind === 'ints') throw new Error('ints inside rows is not supported');
          checkItem(inner, row[inner.name], where);
        }
      } else if (item.kind === 'matrix') {
        if (!Array.isArray(value) || value.length !== size(item.count, v)) throw new Error(`${where} ${item.name}: needs ${size(item.count, v)} rows`);
        for (const row of value) {
          if (row.length !== size(item.width, v)) throw new Error(`${where} ${item.name}: bad row width`);
          row.forEach(x => checkItem({ ...item, kind: 'int' }, x, where));
        }
      } else if (item.kind === 'grid') {
        if (!Array.isArray(value) || value.length !== size(item.count, v)) throw new Error(`${where} ${item.name}: needs ${size(item.count, v)} rows`);
        for (const row of value) if (row.length !== size(item.width, v) || [...row].some(c => !item.chars.includes(c))) throw new Error(`${where} ${item.name}: bad grid row ${row}`);
      } else checkItem(item, value, where);
    }
  }
}

// Constraint sentences generated from the format.
export function constraints(spec) {
  const result = [];
  const flat = [];
  for (const line of spec) for (const item of Array.isArray(line) ? line : [line]) {
    if (item.kind === 'rows') flat.push(...item.items); else flat.push(item);
  }
  const plain = flat.filter(item => item.kind === 'int' && !item.label);
  const groups = [];
  for (const item of plain) {
    const group = groups.find(g => g.lo === item.lo && g.hi === item.hi);
    if (group) group.names.push(item.name); else groups.push({ lo: item.lo, hi: item.hi, names: [item.name] });
  }
  for (const g of groups) result.push(`${fmt(g.lo)} ≤ ${g.names.join(', ')} ≤ ${fmt(g.hi)}`);
  for (const item of flat) {
    if (item.kind === 'int' && item.label) result.push(`${item.label} ${fmt(item.lo)} 이상 ${fmt(item.hi)} 이하의 정수예요.`);
    if (item.kind === 'ints') result.push(`${item.label} 모두 ${fmt(item.lo)} 이상 ${fmt(item.hi)} 이하의 정수예요.`);
    if (item.kind === 'word') result.push(item.lo === item.hi ? `${item.label} ${item.charsText} ${item.lo}글자예요.` : `${item.label} 길이 ${item.lo}~${item.hi}의 ${item.charsText}${ieyo(item.charsText)}.`);
    if (item.kind === 'grid' && item.label) result.push(item.label);
    if (item.kind === 'matrix') result.push(`${item.label} 모두 ${fmt(item.lo)} 이상 ${fmt(item.hi)} 이하의 정수예요.`);
  }
  return result;
}

// Deterministic random source so the generated tests never change between builds.
export function random(seedText) {
  let seed = 2166136261;
  for (const ch of seedText) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
  const next = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const R = {
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: list => list[Math.floor(next() * list.length)],
    list: (n, make) => Array.from({ length: n }, (_, i) => make(i)),
    ints: (n, lo, hi) => Array.from({ length: n }, () => R.int(lo, hi)),
    word: (lo, hi, chars = 'abcdefghijklmnopqrstuvwxyz') => Array.from({ length: R.int(lo, hi) }, () => R.pick(chars)).join(''),
    shuffle: list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
    chance: p => next() < p,
  };
  return R;
}

// Language-specific text: L('리스트', 'vector')
export const L = (py, cpp) => ({ py, cpp });
export const pick = (value, language) => (value && typeof value === 'object' && !Array.isArray(value) && 'py' in value ? value[language === 'python' ? 'py' : language] : value);
export const lines = (...items) => items.flat().join('\n');
