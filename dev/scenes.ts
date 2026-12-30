/**
 * 在真实浏览器里走一遍页面自己会变的情形：旁边浮动的图片晚到、段内的图片晚到、展开与收起、
 * 改字号、换宽、字体晚到、用到字体的另一份。每一步都核对没有字压在图上、没有行冒出版心，该重排
 * 的重排了，不该动的没动，页面也没有冒出报错，排好以后也不再每帧空转。
 *
 *   node dev/scenes.ts [chrome firefox webkit] [--shot=目录]
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { head, perform } from './stage.ts';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { shot: { type: 'string' } },
});
const browsers = positionals.length ? positionals : ['chrome', 'firefox', 'webkit'];

const story =
	'傍晚的风从江面上吹过来，带着一点潮湿的气味。岸边的灯一盏一盏亮起，远处的货船鸣了一声笛，水鸟扑棱棱地飞过码头，落在系缆的木桩上。The river keeps its own time，谁也催不动它。';
const page = `<!doctype html><html lang="zh-CN"><title>情形</title>${head}<style>
body{margin:0;padding:24px;background:#faf7f0;color:#222}
main{width:560px;font:18px/2 "Song",serif}
p{margin:0 0 1em;text-align:justify;text-indent:2em}
figure{float:right;margin:.4em 0 .4em 1em}
figure img{display:block}
.note{float:right;clear:right;width:180px;margin-right:-220px;font-size:14px;line-height:1.6;text-indent:0;color:#a33}
@font-face{font-family:"Late";src:url(/late.woff2)}
ul{padding:0}
li{text-align:justify;list-style:none}
li::before{content:"一、";color:#a33}
</style><main>
<figure><img src="/slow.svg?w=170&h=200" alt=""></figure>
<p id="first">${story}</p>
<p id="second">${story.slice(0, 60)}</p>
<p id="third">${story}</p>
<p id="noted">${story.slice(0, 40)}<span class="note">旁注写在版心外面，不占正文的宽度，自己照常折行。</span>${story}</p>
<ul><li id="item">${story}</li></ul>
<details><summary>收起来的</summary><p id="folded">${story}</p></details>
<p id="inline">${story.slice(0, 50)}<img src="/slow.svg?w=60&h=18" alt="">${story}</p>
<p id="last">${story}</p>
</main></html>`;

interface Look {
	id: string;
	status: string;
	/** 让开浮动的行。首行缩进、图片到之前浮动自己的边距都不算。 */
	narrow: number;
	covered: boolean;
	outside: boolean;
	/** 和上一次看的时候是同一次排版。 */
	kept: boolean;
}
/** 图片与字体先扣着不给，等页面排好了再放行。 */
let held: (() => void)[] = [];
/** 版面和计算样式对不上、或者排好前后宽度不同的几种地方。排好以后要安静下来，不能每帧重来。 */
const still = `<!doctype html><html lang="zh-CN"><title>安静</title>${head}<style>
*{box-sizing:border-box}
body{margin:0;padding:24px}
main{width:560px;font:17px/2 "Song",serif}
p,li,td{text-align:justify}
ul{padding:0;list-style:none}
li{padding-left:1.1em}
#part{width:61.3%;padding:0 .37em;border:.7px solid}
.wrap{display:flex;flex-wrap:wrap}
.zoom{zoom:1.3}
</style><main>
<p id="plain">${story}</p>
<ul><li id="item">${story}</li></ul>
<p id="part">${story}</p>
<table><tr><td id="cell">${story}</td><td>旁边一格</td></tr></table>
<div class="wrap"><p id="flex">${story}</p></div>
<div class="zoom"><p id="zoomed">${story}</p></div>
<p id="chosen">${story}</p>
<p id="shared">${story}</p>
</main></html>`;
/** 标题和正文各用一个排版器。只有标题跟着换宽重新折行，正文那处看着的整页也变了高矮。 */
const apart = `<!doctype html><html lang="zh-CN"><title>各管各的</title>${head}<style>
body{margin:0;width:800px}
h2{font:30px/1.4 "Song Bold",serif}
p{max-width:400px;font:17px/2 "Song",serif;text-align:justify}
</style>
<h2>傍晚的风从江面上吹过来，岸边的灯一盏一盏亮起，水鸟落在系缆的木桩上</h2>
<p>${story}</p>
<h2>远处的货船鸣了一声笛，谁也催不动它，潮水照自己的时辰涨上来又退下去</h2>
<p>${story}</p>
</html>`;
await perform(browsers, apart, async (tab, name, origin) => {
	await tab.goto(origin);
	// 先用独立的小段落核对真实的伪元素、方向和不可拆内容。排完、撤销，再启动后面的跟踪。
	const edges = await tab.evaluate(async () => {
		const url = '/engine.js';
		const { createTypesetter } = await import(url);
		const scope = document.createElement('section');
		scope.innerHTML = `<style>
section p { width: 6em; text-indent: 0 }
#suffix::after { content: "尾" }
#block::after { content: "尾"; display: block }
</style>
<p id="suffix" data-pz="原属性">甲乙丙丁戊己</p>
<p id="block">甲乙丙丁</p>
<p id="whole"><span style="white-space:nowrap">甲乙丙丁戊己庚</span></p>
<p id="rtl">甲<span dir="rtl">abc</span>乙</p>`;
		document.body.append(scope);
		await document.fonts.ready;
		const engine = createTypesetter(),
			all = [...scope.querySelectorAll('p')],
			saved = scope.innerHTML,
			nodes = all.map((p) => p.firstChild);
		engine.typeset(all);
		const marks = all.map((p) => {
			const info = engine.inspect(p);
			return info?.reason ?? info?.status;
		});
		const suffix = scope.querySelector<HTMLElement>('#suffix') as HTMLElement;
		const fits =
			suffix.scrollWidth <= suffix.clientWidth && engine.inspect(suffix)?.plan?.lines.length === 2;
		engine.reset(all);
		const restored = scope.innerHTML === saved && all.every((p, i) => p.firstChild === nodes[i]);
		// 行内标记会把同一行的局部偏移重新从零算起。错缝后逐宽核对原节点。
		const links = document.createElement('p');
		links.lang = 'en';
		links.style.font = '18px/1.5 monospace';
		links.innerHTML = 'red <a href="#sky">sky red</a> <em>sky</em> '.repeat(10);
		scope.append(links);
		const savedLinks = links.innerHTML,
			children = [...links.querySelectorAll('a,em')].map(
				(label) => [label, label.firstChild] as const,
			);
		let moved = false,
			intact = true;
		for (const width of [9.2, 10, 12, 15, 17.5]) {
			links.style.width = `${width}em`;
			engine.typeset([links]);
			const plan = engine.inspect(links)?.plan;
			moved ||= !!plan?.lines.some((l: { rules: string[] }) => l.rules.includes('错开白缝'));
			intact &&= !!plan && links.scrollWidth <= links.clientWidth + 1;
			engine.suspend([links]);
			intact &&=
				links.innerHTML === savedLinks &&
				children.every(([label, node]) => label.isConnected && node === label.firstChild);
		}
		engine.reset([links]);
		scope.remove();
		return { marks, fits, restored, moved, intact };
	});
	assert.deepEqual(
		edges,
		{
			marks: ['set', 'mismatch', 'narrow', 'direction'],
			fits: true,
			restored: true,
			moved: true,
			intact: true,
		},
		name,
	);
	await tab.evaluate(async () => {
		const errors: string[] = [];
		Object.assign(window, { errors });
		window.addEventListener('error', ({ message }) => errors.push(message));
		const url = '/engine.js';
		const { createTypesetter } = await import(url);
		await document.fonts.ready;
		createTypesetter({ mode: 'balance' }).watch(document.body, 'h2');
		createTypesetter().watch(document.body, 'p');
	});
	for (const width of [650, 500, 380, 700]) {
		await tab.evaluate((width) => {
			document.body.style.width = `${width}px`;
		}, width);
		await tab.mouse.move(4, width / 10);
		await tab.waitForTimeout(150);
	}
	const seen = await tab.evaluate(() => ({
		errors: (window as unknown as { errors: string[] }).errors,
		set: document.querySelectorAll('[data-pz=set]').length,
	}));
	assert.deepEqual(seen, { errors: [], set: 4 }, name);
	console.log(`${name}：两个排版器各管各的，换宽没有报错`);
});

