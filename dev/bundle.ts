import { join } from 'node:path';
import { build } from 'esbuild';

/** 把源码里的几个入口打成一个给浏览器用的脚本。 */
export async function bundle(...entries: string[]) {
	const root = join(import.meta.dirname, '..');
	const { outputFiles } = await build({
		stdin: {
			contents: entries.map((entry) => `export * from ${JSON.stringify(entry)}`).join(';'),
			loader: 'ts',
			resolveDir: root,
		},
		bundle: true,
		minify: true,
		format: 'esm',
		target: 'es2024',
		platform: 'browser',
		write: false,
	});
	return outputFiles[0]?.text ?? '';
}
