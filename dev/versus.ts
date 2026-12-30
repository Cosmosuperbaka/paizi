/**
 * 和浏览器自带的排法比：同一批段落、同一种字体，各排一遍，再量断在哪里、每行有多松。
 *
 *   node dev/versus.ts [chrome firefox webkit] [--against=./旧版/dist]
 *
 * 词界由别的分词器事先标在样文里，不拿引擎自己的判断给自己打分。
 */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { TypesetterOptions } from '../src/dom/index.ts';
import { bundle } from './bundle.ts';
import { boundaries, boundary, chinese, english, rivers, straightRivers } from './readings.ts';
import { head, perform } from './stage.ts';

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: { against: { type: 'string' } },
});
const browsers = positionals.length ? positionals : ['chrome', 'firefox', 'webkit'];
const old = values.against && resolve(values.against).replaceAll('\\', '/');
const previous =
	old &&
	(await bundle(
		...['dom/index.js', 'index.js', 'hyphens/en-us.js'].map((file) => `${old}/${file}`),
	));
const size = 18,
	measures = { zh: [40, 24, 21], en: [31, 20] };
/** 给了 parameters 的由排字来排。 */
interface System {
	css?: string;
	previous?: boolean;
	parameters?: TypesetterOptions['parameters'];
	only?: 'en';
}
const systems: Record<string, System> = {
	默认: {},
	自带的优化: {
		css: 'text-wrap:pretty;hyphens:auto;text-autospace:normal;text-spacing-trim:trim-start',
	},
	...(previous && { 旧版: { parameters: {}, previous: true } }),
	排字: { parameters: {} },
	'排字，不错缝': { parameters: { latin: { riverShift: 0 } }, only: 'en' },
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
	/** 两侧都是字母或数字的词距，以 em 计的实际横坐标。引号被裁过，不能再扣整格宽。 */
	slots: [number, number][];
	ordinary?: number;
	/** 右边空着大半个字以上。 */
	short: boolean;
}
type Laid = { rows: Row[]; last: number; text: string }[];

/** 在页面里排好并量出来。 */
async function lay([kind, width, { css = '', parameters, previous }]: [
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
	const style = getComputedStyle(main),
		em = Number.parseFloat(style.fontSize);
	context.font = style.font;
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
			edge = p.getBoundingClientRect().right - em * 0.75,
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
				if (top !== undefined && box.top - top > (em * 2) / 3) starts.push(at);
				top = box.top;
				rights[starts.length - 1] = box.right;
			}
		}
		const rows = starts.slice(1).map((end, line) => {
			const gaps: number[] = [],
				slots: [number, number][] = [];
			for (let i = starts[line] ?? 0; i < end - 1; i++) {
				const [a = '', b = '', c = ''] = text.slice(i, i + 3);
				if (kind === 'zh') {
					if (han.test(a) && han.test(b))
						gaps.push(((left[i + 1] ?? 0) - (left[i] ?? 0)) / advance('字') - 1);
				} else if (b === ' ' && i + 2 < end && c) {
					const from = (left[i] ?? 0) + advance(a),
						to = left[i + 2] ?? 0;
					gaps.push((to - from) / advance(' '));
					if (/^[\p{L}\p{N}]{2}$/u.test(a + c) && Number.isFinite(from + to))
						slots.push([from / em, to / em]);
				}
			}
			// 有的浏览器把字的位置取整到整像素，单看一处不准，整行平均就抵消了。
			const total = gaps.reduce((sum, gap) => sum + gap, 0),
				row = {
					end,
					short: (rights[line] ?? 0) < edge,
					slots,
					...(slots.length > 1 && {
						ordinary:
							(slots.reduce((sum, [a, b]) => sum + b - a, 0) * em) / (advance(' ') * slots.length),
					}),
				};
			return gaps.length > 1 && Number.isFinite(total)
				? { ...row, loose: total / gaps.length }
				: row;
		});
		return {
			rows,
			last: [...text.slice(starts.at(-1))].filter((c) => /\p{L}/u.test(c)).length,
			text,
		};
	};
	if (!parameters) return all.map(read);
	const url = previous ? '/previous.js' : '/engine.js';
	const { createHyphenator, createTypesetter, enUS } = await import(url);
	const typesetter = createTypesetter({ hyphenate: createHyphenator(enUS), parameters });
	typesetter.typeset(all);
	const result = all.map((p) => {
		const inspection = typesetter.inspect(p);
		if (inspection?.status !== 'set')
			throw new Error(`样文没有接管：${inspection?.reason}，${p.textContent.slice(0, 20)}`);
		return read(p);
	});
	typesetter.reset(all);
	return result;
}