const scaled = browsers.filter((name) => /^chrom\w+$/u.test(name)).map((name) => `${name}@1.1`);
await perform([...browsers, ...scaled], still, async (tab, name, origin) => {
	await tab.goto(origin);
	await tab.evaluate(async () => {
		const url = '/engine.js';
		const { createTypesetter } = await import(url);
		await document.fonts.ready;
		createTypesetter().watch(document, 'p,li,td');
		// 后来的排版器碰上别人接管着的段落。
		createTypesetter().watch(document, '#shared');
	});
	/** 等安静下来，再数四百毫秒里请求了几帧，还有哪些段落没排好。 */
	async function quiet() {
		// WebKit 放开选区以后偶尔不再给帧，不带引擎的页面也这样，鼠标动一下才接着画。
		for (let step = 0; step < 9; step++) {
			await tab.mouse.move(4, 4 + (step % 2));
			await tab.waitForTimeout(100);
		}
		return tab.evaluate(async () => {
			let frames = 0;
			const { requestAnimationFrame: request } = window;
			window.requestAnimationFrame = (run) => {
				frames++;
				return request(run);
			};
			await new Promise((resolve) => setTimeout(resolve, 400));
			window.requestAnimationFrame = request;
			const unset = [...document.querySelectorAll<HTMLElement>('p,li,td[id]')]
				.filter(({ dataset }) => dataset.pz !== 'set')
				.map(({ id }) => id);
			return { frames, unset };
		});
	}
	const first = await quiet();
	// 选着字的那一段要等选区离开，等的时候也不能空转。
	const selectedText = await tab.evaluate(() => {
		const node = document.querySelector('#chosen') as Element;
		document.getSelection()?.selectAllChildren(node);
		(document.querySelector('main') as HTMLElement).style.width = '470px';
		return document.getSelection()?.getRangeAt(0).toString();
	});
	const selected = await quiet();
	assert.ok(selectedText);
	assert.equal(
		await tab.evaluate(() => document.getSelection()?.getRangeAt(0).toString()),
		selectedText,
		name,
	);
	await tab.evaluate(() => document.getSelection()?.removeAllRanges());
	const seen = { first, selected, last: await quiet() };
	const settled = { frames: 0, unset: [] };
	assert.deepEqual(
		seen,
		{ first: settled, selected: { frames: 0, unset: ['chosen'] }, last: settled },
		name,
	);
	console.log(`${name}：排好以后没有空转`);
});

