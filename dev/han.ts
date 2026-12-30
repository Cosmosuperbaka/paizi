/**
 * 三套中文断行实现共用字宽、版心、缩进与外部分词标注。参照实现只从给定的本地路径加载。
 * 参数依次为 hanline 的 engine/index.mjs 和 hanjustify 的 src/cjk/layout.mjs。
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { set } from '../fixtures/font.ts';
import { planParagraph, prepareParagraph } from '../src/index.ts';
import { boundaries, boundary, chinese } from './readings.ts';

interface Row {
	text: string;
	natural: number;
	used: number;
	available: number;
}
type Measure = (text: string) => number;
interface Hanline {
	layout(
		text: string,
		options: { em: number; width: number; lineWidths: number[]; measure: Measure },
	): { lines: { text: string; width: number; naturalWidth: number; target: number }[] };
}
interface Hanjustify {
	layout(
		text: string,
		measure: Measure,
		options: { width: number; lineLengths: number[] },
	): { lines: { text: string; width: number; justifiedWidth: number; target: number }[] };
}
const [a, b] = process.argv.slice(2);
if (!a || !b) throw new Error('请依次传入 hanline 和 hanjustify 的本地入口，复现步骤见研究笔记。');
const hanline: Hanline = await import(pathToFileURL(resolve(a)).href),
	hanjustify: Hanjustify = await import(pathToFileURL(resolve(b)).href);
const measures = [18, 20.6, 21, 24, 28, 32.5, 40];

function collect() {
	let paragraphs = 0,
		wraps = 0,
		missing = 0,
		split = 0,
		stranded = 0,
		paused = 0,
		orphan = 0,
		over = 0,
		short = 0;
	const added: number[] = [];
	return {
		count(text: string, bounds: Set<number>, em: number, widths: number[], lines: Row[]) {
			paragraphs++;
			if (!lines.length || lines.map((l) => l.text).join('') !== text) {
				missing++;
				return;
			}
			let at = 0;
			for (const [i, line] of lines.entries()) {
				const expected = widths[i ? 1 : 0] ?? 0;
				if (
					!Number.isFinite(line.natural + line.available + line.used) ||
					Math.abs(line.available - expected) > 0.01
				)
					throw new Error('参照实现的可用宽度或输出与输入不符');
				if (line.used > line.available + 0.5) over++;
				if (i === lines.length - 1) {
					if (i && [...line.text].filter((c) => /\p{L}/u.test(c)).length < 2) orphan++;
					continue;
				}
				wraps++;
				at += line.text.length;
				const mark = boundary(text, at, bounds);
				if (mark.split) split++;
				if (mark.stranded) stranded++;
				if (mark.paused) paused++;
				if (line.available - line.used > 0.75 * em) short++;
				// 净增加的宽度摊给所有字间位置。包括不能伸缩的接缝，不等同于最大字距。
				added.push(
					Math.max(0, line.used - line.natural) / em / Math.max(1, [...line.text].length - 1),
				);
			}
		},
		report() {
			const percent = (n: number, total = wraps) => `${((100 * n) / total).toFixed(2)}%`;
			added.sort((x, y) => x - y);
			return {
				段次: paragraphs,
				原文不符: missing,
				换行: wraps,
				拆词: percent(split),
				停顿旁孤字: percent(stranded),
				标点后换行: percent(paused),
				末行少于两字: percent(orphan, paragraphs - missing),
				摊宽P90: percent(added[Math.floor(wraps * 0.9)] ?? 0, 1),
				'摊宽逾5%': percent(added.filter((x) => x > 0.05 + 1e-6).length),
				右空: percent(short),
				超宽行数: over,
			};
		},
	};
}
const results = { hanline: collect(), hanjustify: collect(), 排字: collect() };
for (const words of chinese) {
	const text = words.join(''),
		bounds = boundaries(words),
		piece = set(text),
		em = piece.size,
		measure = (s: string) => piece.font.measure(s, em),
		prepared = prepareParagraph([{ ...piece, lang: 'zh-CN' }]);
	for (const columns of measures) {
		const width = columns * em,
			widths = [width - 2 * em, width];
		const first = hanline.layout(text, { em, width, lineWidths: widths, measure }),
			second = hanjustify.layout(text, measure, { width, lineLengths: widths }),
			own = planParagraph(prepared, { widths, starts: [2 * em, 0] });
		results.hanline.count(
			text,
			bounds,
			em,
			widths,
			first.lines.map((l, i) => ({
				text: l.text,
				natural: l.naturalWidth * em,
				// 去掉末行虚拟的伸展空白，保留可能发生的收紧。
				used: (i === first.lines.length - 1 ? Math.min(l.naturalWidth, l.width) : l.width) * em,
				available: l.target * em,
			})),
		);
		results.hanjustify.count(
			text,
			bounds,
			em,
			widths,
			second.lines.map((l) => ({
				text: l.text,
				natural: l.width,
				used: l.justifiedWidth,
				available: l.target,
			})),
		);
		results.排字.count(
			text,
			bounds,
			em,
			widths,
			own.lines.map((l) => ({
				text: text.slice(l.start.offset, l.end.fragment ? text.length : l.end.offset),
				natural: l.natural,
				used: l.used,
				available: l.available,
			})),
		);
	}
}
console.log(`中文 ${chinese.length} 段，${measures.join('、')} em，首行缩进 2 em`);
console.table(Object.fromEntries(Object.entries(results).map(([name, r]) => [name, r.report()])));
