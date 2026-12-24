/**
 * 在真实浏览器里走一遍页面自己会变的情形：旁边浮动的图片晚到、段内的图片晚到、展开与收起、
 * 改字号、换宽。每一步都核对没有字压在图上、没有行冒出版心，该重排的重排了，不该动的没动。
 *
 *   node dev/scenes.ts [chrome firefox webkit] [--shot=目录]
 */
import assert from 'node:assert/strict';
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
/** 图片先扣着不给，等页面排好了再放行。 */
let held: (() => void)[] = [];
await perform(
	browsers,
	page,
	async (tab, name, origin) => {
		held = [];
		await tab.setViewportSize({ width: 860, height: 1200 });
		await tab.goto(origin, { waitUntil: 'commit' });
		await tab.waitForSelector('#last');
		await tab.evaluate(async () => {
			const url = '/engine.js';
			const { createTypesetter } = await import(url);
			await document.fonts.load('18px "Song"', '风');
			const typesetter = createTypesetter();
			typesetter.watch(document, 'p,li');
			const main = document.querySelector('main') as HTMLElement;
			const float = document.querySelector('figure') as HTMLElement;
			const plans = new Map<Element, unknown>();
			Object.assign(window, {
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
		console.log(`${name}：都对`);
	},
	({ pathname, searchParams: query }, send) => {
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
