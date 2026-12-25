/**
 * 按使用者的样子检查要发布的包：打包、解到一个空项目里，两种模块解析方式各做一次类型检查，
 * 首页的示例也一起过，再在 Node 里实际跑一段。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const home = mkdtempSync(join(tmpdir(), 'paizi-'));
const node = (...args: string[]) =>
	execFileSync(process.execPath, args, { cwd: home, encoding: 'utf8' });
try {
	node(join(root, 'scripts/build.ts'));
	// 各版 npm 给的外层不一样，有的是数组，有的按包名分。
	const [packed] = Object.values<{ filename: string; size: number; files: { path: string }[] }>(
		JSON.parse(
			execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', home], {
				cwd: root,
				encoding: 'utf8',
				shell: process.platform === 'win32',
			}),
		),
	);
	assert(packed, 'npm pack 没有给出结果');
	const target = join(home, 'node_modules/paizi');
	mkdirSync(target, { recursive: true });
	execFileSync(
		'tar',
		['-xzf', packed.filename, '-C', 'node_modules/paizi', '--strip-components=1'],
		{
			cwd: home,
		},
	);
	const { exports: entries } = JSON.parse(readFileSync(join(target, 'package.json'), 'utf8'));
	for (const path of Object.values<string | Record<string, string>>(entries).flatMap((entry) =>
		typeof entry === 'string' ? entry : Object.values(entry),
	))
		assert(existsSync(join(target, path)), `包里缺 ${path}`);
	const names = packed.files.map(({ path }) => path);
	assert(
		!names.some((name) => /\.test\.|fixtures|^dev|^demo/u.test(name)),
		'带进了测试或开发用的文件',
	);

	assert.match(
		readFileSync(join(target, 'dist/hyphens/en-us.js'), 'utf8'),
		/Copyright \(C\).+Gerard D\.C\. Kuiken/u,
		'断词表的版权声明没有带进包里',
	);

	writeFileSync(join(home, 'package.json'), '{ "type": "module" }\n');
	writeFileSync(
		join(home, 'use.ts'),
		`import { createHyphenator, explain, type Plan, typeset } from 'paizi';
import { createTypesetter, type Typesetter } from 'paizi/dom';
import { enUS } from 'paizi/hyphens/en-us';
import { PAUSE } from 'paizi/punctuation';

const font = { id: '等宽', measure: (text: string, size: number) => [...text].length * size };
const plan: Plan = typeset([{ kind: 'text', text: '傍晚的风从江面上吹过来，带着潮气。', size: 10, font }], {
	widths: 80,
	hyphenate: createHyphenator(enUS),
});
console.log(plan.lines.length, PAUSE.length, explain(plan).split('\\n').length);
// 服务端渲染时，模块会先在没有页面的地方跑一遍。
export const typesetter: Typesetter = createTypesetter({ mode: 'justify' });
`,
	);
	// 首页的示例要能照抄：头一段单独用，第二段是拿来换掉它最后一行的。
	const [basic, hyphenated] = Array.from(
		readFileSync(join(target, 'README.md'), 'utf8').matchAll(/^```js\n(.+?)^```$/gmsu),
		([, code]) => code,
	);
	assert(basic && hyphenated, '首页里没有找到示例代码');
	writeFileSync(join(home, 'basic.ts'), basic);
	writeFileSync(
		join(home, 'hyphenated.ts'),
		basic.replace(/.+\n$/u, () => hyphenated),
	);
	const tsc = join(root, 'node_modules/typescript/bin/tsc');
	for (const module of [
		['--module', 'nodenext', '--moduleResolution', 'nodenext'],
		['--module', 'esnext', '--moduleResolution', 'bundler'],
	])
		node(
			tsc,
			...module,
			'--strict',
			'--noEmit',
			'--target',
			'es2024',
			'--lib',
			'es2024,dom,dom.iterable',
			'use.ts',
			'basic.ts',
			'hyphenated.ts',
		);
	assert.equal(node('use.ts').trim(), '2 4 2');
	console.log(
		`包没问题：${packed.filename}，${names.length} 个文件，${(packed.size / 1024).toFixed(1)} KB`,
	);
} finally {
	rmSync(home, { recursive: true, force: true });
}