await perform(
	browsers,
	page,
	async (tab, name, origin) => {
		held = [];
		await tab.goto(origin, { waitUntil: 'commit' });
		await tab.waitForSelector('#last');
		await tab.evaluate(async () => {
			const errors: string[] = [];
			window.addEventListener('error', ({ message }) => errors.push(message));
			const url = '/engine.js';
			const { createTypesetter } = await import(url);
			await document.fonts.load('18px "Song"', '风');
			const typesetter = createTypesetter();
			typesetter.watch(document, 'p,li');
			const main = document.querySelector('main') as HTMLElement;
			const float = document.querySelector('figure') as HTMLElement;
			const plans = new Map<Element, unknown>();
			Object.assign(window, {
				errors,
				look: () =>
					[...document.querySelectorAll<HTMLElement>('p,li')].map((element) => {
						const { status, reason, plan } = typesetter.inspect(element) ?? {};
						const kept = plans.get(element) === plan;
						plans.set(element, plan);
						const frame = main.getBoundingClientRect(),
							image = float.getBoundingClientRect(),
							range = document.createRange(),
							walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
						const boxes: DOMRect[] = [];
						while (walker.nextNode()) {
							if (walker.currentNode.parentElement?.closest('.note')) continue;
							range.selectNodeContents(walker.currentNode);
							boxes.push(...range.getClientRects());
						}
						const size = Number.parseFloat(getComputedStyle(element).fontSize);
						return {
							id: element.id,
							status: reason ?? status ?? '没排',
							narrow:
								plan?.lines.filter(
									({ available }: { available: number }) => available < frame.width - size * 4,
								).length ?? 0,
							covered: boxes.some(
								(box) =>
									Math.min(box.right, image.right) - Math.max(box.left, image.left) > 0.6 &&
									Math.min(box.bottom, image.bottom) - Math.max(box.top, image.top) > 0.6,
							),
							// 行尾的标点会往外伸一点。
							outside: boxes.some((box) => box.right > frame.right + size * 0.7),
							kept,
						};
					}),
			});
		});
		/** 走一步，等页面安静下来，核对每一段都接管着、没有压字、没有冒出去。 */
		const step = async (title: string, change?: () => void): Promise<Record<string, Look>> => {
			if (change) await tab.evaluate(change);
			// 不画的时候观察器不会通知，先等它真的画过几帧，再等空闲时排的那些。
			await tab.evaluate(async () => {
				for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
			});
			await tab.waitForTimeout(400);
			const list: Look[] = await tab.evaluate(() =>
				(window as unknown as { look(): Look[] }).look(),
			);
			for (const { id, status, covered, outside } of list)
				assert.deepEqual(
					{ status, covered, outside },
					{ status: 'set', covered: false, outside: false },
					`${name}：${title}，${id}`,
				);
			return Object.fromEntries(list.map((item) => [item.id, item]));
		};
		const narrow = (looks: Record<string, Look>) =>
			Object.values(looks)
				.filter((look) => look.narrow)
				.map(({ id }) => id);
		const redone = (looks: Record<string, Look>) =>
			Object.values(looks)
				.filter((look) => !look.kept)
				.map(({ id }) => id);

		assert.deepEqual(narrow(await step('图片还没到')), []);
		for (const release of held.splice(0)) release();
		const arrived = await step('图片到了');
		// 第一段整个在图片旁边，第二段只有开头还挨着。
		assert.deepEqual(narrow(arrived), ['first', 'second'], name);
		assert.equal(arrived.second?.narrow, 1, name);
		assert.deepEqual(redone(arrived), ['first', 'second', 'inline'], name);
		if (values.shot) await tab.screenshot({ path: join(values.shot, `scenes-${name}.png`) });
		const fold = (title: string) =>
			step(title, () => document.querySelector('details')?.toggleAttribute('open'));
		await fold('展开');
		assert.deepEqual(redone(await fold('收起')), [], name);
		assert.deepEqual(redone(await fold('再展开')), [], name);
		const larger = await step('改大字号', () => {
			(document.querySelector('main') as HTMLElement).style.fontSize = '20px';
		});
		assert.equal(redone(larger).length, 8, name);
		await step('换窄', () => {
			(document.querySelector('main') as HTMLElement).style.width = '430px';
		});
		const removed = await step('拿走图片', () => document.querySelector('figure')?.remove());
		assert.deepEqual(narrow(removed), [], name);
		await step('加一段，它的字体还没到', () => {
			const element = document.createElement('p');
			element.id = 'late';
			element.lang = 'en';
			element.style.fontFamily = '"Late","Song",serif';
			element.textContent =
				'The river keeps its own time, and nobody on the bank has ever managed to hurry it along.';
			document.querySelector('main')?.append(element);
		});
		// 没人拿着的字体对象会被 WebKit 回收，再取时换成新的，老字体不能因此被当成刚到的。
		await tab.requestGC();
		for (const release of held.splice(0)) release();
		assert.deepEqual(redone(await step('字体到了')), ['late'], name);
		// 中文网页字体拆成许多份，用到哪份才下载哪份。后来的一份到了，别的段落不该跟着动。
		const parted = await step('加一段，用到字体的另一份', () => {
			const element = document.createElement('p');
			element.id = 'part';
			const style = document.createElement('style');
			style.textContent =
				'@font-face{font-family:"Song";src:url(/fonts/song-400.woff2?part);unicode-range:U+7BC7}';
			document.head.append(style);
			element.textContent =
				'这一篇写在后面，里面有个字要用字体的另一份来画，前面几段都没有用到它。';
			document.querySelector('main')?.append(element);
		});
		assert.deepEqual(redone(parted), ['part'], name);
		assert(
			await tab.evaluate(() =>
				[...document.fonts].some(
					({ unicodeRange, status }) => /^U\+7bc7$/iu.test(unicodeRange) && status === 'loaded',
				),
			),
			`${name}：字体的另一份没有载入`,
		);
		assert.deepEqual(
			await tab.evaluate(() => (window as unknown as { errors: string[] }).errors),
			[],
			`${name}：页面冒出报错`,
		);
		console.log(`${name}：都对`);
	},
	({ pathname, searchParams: query }, send) => {
		if (pathname === '/late.woff2') {
			held.push(() =>
				send('font/woff2', readFileSync(join(import.meta.dirname, 'fonts/mono-400.woff2'))),
			);
			return true;
		}
		if (pathname !== '/slow.svg') return false;
		held.push(() =>
			send(
				'image/svg+xml',
				`<svg xmlns="http://www.w3.org/2000/svg" width="${query.get('w')}" height="${query.get('h')}"><rect width="100%" height="100%" fill="#cfc8b8"/></svg>`,
			),
		);
		return true;
	},
);
