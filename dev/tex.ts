/**
 * 在同一份英文、字宽和候选断词位置上，比较两种整段断行的结果。
 * 第一个参数是解包到本地的 tex-linebreak 的入口，不把对照实现加入项目依赖。
 */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { set } from '../fixtures/font.ts';
import { enUS } from '../src/hyphens/en-us.ts';
import {
	createHyphenator,
	defaults,
	type ParameterOverrides,
	planParagraph,
	prepareParagraph,
} from '../src/index.ts';
import { readParagraph } from '../src/prepare.ts';
import { boundary, english, visibleSpace } from './readings.ts';

interface Item {
	type: 'box' | 'glue' | 'penalty';
	text?: string;
	width: number;
	shrink?: number;
	stretch?: number;
}
interface Reference {
	layoutItemsFromString(
		text: string,
		measure: (s: string) => number,
		split: (s: string) => string[],
	): Item[];
	breakLines(items: Item[], widths: number[]): number[];
	adjustmentRatios(items: Item[], widths: number[], breaks: number[]): number[];
}
const path = process.argv[2];
if (!path) throw new Error('请提供本地 tex-linebreak/dist/lib.js 的路径，复现步骤见研究笔记。');
const reference: Reference = createRequire(import.meta.url)(resolve(path));
const hyphenate = createHyphenator(enUS);

interface Row {
	ratio: number | undefined;
	hyphen: boolean;
	weak: boolean;
	short: boolean;
}
const measures = [19.5, 20, 23, 25.5, 29, 31, 33];
const score = (rows: Row[]) => {
	const ratios = rows.flatMap(({ ratio }) => ratio ?? []).sort((a, b) => a - b);
	const percent = (n: number, base = rows.length) => `${((n * 100) / base).toFixed(2)}%`;
	return {
		换行: rows.length,
		可量词距: ratios.length,
		断词: percent(rows.filter((r) => r.hyphen).length),
		尾短词: percent(rows.filter((r) => r.weak).length),
		逾一点五倍: percent(ratios.filter((x) => x > 1.5).length, ratios.length),
		不足四分之三: percent(ratios.filter((x) => x < 0.75 - 1e-6).length, ratios.length),
		P90: ratios[Math.floor(ratios.length * 0.9)]?.toFixed(2),
		P99: ratios[Math.floor(ratios.length * 0.99)]?.toFixed(2),
		右空: percent(rows.filter((r) => r.short).length),
	};
};
const results: Record<string, Row[]> = {};
function add(name: string, row: Row) {
	results[name] ??= [];
	results[name].push(row);
}
for (const text of english) {
	const piece = { ...set(text), lang: 'en' },
		{ size } = piece,
		measure = (s: string) => piece.font.measure(s, size),
		space = measure(' ');
	const [section] = readParagraph([piece], { hyphenate }).sections;
	if (!section) throw new Error('样文段落为空');
	const cuts = section.rule.flatMap((rule, i) => (rule === '断词' ? (section.cut[i] ?? []) : []));
	let cursor = 0;
	const items = reference.layoutItemsFromString(text, measure, (word) => {
		const start = text.indexOf(word, cursor);
		if (start < 0) throw new Error('对照实现的词与样文不一致');
		cursor = start + word.length;
		const points = cuts.filter((at) => at > start && at < cursor).map((at) => at - start);
		return [0, ...points].map((from, i) => word.slice(from, points[i]));
	});
	const parts = items.map((item) => item.text ?? '');
	if (parts.join('') !== text) throw new Error('对照实现改变了样文');
	let at = 0;
	const offsets = parts.map((part) => (at += part.length));
	for (const constrained of [false, true]) {
		const material = constrained
			? items.map((item) =>
					item.type === 'glue' && item.width
						? { ...item, shrink: item.width * (1 - defaults.wordMin) }
						: item,
				)
			: items;
		for (const width of measures) {
			const full = width * size,
				widths = new Array<number>(items.length).fill(full);
			widths[0] = full - 2 * size;
			const breaks = reference.breakLines(material, widths),
				ratios = reference.adjustmentRatios(material, widths, breaks);
			for (const [i, end] of breaks.slice(1, -1).entries()) {
				const last = material[end],
					cut = offsets[end],
					ratio = ratios[i];
				if (!last || cut === undefined || ratio === undefined)
					throw new Error('对照实现缺少断行数据');
				const start = i ? (breaks[i] ?? 0) + 1 : 0,
					content = material.slice(start, end);
				let used = last.type === 'penalty' ? last.width : 0;
				const gaps: number[] = [];
				for (const item of content) {
					if (item.type === 'box') used += item.width;
					else if (item.type === 'glue' && item.width) {
						const gap = item.width + ratio * ((ratio > 0 ? item.stretch : item.shrink) ?? 0);
						used += gap;
						gaps.push(gap / space);
					}
				}
				add(constrained ? `参照，限缩至 ${100 * defaults.wordMin}%` : '参照，默认', {
					hyphen: last.type === 'penalty',
					weak: boundary(text, cut).weak,
					ratio: gaps.length ? gaps.reduce((sum, x) => sum + x, 0) / gaps.length : undefined,
					short: (widths[i] ?? full) - used > 0.75 * size,
				});
			}
		}
	}
	for (const [label, parameters] of Object.entries({
		'排字，固定字距且不外凸': { latin: { tracking: 0 }, protrusion: 0 },
		'排字，默认': {},
	} satisfies Record<string, ParameterOverrides>)) {
		const prepared = prepareParagraph([piece], { hyphenate, parameters });
		for (const width of measures) {
			const full = width * size,
				plan = planParagraph(prepared, { widths: [full - 2 * size, full], starts: [2 * size, 0] });
			for (const line of plan.lines) {
				if (line.overflow) throw new Error('样文行宽不足');
				if (line.break !== 'wrap') continue;
				add(label, {
					hyphen: !!line.hyphen,
					weak: boundary(text, line.end.offset).weak,
					ratio: visibleSpace(text, line, space),
					short: line.available - line.used > 0.75 * size,
				});
			}
		}
	}
}
console.log(`英文 ${english.length} 段，${measures.join('、')} em，首行缩进 2 em`);
console.table(
	Object.fromEntries(Object.entries(results).map(([label, rows]) => [label, score(rows)])),
);
