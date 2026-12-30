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
/**
 * 带着系统缩放启动时的参数。窗口要够宽，样文最宽 720。Linux 桌面一放大就不再微调字形，
 * 无界面模式却一直开着，画布和页面量出来的字宽会对不上。
 */
const scaled = (scale: number) =>
	scale === 1
		? []
		: [
				`--force-device-scale-factor=${scale}`,
				'--window-size=1040,1300',
				'--font-render-hinting=none',
			];
const launchers: Record<string, (scale: number) => Promise<Browser>> = {
	chrome: (scale) => chromium.launch({ channel: 'chrome', args: scaled(scale) }),
	chromium: (scale) => chromium.launch({ args: scaled(scale) }),
	firefox: (scale) =>
		firefox.launch({ firefoxUserPrefs: { 'layout.css.devPixelsPerPx': String(scale) } }),
	webkit: (scale) => {
		if (scale !== 1) throw new Error('webkit 没有办法带着系统缩放启动');
		return webkit.launch();
	},
};

/** 样文页的开头：引擎的样式与测试用的字体。 */
export const head = `<meta charset="utf-8"><link rel="icon" href="data:,">
<link rel="stylesheet" href="/style.css"><style>
@font-face{font-family:"Song";src:url(/fonts/song-400.woff2)}
@font-face{font-family:"Song Bold";src:url(/fonts/song-700.woff2);font-weight:700}
@font-face{font-family:"Mono";src:url(/fonts/mono-400.woff2)}
</style>`;

type Send = (type: string, body: string | Buffer) => void;
/**
 * 逐个浏览器打开 page，交给 visit。extra 处理样文自己要的文件，认得就返回 true。
 * 名字后面可以带系统缩放，如 `chrome@1.25`：版面按缩放后的像素算，和测试工具只放大画面不同。
 */
export async function perform(
	names: readonly string[],
	page: string,
	visit: (tab: Page, name: string, origin: string) => Promise<void>,
	extra?: (url: URL, send: Send) => boolean,
) {
	const engine = await bundle('./src/dom/index.ts', './src/index.ts', './src/hyphens/en-us.ts');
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
		await inBrowsers(names, (tab, spec) => visit(tab, spec, origin));
	} finally {
		server.close();
	}
}

/** 离线成品也走同一组浏览器，但不启动服务器。 */
export async function inBrowsers(
	names: readonly string[],
	visit: (tab: Page, name: string) => Promise<void>,
) {
	for (const spec of names) {
		const [name = '', scale = '1'] = spec.split('@');
		const launch = launchers[name];
		if (!launch) throw new Error(`不认识的浏览器：${name}`);
		const browser = await launch(Number(scale));
		try {
			const tab = await browser.newPage({
				viewport: scale === '1' ? { width: 1000, height: 1200 } : null,
			});
			tab.on('pageerror', (error) => console.error(`${spec} 页面报错：`, error.message));
			await visit(tab, spec);
		} finally {
			await browser.close();
		}
	}
}
