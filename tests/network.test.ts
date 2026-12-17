import { expect, test } from 'vitest';
import { extractCapabilities } from '../src/capabilities/index.ts';
import { parseFile } from '../src/parse/index.ts';

const calls = (code: string, file = 'a.js') =>
  extractCapabilities(parseFile(file, code))
    .filter((c) => /^(network|unparseable)$/.test(c.type) && !/^(url-literal|import)$/.test(c.api))
    .map((c) => [c.api, c.target]);
const literals = (code: string) =>
  extractCapabilities(parseFile('a.js', code))
    .filter((c) => c.api === 'url-literal')
    .map((c) => c.target);

test.each<[string, string, string | null]>([
  ['fetch("https://a.com/x")', 'fetch', 'a.com'],
  ['globalThis["fet" + "ch"]("https://a.com")', 'fetch', 'a.com'],
  ['fetch(new URL("https://a.com/x"))', 'fetch', 'a.com'],
  ['fetch("/api")', 'fetch', '(relative)'],
  ['fetch(`https://a.com/${x}`)', 'fetch', 'a.com'],
  ['fetch(`https://a.com${x}`)', 'fetch', null],
  ['fetch(url)', 'fetch', null],
  ['const u = "https://a." + "com"; fetch(u)', 'fetch', 'a.com'],
  ['let u = "https://a.com"; u = x; fetch(u)', 'fetch', null],
  ['new WebSocket("wss://a.com")', 'WebSocket', 'a.com'],
  ['new XMLHttpRequest()', 'XMLHttpRequest', null],
  ['require("ht" + "tps").get("https://a.com")', 'https.get', 'a.com'],
  ['const h = require("node:http"); h.request({ hostname: "a.com" })', 'http.request', 'a.com'],
  ['const { get: g } = require("https"); g("https://a.com")', 'https.get', 'a.com'],
  ['import { get as g } from "https"; g("https://a.com")', 'https.get', 'a.com'],
  ['import * as h from "https"; h.get("https://a.com")', 'https.get', 'a.com'],
  [
    'const h = __toESM(require("https")); (0, h.default.get)("https://a.com")',
    'https.get',
    'a.com',
  ],
  ['require("net").connect(80, "a.com")', 'net.connect', 'a.com'],
  ['require("dns").promises.resolveTxt("a.com")', 'dns.promises.resolveTxt', 'a.com'],
])('%s', (code, api, target) => {
  expect(calls(code)).toEqual([[api, target]]);
});

test.each([
  'function f(fetch) { fetch("x") }',
  'cache.get("a"); http.get("a")',
  // Minifiers reuse short names: `e` is https only in the first function.
  '(function () { var e = require("https") })(); (function (e) { e.get("a") })()',
  '// fetch("https://a.com")',
])('not a network call: %s', (code) => expect(calls(code)).toEqual([]));

test('literal hosts', () => {
  expect(literals('x = "see https://a.com/b and http://c.org"')).toEqual(['a.com', 'c.org']);
  expect(literals('x = "https://ev" + "il.com/x"')).toEqual(['evil.com']);
  expect(literals('x = ["10.0.0.1:80", "1.2.3", "999.1.1.1"]')).toEqual(['10.0.0.1']);
});

test('TypeScript and line numbers', () => {
  const [found] = extractCapabilities(
    parseFile('a.ts', 'type A = string;\nfetch("https://a.com" as A);'),
  );
  expect(found).toMatchObject({ api: 'fetch', target: 'a.com', line: 2 });
});

test('code that cannot be analyzed is reported, not skipped', () => {
  expect(calls('const a = ;')).toEqual([['parse-error', 'a.js']]);
  expect(calls('return 1')).toEqual([]);
});

test('long concatenations are folded', () => {
  const code = `fetch("https://a.com/"${' + "x"'.repeat(1000)})`;
  expect(calls(code)).toEqual([['fetch', 'a.com']]);
});

test('a file that breaks the analysis is reported, not skipped', () => {
  // Real stack overflows depend on the platform, so the failure is injected.
  const program = {
    get sourceType() {
      throw new RangeError('Maximum call stack size exceeded');
    },
  };
  const found = extractCapabilities({ ...parseFile('a.js', ''), program: program as never });
  expect(found.map((c) => [c.api, c.target])).toEqual([['parse-error', 'a.js']]);
});
