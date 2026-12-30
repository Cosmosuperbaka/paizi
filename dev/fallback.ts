/**
 * 在真实浏览器里量回退率：同一批样文在一串版心宽度下逐一接管，统计没接管的段落、
 * 右缘没对齐的行、压在浮动上的字、换宽后还没重排时走样的段落，以及收紧了几处标点、
 * 为了对齐重写了几次。
 * 用自带的字体时超出下面的限度就算失败。
 *
 *   node dev/fallback.ts [chrome firefox webkit] [--fuzz=400] [--wrap=32] [--widths=密|疏] [--out=结果.json]
 *
 * 名字写成 chrome@1.25，就带着 125% 的系统缩放启动。
 * --font="Microsoft YaHei" 换成机器上装的字体，看没有全宽字形、标点画法不同的字体排得怎样。
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { curated, fuzz, type Sample } from './corpus.ts';
import { head, perform } from './stage.ts';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		fuzz: { type: 'string', default: '400' },
		seed: { type: 'string', default: '20261223' },
		wrap: { type: 'string', default: '32' },
		widths: { type: 'string', default: '密' },
		size: { type: 'string', default: '18' },
		font: { type: 'string' },
		out: { type: 'string' },
	},
});
const browsers = positionals.length ? positionals : ['chrome', 'firefox', 'webkit'];

const written = [...curated, ...fuzz(Number(values.fuzz), Number(values.seed))];
const block = ({ id, html, lang }: Sample) =>
	`<p id="${id}"${lang ? ` lang="${lang}"` : ''}>${html}</p>`;
const plain = written.filter(({ html }) => html.length > 40);
// 首字下沉：行高带小数时，浏览器取整后占两行还是三行说不准，逐档都试。
const capped = curated
	.filter(({ html }) => /^\p{Script=Han}/u.test(html))
	.slice(0, 12)
	.map(({ html, ...rest }, i) => ({
		...rest,
		id: `cap-${i}`,
		html: `<span class="cap" style="--lines:${2 + (i % 2)}">${html.slice(0, 1)}</span>${html.slice(1)}`,
	}));
// 页面自己写的对齐、折行与断词规则，引擎要么照着排，要么盖得住。
const styled = curated.slice(0, 10).map(({ html, ...rest }, i) => ({
	...rest,
	id: `${['mid', 'end', 'fit'][i % 3]}-${i}`,
	html,
}));
// 样式生成的编号与外链箭头不在正文里，照样占着行宽。
const marked = plain.slice(0, 10).map(({ html, ...rest }, i) => ({
	...rest,
	id: `mark-${i}`,
	html: html.replace(/\p{Script=Han}{2}/u, '<a href="#">$&</a>'),
}));
const samples = [...written, ...capped, ...styled, ...marked];
const english = samples.filter(({ id }) => id.startsWith('english'));
// 文字绕着浮动排：靠左、靠右、两边都有、嵌在上一段里，长短不一，常常在段落中间结束。
const heights = [1.3, 3.7, 6.2, 11.4, 2];
const wrapped = Array.from({ length: Number(values.wrap) }, (_, i) => {
	const sides = i % 2 ? ['right', 'left'] : ['left', 'right'];
	const box = (side = 0, scale = 1) =>
		`<span class="float ${sides[side]}" style="width:${[28, 34, 22][i % 3]}%;height:${(scale * (heights[i % 5] ?? 1)).toFixed(2)}em"></span>`;
	const inside = i % 4 === 3;
	const texts = [0, 1, 2].flatMap((k) => plain[(i * 3 + k) % plain.length] ?? []);
	return `<section>${inside ? '' : box()}${i % 7 === 2 ? box(1, 0.6) : ''}${texts
		.map((sample, k) =>
			block({
				...sample,
				id: `wrap-${i}-${k}`,
				html: (inside && !k ? box() : '') + sample.html,
			}),
		)
		.join('')}</section>`;
});
const page = `<!doctype html><html lang="zh-CN"><title>回退率</title>${head}<style>
body{margin:0;padding:24px}
main{font:400 ${values.size}px/2 "${values.font ?? 'Song'}",serif;font-synthesis:none;hyphens:none}
p{margin:0 0 1em;text-indent:2em}
strong{${values.font ? '' : 'font-family:"Song Bold","Song",serif;'}font-weight:700}
em,i{font-style:normal}
code,kbd{font-family:"Mono","Song",monospace;font-size:.9em;padding:.1em .35em;border:1px solid #ccc}
sup,sub{font-size:.7em;line-height:0}
main p[id^=mid]{text-align:center;text-indent:0;text-wrap:balance}
main p[id^=end]{text-align:right}
main p[id^=fit]{text-align:justify;text-wrap:pretty;hyphens:auto;text-autospace:normal;hanging-punctuation:first last}
[id^=cap]{display:flow-root;text-indent:0;line-height:1.95}
.cap{float:left;font-size:3em;line-height:1;height:calc(var(--lines)*1.95em/3);margin-right:.15em}
a{text-decoration:underline}
[id^=mark]::before{counter-increment:mark;content:counter(mark) "、";color:#a33}
[id^=mark] a::after{content:"↗";margin-left:.15em;font-size:.8em}
section{display:flow-root}
.float{display:block;background:#ddd}
.left{float:left;margin:.3em 1em .4em 0}
.right{float:right;margin:.3em 0 .4em 1em}
</style><main lang="zh-CN">${[...samples.map(block), ...wrapped].join('\n')}</main></html>`;

// 版心带小数很常见：em 换算、百分比、弹性布局都会产生。每一档都偏离整像素。
const widths =
	values.widths === '疏'
		? [262, 326, 390.5, 486, 612.3, 720]
		: Array.from({ length: 40 }, (_, i) => 240 + i * 12.37);

/** 没接管的最多占多少。两边都有浮动的窄栏里只剩三四个字宽，长单词放不下，只能交还给浏览器。 */
const unmanaged = 0.001;
/**
 * 有选区时只能撤样式，这条备用路径允许的偏差。文字拆成几截后，Firefox 有时把行内代码的边框留在上一行，WebKit 逐截取整，
 * Linux 上正好排满的行会差一丝放不下、多折一行。
 */
