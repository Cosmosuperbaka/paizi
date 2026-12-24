/**
 * 在真实浏览器里量回退率：同一批样文在一串版心宽度下逐一接管，统计没接管的段落、
 * 右缘没对齐的行、压在浮动上的字，以及为了对齐重写了几次。
 *
 *   node dev/fallback.ts [chrome firefox webkit] [--fuzz=400] [--wrap=32] [--widths=密|疏] [--out=结果.json]
 *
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
}
const report: Record<string, unknown> = {};
await perform(browsers, page, async (tab, name, origin) => {
	await tab.goto(origin);
	const result: { ms: number; rows: Row[]; restored: boolean } = await tab.evaluate(
		async (widths: number[]) => {
			const url = '/engine.js';
			const { createTypesetter } = await import(url);
			await document.fonts.ready;
			const typesetter = createTypesetter();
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
			const rows: Row[] = [];
			let ms = 0;
			for (const width of widths) {
				main.style.width = `${width}px`;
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
				};
				for (const element of blocks) {
					const { status, reason, error, rounds, plan } = typesetter.inspect(element);
					if (status !== 'set') row.skipped.push([element.id, reason]);
					row.rounds += rounds ?? 0;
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
		rounds = result.rows.reduce((sum, row) => sum + row.rounds, 0);
	console.log(
		`${name}：共 ${total} 段次，未接管 ${skipped}（${((skipped / total) * 100).toFixed(3)}%），` +
			`右缘不齐 ${crooked}，放不下 ${count((row) => row.overflow)}，` +
			`压在浮动上 ${count((row) => row.covered)}，重写 ${rounds} 次，` +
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
	report[name] = { total, ...result };
});
if (values.out) writeFileSync(values.out, `${JSON.stringify(report, null, '\t')}\n`);
