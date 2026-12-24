/**
 * 真实浏览器里的核对共用的部分：把一页样文连同引擎、样式和字体起在本机端口上，再逐个浏览器打开。
 * chrome 用机器上装好的；其余先跑一次 `pnpm exec playwright install chromium firefox webkit`。
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';
import { type Browser, chromium, firefox, type Page, webkit } from 'playwright';
import { bundle } from './bundle.ts';

const root = join(import.meta.dirname, '..');
const launchers: Record<string, () => Promise<Browser>> = {
	chrome: () => chromium.launch({ channel: 'chrome' }),
	chromium: () => chromium.launch(),
	firefox: () => firefox.launch(),
	webkit: () => webkit.launch(),
};

/** 样文页的开头：引擎的样式与测试用的字体。 */
export const head = `<meta charset="utf-8"><link rel="icon" href="data:,">
<link rel="stylesheet" href="/style.css"><style>
@font-face{font-family:"Song";src:url(/fonts/song-400.woff2)}
@font-face{font-family:"Song Bold";src:url(/fonts/song-700.woff2);font-weight:700}
@font-face{font-family:"Mono";src:url(/fonts/mono-400.woff2)}
</style>`;

type Send = (type: string, body: string | Buffer) => void;
/** 逐个浏览器打开 page，交给 visit。extra 处理样文自己要的文件，认得就返回 true。 */
export async function perform(
	names: readonly string[],
	page: string,
	visit: (tab: Page, name: string, origin: string) => Promise<void>,
	extra?: (url: URL, send: Send) => boolean,
) {
	const engine = await bundle('./src/dom/index.ts', './src/index.ts');
	const server = createServer((request, response) => {
		const url = new URL(request.url ?? '/', 'http://localhost'),
			path = url.pathname;
		const send: Send = (type, body) => {
			response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
			response.end(body);
		};
		if (path === '/') send('text/html; charset=utf-8', page);
		else if (path === '/engine.js') send('text/javascript', engine);
		else if (path === '/style.css') send('text/css', readFileSync(join(root, 'src/style.css')));
		else if (path.startsWith('/fonts/'))
			send('font/woff2', readFileSync(join(root, 'dev/fonts', basename(path))));
		else if (!extra?.(url, send)) {
			response.writeHead(404);
			response.end();
		}
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const address = server.address();
	const origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
	try {
		for (const name of names) {
			const launch = launchers[name];
			if (!launch) throw new Error(`不认识的浏览器：${name}`);
			const browser = await launch();
			try {
				const tab = await browser.newPage({ viewport: { width: 1000, height: 1200 } });
				tab.on('pageerror', (error) => console.error(`${name} 页面报错：`, error.message));
				await visit(tab, name, origin);
			} finally {
				await browser.close();
			}
		}
	} finally {
		server.close();
	}
}
