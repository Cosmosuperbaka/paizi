/** 产出发布用的文件：脚本与类型声明由 tsc 写出，样式表原样带上。 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, globSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
