/** 演示页：默认写到 demo/dist，带 --serve 就起在本机，改了源码刷新即可。 */
import { join } from 'node:path';
import { type BuildOptions, build, context } from 'esbuild';

const root = join(import.meta.dirname, '..', 'demo');
const options: BuildOptions = {
	entryPoints: [join(root, 'index.html'), join(root, 'main.ts'), join(root, 'main.css')],
	outdir: join(root, 'dist'),
	bundle: true,
	minify: true,
	format: 'esm',
	target: 'es2024',
	loader: { '.html': 'copy', '.woff2': 'file' },
	logLevel: 'info',
};
if (process.argv.includes('--serve')) {
	const server = await context(options);
	const { port } = await server.serve({ host: '127.0.0.1', servedir: join(root, 'dist') });
	console.log(`演示页：http://127.0.0.1:${port}/`);
} else await build(options);
