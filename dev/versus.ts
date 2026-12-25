/**
 * 和浏览器自带的排法比：同一批段落、同一种字体，各排一遍，再量断在哪里、每行有多松。
 *
 *   node dev/versus.ts [chrome firefox webkit]
 *
 * 词界由别的分词器事先标在样文里，不拿引擎自己的判断给自己打分。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TypesetterOptions } from '../src/dom/index.ts';
import { head, perform } from './stage.ts';

const browsers = process.argv.length > 2 ? process.argv.slice(2) : ['chrome', 'firefox', 'webkit'];
const read = (name: string) =>
	readFileSync(join(import.meta.dirname, 'texts', name), 'utf8')
		.trim()
		.split('\n');
/** 中文的词与词之间用空格隔开。 */
const chinese = read('chinese.txt').map((line) => line.split(' ')),
	english = read('english.txt');
const size = 18,
	measures = { zh: [40, 24, 21], en: [31, 20] };
/** 给了 parameters 的由排字来排。 */
interface System {
	css?: string;
	parameters?: TypesetterOptions['parameters'];
	only?: 'en';
}
const systems: Record<string, System> = {
	默认: {},
	自带的优化: {
		css: 'text-wrap:pretty;hyphens:auto;text-autospace:normal;text-spacing-trim:trim-start',
	},
	排字: { parameters: {} },
	'排字，不动字母': { parameters: { latin: { tracking: 0 } }, only: 'en' },
};

const paragraphs = (list: readonly string[]) =>
	list.map((text) => `<p>${text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</p>`).join('');
const page = `<!doctype html><html lang="zh-CN"><title>对比</title>${head}<style>
body{margin:0;padding:24px 48px}
main{font:${size}px/2 "Song",serif}
p{margin:0 0 1em;text-align:justify;text-indent:2em}
</style><main id="zh">${paragraphs(chinese.map((words) => words.join('')))}</main>
<main id="en" lang="en">${paragraphs(english)}</main></html>`;

/** 一段排完以后的各行，不含末行。 */
interface Row {
	/** 下一行从第几个字开始。 */
	end: number;
	/** 中文是每个字多摊了几成字宽，西文是词距相当于平常的几倍。太短的行量不准，不给。 */
	loose?: number;
	/** 右边空着大半个字以上。 */
	short: boolean;
}
type Laid = { rows: Row[]; last: number; text: string }[];

/** 在页面里排好并量出来。 */
async function lay([kind, width, { css = '', parameters }]: [
	string,
	number,
	System,
]): Promise<Laid> {
	const main = document.querySelector<HTMLElement>(`#${kind}`) as HTMLElement,
		all = [...main.querySelectorAll('p')],
		han = /\p{Script=Han}/u;
	main.style.width = `${width}px`;
	for (const p of all) p.style.cssText = css;
	const context = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
	context.font = getComputedStyle(main).font;
	const widths = new Map<string, number>();
	const advance = (char: string) => {
		const known = widths.get(char) ?? context.measureText(char).width;
		widths.set(char, known);
		return known;
	};
	const read = (p: HTMLElement) => {
		const range = document.createRange(),
			walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT),
			text = p.textContent,
			edge = p.getBoundingClientRect().right - Number.parseFloat(context.font) * 0.75,
			left: number[] = [],
			starts = [0],
			rights: number[] = [];
		let top: number | undefined;
		while (walker.nextNode()) {
			const node = walker.currentNode as Text;
			for (let i = 0; i < node.length; i++) {
				range.setStart(node, i);
				range.setEnd(node, i + 1);
				const box = [...range.getClientRects()].at(-1),
					at = left.length;
				left.push(box?.left ?? Number.NaN);
				// 行尾的空格可能算在上一行，也可能没有大小。
				if (!box?.width || node.data[i] === ' ') continue;
				if (top !== undefined && box.top - top > 12) starts.push(at);
				top = box.top;
				rights[starts.length - 1] = box.right;
			}
		}
		const rows = starts.slice(1).map((end, line) => {
			const gaps: number[] = [];
			for (let i = starts[line] ?? 0; i < end - 1; i++) {
				const [a = '', b = '', c = ''] = text.slice(i, i + 3);
				if (kind === 'zh') {
					if (han.test(a) && han.test(b))
						gaps.push(((left[i + 1] ?? 0) - (left[i] ?? 0)) / advance('字') - 1);
				} else if (b === ' ' && i + 2 < end && c)
					gaps.push(((left[i + 2] ?? 0) - (left[i] ?? 0) - advance(a)) / advance(' '));
			}
			// 有的浏览器把字的位置取整到整像素，单看一处不准，整行平均就抵消了。
			const total = gaps.reduce((sum, gap) => sum + gap, 0),
				row = { end, short: (rights[line] ?? 0) < edge };
			return gaps.length > 1 ? { ...row, loose: total / gaps.length } : row;
		});
		return {
			rows,
			last: [...text.slice(starts.at(-1))].filter((c) => /\p{L}/u.test(c)).length,
			text,
		};
	};
	if (!parameters) return all.map(read);
	const url = '/engine.js';
	const { createHyphenator, createTypesetter, enUS } = await import(url);
	const typesetter = createTypesetter({ hyphenate: createHyphenator(enUS), parameters });
	typesetter.typeset(all);
	const result = all.map(read);
	typesetter.reset(all);
	return result;
}

