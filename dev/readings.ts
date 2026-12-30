import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Line } from '../src/index.ts';

const read = (name: string) =>
	readFileSync(join(import.meta.dirname, 'texts', name), 'utf8')
		.trim()
		.split(/\r?\n/u);

// 原始摘录里还有站点说明、版权期限和作者介绍。保留来源记录，只拿正文做比较。
const zh = read('chinese.txt'),
	en = read('english.txt');
if (zh.length !== 124 || en.length !== 92)
	throw new Error('样文行数有变，请核对各篇正文的起止位置');
export const books = {
	背影: zh.slice(0, 6),
	春: zh.slice(7, 12),
	故乡: zh.slice(13, 46),
	荷塘月色: zh.slice(49, 58),
	孔乙己: zh.slice(59, 70),
	祝福: zh.slice(74, 123),
};
export const chinese = Object.values(books)
	.flat()
	.map((line) => line.split(' '));
export const english = en;

/** 只标注少数希望连在一起的词组或数值。去掉成对的标记，保留原本的中西文空格。 */
export function markedPassages() {
	return read('mixed.txt').map((raw) => {
		const targets: { start: number; end: number; quantity: boolean }[] = [];
		const text = raw.replace(
			/【([^【】〔〕]+)】|〔([^【】〔〕]+)〕/gu,
			(match, _, amount, at: number) => {
				const start = at - targets.length * 2;
				targets.push({ start, end: start + match.length - 2, quantity: !!amount });
				return match.slice(1, -1);
			},
		);
		if (/[【】〔〕]/u.test(text) || !targets.length)
			throw new Error(`混排样文的标记不完整：${raw}`);
		return { text, targets };
	});
}

/** 独立标注的词界，偏移和 DOM Range 一样按 UTF-16 计数。 */
export function boundaries(words: readonly string[]) {
	let at = 0;
	return new Set(words.map((word) => (at += word.length)));
}

/**
 * 单一文字片段的行均词距倍数。与浏览器内的量法一致，从前一字母的起点量到下一个，
 * 扣掉前一个字母的自然宽度，计入两处字距。没有词间空格的行另计。
 */
export function visibleSpace(text: string, line: Line, space: number) {
	const run = (offset: number) =>
		line.runs.find((r) => r.start.offset <= offset && r.end.offset > offset);
	let total = 0,
		count = 0;
	for (let i = line.start.offset + 1; i < line.end.offset - 1; i++) {
		if (text[i] !== ' ') continue;
		const here = run(i);
		total += 1 + ((here?.word ?? 0) + (here?.letter ?? 0) + (run(i - 1)?.letter ?? 0)) / space;
		count++;
	}
	return count ? total / count : undefined;
}

/** 只看实测坐标，求连续若干行的空白交集。方向以每行水平偏移多少 em 表示。 */
export function rivers(laid: { rows: { slots: [number, number][] }[] }[], span: number, slope = 0) {
	let total = 0,
		count = 0,
		area = 0;
	for (const { rows } of laid)
		for (let i = span - 1; i < rows.length; i++) {
			total++;
			let common = rows[i]?.slots ?? [];
			for (let j = 1; j < span && common.length; j++) {
				const next: [number, number][] = [];
				for (const [a, b] of common)
					for (const [c, d] of rows[i - j]?.slots ?? []) {
						const l = Math.max(a, c + j * slope),
							r = Math.min(b, d + j * slope);
						if (r > l) next.push([l, r]);
					}
				common = next;
			}
			for (const [a, b] of common) {
				area += b - a;
				if (b - a >= 0.1) count++;
			}
		}
	return { count, area, total };
}

/** 固定横坐标上连续空了 n 行（n ≥ 3），会落进 n−2 个三行组和 n−3 个四行组。
 * 两个总宽相减，每段连续空白就只算一次。先相减再取整，不受计数门槛影响。 */
export function straightRivers(laid: { rows: { slots: [number, number][] }[] }[]) {
	const three = rivers(laid, 3),
		four = rivers(laid, 4);
	return {
		三行组: three.total,
		三行白缝: three.count,
		三行共宽: Number(three.area.toFixed(2)),
		四行白缝: four.count,
		去重共宽: Number((three.area - four.area).toFixed(2)),
	};
}

/** 只读原文和实际断点，不读取引擎自己给出的规则。英文用单词清单，中文只看主要停顿。 */
export function boundary(text: string, end: number, bounds?: ReadonlySet<number>) {
	const left = text.slice(Math.max(0, end - 18), end),
		right = text.slice(end, end + 8);
	return {
		split: /\p{L}$/u.test(left) && /^\p{L}/u.test(right) && !bounds?.has(end),
		paused: /[，。！？；：、…—][」』”’）》]*$/u.test(left),
		stranded:
			/\p{Script=Han}$/u.test(left) &&
			/^\p{Script=Han}/u.test(right) &&
			(/[，。！？；：][」』”’）》]*[「『“‘（《]*\p{Script=Han}$/u.test(left) ||
				/^\p{Script=Han}[」』”’）》]*[，。！？；：]/u.test(right)),
		weak: /(?:^|\s|[“(])(?:the|an|a|to|of|my|his|her|their|our|your|its) $/iu.test(left),
	};
}
