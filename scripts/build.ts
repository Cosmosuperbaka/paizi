/** 产出发布用的文件：脚本与类型声明由 tsc 写出，样式表原样带上。 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, globSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, transform } from 'esbuild';

const root = join(import.meta.dirname, '..');
const dist = join(root, 'dist');

rmSync(dist, { recursive: true, force: true });
execFileSync(
	process.execPath,
	[join(root, 'node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.build.json')],
	{ stdio: 'inherit' },
);
// tsc 只改脚本里的路径，类型声明仍指着源码的 .ts，有的工具不认。
for (const name of globSync('**/*.d.ts', { cwd: dist })) {
	const file = join(dist, name);
	writeFileSync(
		file,
		readFileSync(file, 'utf8').replace(
			/((?:from |import\()["']\.{1,2}\/[^"']+)\.ts(?=["'])/gu,
			'$1.js',
		),
	);
}
copyFileSync(join(root, 'src/style.css'), join(dist, 'style.css'));
// 没有这份空声明，TypeScript 会说找不到引入的样式表。
writeFileSync(join(dist, 'style.css.d.ts'), 'export {};\n');

// 直接交给浏览器的单文件。只有美式英语版会打入断词表，两版都不再请求其他资源。
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const license = readFileSync(join(root, 'LICENSE'), 'utf8').trim();
const target = ['chrome112', 'firefox125', 'safari17'];
const { code: css } = await transform(readFileSync(join(dist, 'style.css'), 'utf8'), {
	loader: 'css',
	target,
	minify: true,
});
for (const english of [false, true]) {
	const data = english
		? `import { createHyphenator } from './src/hyphenate.ts';
		   import { enUS } from './src/hyphens/en-us.ts';`
		: '';
	await build({
		stdin: {
			contents: `import { install } from './scripts/browser.ts';
				${data}
				install(${JSON.stringify(version)}, ${JSON.stringify(css)}${english ? ', createHyphenator(enUS)' : ''});`,
			resolveDir: root,
		},
		bundle: true,
		platform: 'browser',
		format: 'iife',
		target,
		charset: 'utf8',
		minify: true,
		legalComments: 'inline',
		banner: { js: `/*! paizi ${version}\n${license}\n*/` },
		outfile: join(dist, english ? 'paizi.en-us.min.js' : 'paizi.min.js'),
	});
}