const percent = (part: number, whole: number) => `${((100 * part) / whole).toFixed(1)}%`;
/** 从小到大排到九成处的那个数：最松的一成行至少有这么松。 */
const ninetieth = (rows: readonly Row[]) => {
	const list = rows.flatMap(({ loose }) => loose ?? []).sort((a, b) => a - b);
	return list[Math.floor(list.length * 0.9)] ?? 0;
};
const bounds = chinese.map((words) => {
	let at = 0;
	return new Set(words.map((word) => (at += word.length)));
});
function judge(kind: 'zh' | 'en', laid: Laid) {
	const rows = laid.flatMap(({ rows }) => rows);
	let split = 0;
	for (const [i, { rows, text }] of laid.entries())
		for (const { end } of rows) {
			const inside = /^\p{L}{2}$/u.test(text.slice(end - 1, end + 1));
			if (inside && (kind === 'en' || !bounds[i]?.has(end))) split++;
		}
	const short = percent(rows.filter((row) => row.short).length, rows.length);
	return kind === 'zh'
		? {
				行尾拆开词: percent(split, rows.length),
				最松一成行每字多摊: percent(ninetieth(rows), 1),
				末行只剩一个字: percent(
					laid.filter(({ last, rows }) => rows.length && last < 2).length,
					laid.length,
				),
				右边没拉满: short,
			}
		: {
				词距宽过一半: percent(rows.filter(({ loose = 0 }) => loose > 1.5).length, rows.length),
				最松一成行的词距: `${ninetieth(rows).toFixed(2)} 倍`,
				行尾断词: percent(split, rows.length),
				右边没拉满: short,
			};
}

await perform(browsers, page, async (tab, name, origin) => {
	await tab.goto(origin);
	await tab.evaluate(async () => {
		await document.fonts.load('18px "Song"', '风');
		await document.fonts.ready;
	});
	for (const kind of ['zh', 'en'] as const)
		for (const measure of measures[kind]) {
			const table: Record<string, Record<string, string>> = {};
			for (const [name, system] of Object.entries(systems))
				if (!system.only || system.only === kind)
					table[name] = judge(
						kind,
						await tab.evaluate(lay, [kind, measure * size, system] as [string, number, System]),
					);
			console.log(`${name}，${kind === 'zh' ? '中文' : '英文'}，一行 ${measure} 个字宽`);
			console.table(table);
		}
});
