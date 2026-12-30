/** 在不同域名上提供网页和静态文件。拦截全部请求，测试时不依赖 CDN 或网络。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { install } from '../scripts/browser.ts';
import { inBrowsers } from './stage.ts';

declare global {
	interface Window {
		Paizi: NonNullable<ReturnType<typeof install>>;
	}
}

const dist = (file: string) => readFileSync(new URL(`../dist/${file}`, import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const cdn = `https://cdn.example/paizi@${version}/dist/`;
const script = (attributes: string, file = 'paizi.min.js') =>
	`<script ${attributes} src="${cdn}${file}"></script>`;
const sample = '傍晚的风从江面吹来，带着一点凉意。我们沿着河堤慢慢走回去，桥上已经亮起了第一盏灯。';
const content = `<nav><p>菜单里的文字</p></nav>
<main class="entry-content">
<p id="one"><a href="#two">河岸</a>${sample}</p>
<div data-paizi-ignore=""><p>${sample}</p></div>
<p data-paizi-ignore="">${sample}</p>
<div contenteditable=""><p>${sample}</p></div>
<header><p>${sample}</p></header><footer><p>${sample}</p></footer>
<aside><p>${sample}</p></aside><div class="not-prose"><p>${sample}</p></div>
<p class="paizi-ignore">${sample}</p>
<form><p>${sample}</p></form></main>
<section class="wp-block-post-content"><p id="two">${sample}</p></section>
<div class="markdown-body"><p id="markdown">${sample}</p></div>
<div class="gh-content"><p id="blog">${sample}</p></div>
<p class="paizi-content">${sample}</p><p>不属于正文的段落</p>
<article><p lang="en">A remarkable demonstration of international typography and the representation of extraordinary circumstances.</p></article>`;
const requested = process.argv.slice(2);
await inBrowsers(
	requested.length ? requested : ['chrome', 'firefox', 'webkit'],
	async (tab, name) => {
		let html = '';
		const errors: string[] = [];
		tab.on('pageerror', (error) => errors.push(error.message));
		await tab.route('**/*', async (route) => {
			const url = route.request().url();
			if (url === 'https://site.example/')
				return route.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
			for (const file of ['paizi.min.js', 'paizi.en-us.min.js', 'style.css'])
				if (url === cdn + file)
					return route.fulfill({
						body: dist(file),
						contentType: file.endsWith('.css') ? 'text/css' : 'text/javascript',
					});
			errors.push(url);
			await route.abort();
		});
		const open = async (head: string) => {
			html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><link rel="icon" href="data:,">
<style nonce="test">body{font:18px/2 serif;width:286px}p{text-align:justify}</style>${head}</head><body>${content}</body></html>`;
			await tab.goto('https://site.example/');
		};
		const active = (selector: string) =>
			tab.waitForSelector(`${selector}[data-pz=set]`, { timeout: 5000 });
		const styles = () => tab.locator('style[data-paizi-style]').count();
		const stop = () => tab.evaluate(() => window.Paizi.stop());
		await open(script('defer') + script('defer data-paizi="#two"'));
		await active('#one');
		await active('#two');
		assert.equal(await tab.evaluate(() => window.Paizi.version), version);
		await active('#markdown');
		await active('#blog');
		await active('article p');
		await active('p.paizi-content');
		assert.equal(await tab.locator('[data-pz=set]').count(), 6);
		assert.equal(await styles(), 1);
		const link = await tab.locator('#one a').elementHandle();
		assert.ok(link);
		await tab.evaluate(() => {
			const route = document.createElement('section');
			route.className = 'vp-doc';
			const p = document.createElement('p');
			p.textContent = document.getElementById('two')?.textContent ?? '';
			p.id = 'new';
			route.append(p);
			document.body.append(route);
		});
		await active('#new');
		await tab.evaluate(() => {
			const box = document.querySelector('.vp-doc');
			if (box) document.querySelector('aside')?.append(box);
		});
		await tab.waitForSelector('#new:not([data-pz])', { timeout: 5000 });
		await tab.evaluate(() => {
			const box = document.querySelector('.vp-doc');
			if (box) document.body.append(box);
		});
		await active('#new');
		await tab.setViewportSize({ width: 390, height: 800 });
		await tab.evaluate(() => {
			document.body.style.width = '245px';
		});
		await tab.waitForFunction(() => {
			const p = document.getElementById('one');
			return p && window.Paizi.inspect(p)?.plan?.lines[0]?.available === 245;
		});
		await tab.evaluate(() => {
			document.getElementById('new')?.parentElement?.remove();
			window.Paizi.stop();
			window.Paizi.stop();
		});
		assert.equal(await styles(), 0);
		assert.equal(await link.evaluate((a) => a === document.querySelector('#one a')), true);
		assert.equal(await tab.locator('body').innerHTML(), content);

		// 严格的样式策略允许同一个随机数。文档里只需要这一个脚本。
		await open(
			`<meta http-equiv="Content-Security-Policy" content="style-src 'nonce-test'">` +
				script(
					'nonce="test" data-paizi="article p" data-paizi-terms="River API、测试"',
					'paizi.en-us.min.js',
				),
		);
		await active('article p');
		assert.equal(
			await tab.locator('style[data-paizi-style]').evaluate((s) => (s as HTMLStyleElement).nonce),
			'test',
		);
		assert.equal(await tab.locator('#one[data-pz]').count(), 0);
		await stop();
		await open(
			`<link rel="stylesheet" href="${cdn}style.css">` +
				script('defer data-paizi-manual data-paizi-css="external"'),
		);
		assert.equal(await tab.locator('[data-pz]').count(), 0);
		await tab.evaluate(() => window.Paizi.start('#one, #two', { terms: ['河岸'] }));
		await active('#one');
		await active('#two');
		assert.equal(await styles(), 0);
		await tab.evaluate(() =>
			window.Paizi.start('article p', { parameters: { latin: { riverShift: 0 } } }),
		);
		await active('article p');
		assert.equal(await tab.locator('#one[data-pz]').count(), 0);
		await stop();
		await open(`${script('')}<script>Paizi.stop()</script>`);
		assert.equal(await tab.locator('[data-pz]').count(), 0);
		assert.equal(await styles(), 0);
		await open(script('data-paizi="p, ["'));
		assert.equal(await tab.locator('[data-pz]').count(), 0);
		assert.equal(await styles(), 0);
		assert.deepEqual(errors, []);
		console.log(`${name}：跨域脚本、两种主题、重复加载、样式策略、动态正文和停止还原通过`);
	},
);
