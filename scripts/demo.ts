/** 演示页：默认写到 demo/dist，--serve 起在本机，--offline 生成可以直接打开的单文件。 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BuildOptions, build, context } from 'esbuild';

const root = join(import.meta.dirname, '..', 'demo');
const { version } = JSON.parse(readFileSync(join(root, '..', 'package.json'), 'utf8'));
const options: BuildOptions = {
	entryPoints: [join(root, 'index.html'), join(root, 'main.ts'), join(root, 'main.css')],
	outdir: join(root, 'dist'),
	bundle: true,
	minify: true,
	format: 'esm',
	target: 'es2024',
	define: { PAIZI_VERSION: JSON.stringify(version) },
	loader: { '.html': 'copy', '.woff2': 'file' },
	logLevel: 'info',
};
async function offline() {
	const { outputFiles } = await build({
		...options,
		write: false,
		legalComments: 'inline',
		loader: { ...options.loader, '.woff2': 'dataurl' },
	});
	const read = (name: string) => {
		const file = outputFiles.find((file) => file.path === join(root, 'dist', name));
		if (!file) throw new Error(`演示页构建结果里没有 ${name}`);
		return file.text;
	};
	const notices = ['LICENSE', 'dev/fonts/NotoSerif-OFL.txt', 'dev/fonts/CourierPrime-OFL.txt']
		.map((file) => readFileSync(join(root, '..', file), 'utf8'))
		.join('\n\n');
	const html = read('index.html')
		.replace(
			'<link rel="stylesheet" href="main.css" />',
			() => `<style>${read('main.css')}</style>`,
		)
		.replace(
			'<script type="module" src="main.js"></script>',
			() =>
				`<script type="text/plain" id="licenses">${notices}</script>\n<script type="module">${read('main.js')}</script>`,
		);
	if (
		!html.includes('id="licenses"') ||
		!html.includes('data:font/woff2') ||
		!html.includes('Gerard D.C. Kuiken')
	)
		throw new Error('演示页缺少脚本、内嵌字体或版权声明');
	const target = join(root, 'dist', 'paizi.html');
	mkdirSync(join(root, 'dist'), { recursive: true });
	writeFileSync(target, html);
	console.log(`离线演示已生成，直接打开 ${target}`);
}
if (process.argv.includes('--offline')) await offline();
else if (process.argv.includes('--serve')) {
	const server = await context(options);
	const { port } = await server.serve({ host: '127.0.0.1', servedir: join(root, 'dist') });
	console.log(`演示页：http://127.0.0.1:${port}/`);
} else await build(options);