const percent = (part: number, whole: number) => `${((100 * part) / whole).toFixed(1)}%`;
/** 从小到大排到九成处的那个数：最松的一成行至少有这么松。 */
const ninetieth = (rows: readonly Row[]) => {
	const list = rows.flatMap(({ loose }) => loose ?? []).sort((a, b) => a - b);
	return list[Math.floor(list.length * 0.9)] ?? 0;
};
const bounds = chinese.map(boundaries);
function judge(kind: 'zh' | 'en', laid: Laid) {
	const rows = laid.flatMap(({ rows }) => rows);
	let split = 0,
		stranded = 0,
		weak = 0,
		paused = 0;
	for (const [i, { rows, text }] of laid.entries())
		for (const { end } of rows) {
			const mark = boundary(text, end, kind === 'zh' ? bounds[i] : undefined);
			if (mark.split) split++;
			if (mark.paused) paused++;
			if (mark.stranded) stranded++;
			if (mark.weak) weak++;
		}
	const short = percent(rows.filter((row) => row.short).length, rows.length);
	const measured = rows.flatMap(({ loose }) => loose ?? []);
	return kind === 'zh'
		? {
				行尾拆开词: percent(split, rows.length),
				停顿前后落单一字: percent(stranded, rows.length),
				标点后换行: percent(paused, rows.length),
				最松一成行每字多摊: percent(ninetieth(rows), 1),
				末行只剩一个字: percent(
					laid.filter(({ last, rows }) => rows.length && last < 2).length,
					laid.length,
				),
				右边没拉满: short,
			}
		: {
				可量词距: `${measured.length}/${rows.length}`,
				词距宽过一半: percent(measured.filter((x) => x > 1.5).length, measured.length),
				不足四分之三: percent(measured.filter((x) => x < 0.75).length, measured.length),
				最松一成行的词距: `${ninetieth(rows).toFixed(2)} 倍`,
				行尾断词: percent(split, rows.length),
				行尾短虚词: percent(weak, rows.length),
				右边没拉满: short,
			};
}
function spaces(laid: Laid) {
	const ordinary = laid.flatMap(({ rows }) => rows.flatMap((row) => row.ordinary ?? [])),
		straight = straightRivers(laid);
	return {
		普通行数: ordinary.length,
		普通过松: percent(ordinary.filter((x) => x > 1.5).length, ordinary.length),
		普通过紧: percent(ordinary.filter((x) => x < 0.75).length, ordinary.length),
		...straight,
		斜缝: rivers(laid, 3, 0.1).count + rivers(laid, 3, -0.1).count,
	};
}

await perform(
	browsers,
	page,
	async (tab, name, origin) => {
		await tab.goto(origin);
		await tab.evaluate(async () => {
			await document.fonts.load('18px "Song"', '风');
			await document.fonts.ready;
		});
		for (const kind of ['zh', 'en'] as const)
			for (const measure of measures[kind]) {
				const table: Record<string, Record<string, string>> = {};
				const channels: Record<string, ReturnType<typeof spaces>> = {};
				let fixed: number[][] | undefined;
				for (const [name, system] of Object.entries(systems))
					if (!system.only || system.only === kind) {
						const laid = await tab.evaluate(lay, [kind, measure * size, system] as [
							string,
							number,
							System,
						]);
						table[name] = judge(kind, laid);
						if (kind === 'en') {
							channels[name] = spaces(laid);
							const ends = laid.map(({ rows }) => rows.map(({ end }) => end));
							if (name === '排字') fixed = ends;
							if (name === '排字，不错缝')
								assert.deepEqual(ends, fixed, `${measure} em 下错缝改变了实测断点`);
						}
					}
				console.log(`${name}，${kind === 'zh' ? '中文' : '英文'}，一行 ${measure} 个字宽`);
				console.table(table);
				if (kind === 'en') console.table(channels);
			}
	},
	({ pathname }, send) => {
		if (pathname !== '/previous.js' || !previous) return false;
		send('text/javascript', previous);
		return true;
	},
);