const strayed: Record<string, number> = {
	chrome: 0.002,
	chromium: 0.006,
	firefox: 0.01,
	webkit: 0.006,
};
/** 英文写第一遍就该对齐：字偶、连字与断词处都量得准。重写太多说明哪一样没算进去。 */
const guessed = 0.05;
const failures: string[] = [];

interface Row {
	width: number;
	rounds: number;
	skipped: [id: string, reason: string][];
	/** 重写之后右缘仍差 0.3 px 以上的段落。 */
	crooked: [id: string, error: number][];
	/** 单行放不下的段落。 */
	overflow: string[];
	/** 有字压在浮动上的段落。 */
	covered: string[];
	/** 换宽后还没重排时，和没动过的高矮不同的段落。 */
	shifted: [id: string, difference: number][];
	/** 只撤样式而不动节点的备用路径，单独计数。 */
	styleOnly: Row['shifted'];
	/** 收紧了几处标点。 */
	squeezed: number;
	/** 写过不止一遍才对齐的英文段落。 */
	retried: string[];
}
const report: Record<string, unknown> = {};
await perform(browsers, page, async (tab, name, origin) => {
	await tab.goto(origin);
	const result: { ms: number; rows: Row[]; restored: boolean } = await tab.evaluate(
		async (widths: number[]) => {
			const url = '/engine.js';
			const { createHyphenator, createTypesetter, enUS } = await import(url);
			await document.fonts.ready;
			const typesetter = createTypesetter({ hyphenate: createHyphenator(enUS) });
			const main = document.querySelector('main') as HTMLElement;
			const blocks = [...document.querySelectorAll<HTMLElement>('main p')];
			/** 段落里有没有字压在同一节的浮动上。 */
			const covers = (element: HTMLElement) => {
				const boxes = [...(element.closest('section')?.querySelectorAll('.float') ?? [])].map(
					(box) => box.getBoundingClientRect(),
				);
				const range = document.createRange();
				const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
				while (boxes.length && walker.nextNode()) {
					range.selectNodeContents(walker.currentNode);
					for (const rect of range.getClientRects())
						if (
							boxes.some(
								(box) =>
									Math.min(rect.right, box.right) - Math.max(rect.left, box.left) > 0.6 &&
									Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top) > 0.6,
							)
						)
							return true;
				}
				return false;
			};
			const original = main.innerHTML;
			const heights = () => blocks.map((element) => element.getBoundingClientRect().height);
			const untouched = widths.map((width) => {
				main.style.width = `${width}px`;
				return heights();
			});
			/** 换宽后先交还给浏览器折行，各段应当和没动过一样高。 */
			const shifted = (index: number) => {
				const stale = heights();
				return blocks.flatMap(({ id }, i): Row['shifted'] => {
					const difference = (stale[i] ?? 0) - (untouched[index]?.[i] ?? 0);
					return Math.abs(difference) > 0.5 ? [[id, difference]] : [];
				});
			};
			const rows: Row[] = [];
			let ms = 0;
			for (const [index, width] of widths.entries()) {
				main.style.width = `${width}px`;
				const managed = blocks.filter(({ dataset }) => dataset.pz === 'set');
				for (const { dataset } of managed) dataset.pz = 'stale';
				const styleOnly = shifted(index);
				for (const { dataset } of managed) dataset.pz = 'set';
				const release = performance.now();
				typesetter.suspend(blocks);
				ms += performance.now() - release;
				if (main.innerHTML !== original) throw new Error(`交回浏览器时原文不一致，宽 ${width}`);
				const moved = shifted(index);
				const start = performance.now();
				typesetter.typeset(blocks);
				ms += performance.now() - start;
				const row: Row = {
					width,
					rounds: 0,
					skipped: [],
					crooked: [],
					overflow: [],
					covered: [],
					shifted: moved,
					styleOnly,
					retried: [],
					squeezed: [...main.querySelectorAll<HTMLElement>('.pz-run')].filter(
						(run) =>
							/^\p{P}+$/u.test(run.textContent) && Number.parseFloat(run.style.letterSpacing) < 0,
					).length,
				};
				for (const element of blocks) {
					const { status, reason, error, rounds, plan } = typesetter.inspect(element);
					if (status !== 'set') row.skipped.push([element.id, reason]);
					row.rounds += rounds ?? 0;
					if (rounds && element.id.startsWith('english')) row.retried.push(element.id);
					if (error > 0.3) row.crooked.push([element.id, error]);
					if (plan?.lines.some((line: { overflow: number }) => line.overflow))
						row.overflow.push(element.id);
					else if (covers(element)) row.covered.push(element.id);
				}
				rows.push(row);
			}
			typesetter.reset(blocks);
			return { ms, rows, restored: main.innerHTML === original };
		},
		widths,
	);
	const total = (samples.length + wrapped.length * 3) * widths.length;
	const count = (pick: (row: Row) => { length: number }) =>
		result.rows.reduce((sum, row) => sum + pick(row).length, 0);
	const skipped = count((row) => row.skipped),
		crooked = count((row) => row.crooked),
		overflow = count((row) => row.overflow),
		covered = count((row) => row.covered),
		shifted = count((row) => row.shifted),
		styleOnly = count((row) => row.styleOnly),
		retried = count((row) => row.retried),
		sum = (key: 'rounds' | 'squeezed') => result.rows.reduce((total, row) => total + row[key], 0);
	console.log(
		`${name}：共 ${total} 段次，未接管 ${skipped}（${((skipped / total) * 100).toFixed(3)}%），` +
			`右缘不齐 ${crooked}，放不下 ${overflow}，压在浮动上 ${covered}，` +
			`交回时走样 ${shifted}，仅撤样式时走样 ${styleOnly}，收紧标点 ${sum('squeezed')} 处，` +
			`重写 ${sum('rounds')} 次，其中英文 ${retried} 段次，` +
			`还原${result.restored ? '一致' : '不一致'}，用时 ${result.ms.toFixed(0)} ms`,
	);
	const reasons = new Map(result.rows.flatMap((row) => row.skipped));
	if (reasons.size)
		console.log('  未接管：', [...reasons].map((item) => item.join(' ')).join('、'));
	for (const row of result.rows.filter((row) => row.crooked.length).slice(0, 8))
		console.log(
			`  宽 ${row.width.toFixed(2)} 不齐：`,
			row.crooked
				.slice(0, 6)
				.map(([id, error]) => `${id} ${error.toFixed(2)}`)
				.join('、'),
		);
	const wide = new Set(result.rows.flatMap((row) => row.overflow));
	if (wide.size) console.log('  放不下：', [...wide].slice(0, 12).join('、'));
	for (const row of result.rows.filter((row) => row.covered.length).slice(0, 8))
		console.log(`  宽 ${row.width.toFixed(2)} 压在浮动上：`, row.covered.slice(0, 8).join('、'));
	const moved = new Map(result.rows.flatMap((row) => row.shifted));
	if (moved.size)
		console.log(
			'  过期时走样：',
			[...moved]
				.slice(0, 12)
				.map(([id, difference]) => `${id} ${difference.toFixed(1)}`)
				.join('、'),
		);
	report[name] = { total, ...result };
	if (
		crooked + overflow + covered ||
		!result.restored ||
		// 平均一段收不到一处，就是没认出标点哪一侧是空白。
		sum('squeezed') < total ||
		skipped / total > unmanaged ||
		retried / (english.length * widths.length) > guessed ||
		shifted > 0 ||
		styleOnly / total > (strayed[name.split('@')[0] ?? ''] ?? 0)
	)
		failures.push(name);
});
if (values.out) writeFileSync(values.out, `${JSON.stringify(report, null, '\t')}\n`);
if (failures.length && !values.font) {
	console.error(`✗ ${failures.join('、')} 超出限度`);
	process.exitCode = 1;
}
