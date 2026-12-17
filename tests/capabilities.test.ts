import { expect, test } from 'vitest';
import { extractCapabilities, extractPackageCapabilities } from '../src/capabilities/index.ts';
import { parseFile } from '../src/parse/index.ts';
import type { CapabilityType } from '../src/types.ts';

type Expected = [api: string, target: string | null][];

const find = (type: CapabilityType, code: string): Expected =>
  extractCapabilities(parseFile('a.js', code))
    .filter((c) => c.type === type)
    .map((c) => [c.api, c.target]);

const IMPORT: Expected[number] = ['import', 'child_process'];
const random = Array.from({ length: 300 }, (_, i) => ((i * 7919) % 256).toString(16)).join('');

test.each<[CapabilityType, string, Expected]>([
  // filesystem
  [
    'filesystem',
    'const p = require("path"); require("fs").readFileSync(p.join(require("os").homedir(), x))',
    [['fs.readFileSync', '~']],
  ],
  [
    'filesystem',
    'import { readFile } from "fs/promises"; readFile(`${process.env.HOME}/.aws/credentials`)',
    [
      ['fs/promises.readFile', '.aws'],
      ['sensitive-path', '.aws'],
    ],
  ],
  [
    'filesystem',
    '[".npmrc", ".ssh/id_rsa"].forEach((f) => fs.readFileSync(f))',
    [
      ['sensitive-path', '.npmrc'],
      ['sensitive-path', '.ssh'],
    ],
  ],
  ['filesystem', 'require("fs").readFileSync("./data.json"); x = "my.env.js"', []],

  // process
  [
    'process',
    'require("child_process").exec("ls -la")',
    [['child_process.exec', 'ls -la'], IMPORT],
  ],
  [
    'process',
    'const { promisify } = require("util"), run = promisify(require("child_process").execFile); run(x)',
    [IMPORT, ['child_process.execFile', null]],
  ],
  [
    'process',
    'import { spawn as s } from "node:child_process"; s(`git clone ${url}`)',
    [IMPORT, ['child_process.spawn', 'git']],
  ],
  [
    'process',
    'import { createRequire } from "module"; const r = createRequire(x); r("child_process")',
    [IMPORT],
  ],
  ['process', '/a/.exec("b"); db.exec("ls")', []],

  // env
  ['env', 'process.env.NODE_ENV', [['process.env', 'NODE_ENV']]],
  ['env', 'process.env[k]', [['process.env', null]]],
  ['env', 'for (const k in process.env) f(k)', [['process.env', '*']]],
  ['env', 'JSON.stringify(process.env)', [['process.env', '*']]],
  ['env', 'const e = process.env; f(e.A)', [['process.env', 'A']]],
  ['env', 'const e = process.env; f(e)', [['process.env', '*']]],
  [
    'env',
    'const { A, ...rest } = process.env',
    [
      ['process.env', 'A'],
      ['process.env', '*'],
    ],
  ],
  ['env', 'import { env } from "node:process"; env.A', [['process.env', 'A']]],
  ['env', '"A" in process.env', [['process.env', 'A']]],
  ['env', 'typeof process !== "undefined" && process.env && process.env.A', [['process.env', 'A']]],
  ['env', 'function f(process) { return process.env }', []],

  // dynamic-exec
  ['dynamic-exec', '(0, eval)(x)', [['eval', null]]],
  ['dynamic-exec', 'Function("return this")()', [['Function', 'return this']]],
  ['dynamic-exec', 'new Function("a", body)', [['Function', null]]],
  ['dynamic-exec', 'require(x)', [['require', null]]],
  ['dynamic-exec', 'import(x)', [['import()', null]]],
  ['dynamic-exec', 'require("./locale/" + x)', [['require', './locale/*']]],
  [
    'dynamic-exec',
    'require("vm").runInNewContext(x)',
    [
      ['vm.runInNewContext', null],
      ['import', 'vm'],
    ],
  ],
  ['dynamic-exec', 'require("./a"); import("b"); parser.eval(x)', []],

  // obfuscation
  ['obfuscation', `x = "${random}"`, [['hex-blob', expect.any(String) as never]]],
  [
    'obfuscation',
    `x = [${'"a",'.repeat(150)}]; y = [${'1,'.repeat(150)}]`,
    [['string-array', '100+ strings']],
  ],
  ['obfuscation', `x = "${'The quick brown fox jumps over the lazy dog. '.repeat(20)}"`, []],
  ['obfuscation', `x = "${'a'.repeat(500)}"; y = "c2hvcnQ="`, []],
])('%s: %.80s', (type, code, expected) => {
  expect(find(type, code)).toEqual(expected);
});

test('network modules are reported even if the client is chosen at runtime', () => {
  const code = 'const t = s ? require("https") : require("http"); t.request(u)';
  expect(find('network', code)).toEqual([
    ['import', 'https'],
    ['import', 'http'],
  ]);
});

test('lifecycle scripts and binaries', () => {
  const files = Object.entries({
    'package.json': '{\n  "scripts": {\n    "test": "x",\n    "postinstall": "node a.js"\n  }\n}',
    'binding.gyp': '{}',
    'addon.node': '',
    'data.txt': 'text',
    'disguised.png': Buffer.from('7f454c4602', 'hex'),
  }).map(([name, content]) => [name, Buffer.from(content)] as const);
  const found = extractPackageCapabilities(new Map(files));
  expect(found.map((c) => [c.type, c.api, c.target, c.line])).toEqual([
    ['lifecycle', 'postinstall', 'node a.js', 4],
    ['lifecycle', 'install', 'node-gyp rebuild', 1],
    ['binaries', 'native-addon', 'addon.node', 1],
    ['binaries', 'executable', 'disguised.png', 1],
  ]);
  const broken = new Map([['package.json', Buffer.from('{')]]);
  expect(extractPackageCapabilities(broken)[0]?.type).toBe('unparseable');
});
