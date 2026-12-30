/**
 * 固定字宽，按书、按栏宽复核断点；和真实浏览器测量互补。
 *   pnpm quality [--against=旧版/dist] [--detail]
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { set } from '../fixtures/font.ts';
import { enUS } from '../src/hyphens/en-us.ts';
import * as current from '../src/index.ts';
import { books, boundaries, boundary, english, markedPassages, visibleSpace } from './readings.ts';

const { values } = parseArgs({
	options: { against: { type: 'string' }, detail: { type: 'boolean' } },
});
type Engine = Pick<
	typeof current,
	'prepareParagraph' | 'planParagraph' | 'createHyphenator' | 'defaults'
>;
const previous: Engine | undefined = values.against
	? await import(pathToFileURL(resolve(values.against, 'index.js')).href)
	: undefined;
const systems: Record<string, [Engine, current.ParameterOverrides]> = {
	...(previous && { 旧版: [previous, {}] as [Engine, current.ParameterOverrides] }),
	关闭短语: [current, { han: { stranded: 0, quantity: 0 }, latin: { stranded: 0, quantity: 0 } }],
	排字: [current, {}],
};
const { 祝福, ...others } = books;
const groups = [
	{
		title: '中文前五篇',
		han: true,
		texts: Object.values(others).flat(),
		widths: [18, 20.6, 24, 28, 32.5, 40],
	},
	{ title: '祝福', han: true, texts: 祝福, widths: [17.5, 21, 23, 29, 35, 41] },
	{ title: '爱丽丝漫游奇境记', han: false, texts: english.slice(0, 47), widths: [20, 25.5, 31] },
	{ title: '瓦尔登湖', han: false, texts: english.slice(47), widths: [19.5, 23, 29, 33] },
];

function score(
	{ han, texts }: (typeof groups)[number],
	widths: number[],
	engine: Engine,
	parameters: current.ParameterOverrides,
) {
	const hyphenate = engine.createHyphenator(enUS),
		looseness: number[] = [];
	let paragraphs = 0,
		wrapped = 0,
		split = 0,
		stranded = 0,
		short = 0,
		wide = 0,
		orphan = 0,
		ladder = 0,
		fragment = 0,
		squeezed = 0;
	for (const raw of texts) {
		const words = han ? raw.split(' ') : [raw],
			text = words.join(''),
			bounds = han ? boundaries(words) : undefined,
			piece = set(text),
			space = piece.font.measure(' ', piece.size),
			prepared = engine.prepareParagraph([{ ...piece, lang: han ? 'zh-CN' : 'en' }], {
				parameters,
				hyphenate,
			});
		for (const width of widths) {
			const em = piece.size,
				plan = engine.planParagraph(prepared, {
					widths: [(width - 2) * em, width * em],
					starts: [2 * em, 0],
				});
			paragraphs++;
			let hyphenated = false;
			for (const line of plan.lines) {
				if (line.overflow || !Number.isFinite(line.cost))
					throw new Error(`第 ${paragraphs} 段次在 ${width} em 下不可行`);
				if (line.break !== 'wrap') {
					if (line.orphan) orphan++;
					continue;
				}
				const at = line.end.offset,
					mark = boundary(text, at, bounds);
				wrapped++;
				if (mark.split) split++;
				if (han ? mark.stranded : mark.weak) stranded++;
				if (line.available - line.used > 0.75 * em) short++;
				if (line.hyphen) {
					if (hyphenated) ladder++;
					const before = text.slice(0, at).match(/\p{L}+$/u)?.[0] ?? '',
						after = text.slice(at).match(/^\p{L}+/u)?.[0] ?? '';
					if (before.length < 3 || after.length < 4) fragment++;
				}
				hyphenated = !!line.hyphen;
				const x = han ? line.looseness * engine.defaults.hanGap : visibleSpace(text, line, space);
				if (x !== undefined) {
					looseness.push(x);
					if (x > (han ? 0.05 : 1.5) + 1e-6) wide++;
				}
				if (line.compression[2] + line.compression[3] > 0.25 * em) squeezed++;
			}
		}
	}
	looseness.sort((a, b) => a - b);
	const n = looseness.length,
		percent = (count: number, total = wrapped) => `${((100 * count) / total).toFixed(2)}%`;
	const quantile = (q: number) => {
		const x = looseness[Math.floor(n * q)] ?? 0;
		return han ? `${(100 * x).toFixed(2)}%` : `${x.toFixed(2)} 倍`;
	};
	return {
		段次: paragraphs,
		换行: wrapped,
		拆词: percent(split),
		[han ? '停顿旁孤字' : '尾短词']: percent(stranded),
		...(han
			? { 点号收逾四分之一格: percent(squeezed) }
			: {
					短断片: percent(fragment),
					连续断词: percent(ladder),
					可量词距: n,
					过紧: percent(looseness.filter((x) => x < 0.75 - 1e-6).length, n),
				}),
		松行: percent(wide, n),
		P90: quantile(0.9),
		P99: quantile(0.99),
		右空: percent(short),
		末行孤字: percent(orphan, paragraphs),
	};
}

for (const group of groups) {
	const runs = values.detail ? [group.widths, ...group.widths.map((w) => [w])] : [group.widths];
	for (const widths of runs) {
		console.log(`${group.title}，${group.texts.length} 段，${widths.join('、')} em`);
		console.table(
			Object.fromEntries(
				Object.entries(systems).map(([label, [engine, params]]) => [
					label,
					score(group, widths, engine, params),
				]),
			),
		);
	}
}

// 网页短文不缩进。按预先标好的目标计数，不会因为某种排法用了更多行就少算一次拆分。
const mixed = markedPassages();
const sizes = [13.5, 15, 16.5, 18, 19.5, 21, 22.5, 24, 26, 28, 30, 33, 36, 40];
function scoreMixed(
	engine: Engine,
	parameters: current.ParameterOverrides,
	widths: number[],
	hints = false,
) {
	const hyphenate = engine.createHyphenator(enUS);
	const broken = new Set<string>();
	let phrases = 0,
		quantities = 0,
		wraps = 0,
		loose = 0,
		short = 0,
		orphan = 0;
	let split = 0,
		separated = 0;
	for (const [i, { text, targets }] of mixed.entries()) {
		const piece = set(text),
			em = piece.size;
		const prepared = engine.prepareParagraph([{ ...piece, lang: 'zh-CN' }], {
			parameters,
			hyphenate,
			// 单列作者提供词表的结果。不把数值、单位和位置交给排版器。
			...(hints && {
				terms: targets.filter((t) => !t.quantity).map((t) => text.slice(t.start, t.end)),
			}),
		});
		for (const width of widths) {
			const plan = engine.planParagraph(prepared, { widths: width * em });
			const breaks: number[] = [];
			for (const line of plan.lines) {
				if (line.overflow || !Number.isFinite(line.cost))
					throw new Error(`混排样文在 ${width} em 下不可行：${text}`);
				if (line.break !== 'wrap') {
					if (line.orphan) orphan++;
					continue;
				}
				breaks.push(line.end.offset);
				wraps++;
				const gaps = [...text.slice(line.start.offset, line.end.offset).trim()].length - 1;
				if (gaps > 0 && line.used - line.natural > 0.05 * em * gaps + 1e-6) loose++;
				if (line.available - line.used > 0.75 * em) short++;
			}
			for (const { start, end, quantity } of targets) {
				const apart = breaks.some((at) => start < at && at < end);
				if (apart)
					broken.add(`第${i + 1}段 ${width} em 第${start + 1}字起「${text.slice(start, end)}」`);
				if (quantity) {
					quantities++;
					if (apart) separated++;
				} else {
					phrases++;
					if (apart) split++;
				}
			}
		}
	}
	const summary = {
		段次: mixed.length * widths.length,
		词组跨行: `${split}/${phrases}`,
		数值和单位跨行: `${separated}/${quantities}`,
		非末行: wraps,
		净摊宽逾百分之五: loose,
		右空: short,
		末行孤字: orphan,
	};
	return { broken, summary };
}
for (const widths of values.detail ? [sizes, ...sizes.map((w) => [w])] : [sizes]) {
	console.log(`网页混排，${mixed.length} 段，${widths.join('、')} em，不缩进`);
	const runs = Object.entries(systems).map(([name, [engine, parameters]]) => ({
		name,
		...scoreMixed(engine, parameters, widths),
	}));
	runs.push({ name: '另给词组表', ...scoreMixed(current, {}, widths, true) });
	console.table(Object.fromEntries(runs.map(({ name, summary }) => [name, summary])));
	if (values.detail && widths === sizes && previous) {
		const before = runs.find(({ name }) => name === '旧版')?.broken;
		const after = runs.find(({ name }) => name === '排字')?.broken;
		if (before && after) {
			console.log(
				'不再跨行',
				[...before].filter((p) => !after.has(p)),
			);
			console.log(
				'新增跨行',
				[...after].filter((p) => !before.has(p)),
			);
		}
	}
}
