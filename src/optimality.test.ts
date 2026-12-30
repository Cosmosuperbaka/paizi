/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分给出。 */
import { expect, it } from 'vitest';
import { edge, paragraph, random, rendered, text } from '../fixtures/paragraph.ts';
import {
	explain,
	type Mode,
	type Plan,
	type PrepareOptions,
	planParagraph,
	prepareParagraph,
	typeset,
} from './index.ts';
import { adjacency, Evaluation, evaluate, Geometry, type Goal, type Shape } from './line.ts';
import { readParagraph } from './prepare.ts';

/** 不剪枝地枚举全部断法，返回最小总代价。断点太多时放弃。 */
function exhaustive(
	fragments: Parameters<typeof readParagraph>[0],
	widths: number[],
	mode: Mode,
	starts: number[],
	options: PrepareOptions = {},
) {
	const p = readParagraph(fragments, options),
		out = new Evaluation();
	let total = 0,
		first = 0;
	for (const a of p.sections) {
		const g = new Geometry(a, p),
			points = g.points(Math.min(...widths), mode);
		if (points.length > 22) return;
		const goal: Goal = {
			mode,
			target: 0,
			indent: Math.max(0, starts[0]! - starts.at(-1)!),
		};
		const widthAt = (line: number) => widths[Math.min(first + line, widths.length - 1)]!;
		let count = Infinity,
			bad = Infinity;
		if (mode === 'balance') {
			// 分两轮独立枚举。先比放不下的行数，再比总行数，连最窄一行放不下整块的情形也核对。
			const shortest = (i: number, line: number, overflow: number) => {
				if (overflow > bad || (overflow === bad && line >= count)) return;
				if (i === points.length - 1) {
					count = line;
					bad = overflow;
					return;
				}
				for (let j = points.length - 1; j > i; j--) {
					evaluate(g, points[i]!, points[j]!, widthAt(line), goal, out);
					if (!out.overflow || j === i + 1)
						shortest(j, line + 1, overflow + Number(!!out.overflow));
				}
			};
			shortest(0, 0, 0);
			let spare = -g.natural[a.text.length]!;
			for (let i = 0; i < count; i++) spare += widthAt(i);
			goal.target = Math.max(0, spare / count);
		}
		let best = Infinity,
			lines = 0;
		const visit = (i: number, line: number, cost: number, overflow: number, upper?: Shape) => {
			if (cost >= best || line > count || overflow > bad) return;
			if (i === points.length - 1) {
				best = cost;
				lines = line;
				return;
			}
			for (let j = i + 1; j < points.length; j++) {
				const s = points[i]!,
					e = points[j]!,
					width = widthAt(line);
				evaluate(g, s, e, width, goal, out);
				if (out.overflow && j > i + 1) continue;
				const lower = {
						s,
						e,
						x: out.looseness,
						ragged: out.ragged,
						start: starts[Math.min(first + line, starts.length - 1)]!,
						followWidth: mode === 'justify' ? width : 0,
					},
					own = out.cost;
				visit(
					j,
					line + 1,
					cost + own + (upper ? adjacency(g, upper, lower) : 0),
					overflow + Number(!!out.overflow),
					lower,
				);
			}
		};
		visit(0, 0, 0, 0);
		total += best;
		first += lines;
	}
	return total;
}

it.each(['justify', 'ragged', 'balance'] as const)(
	'%s：随机短段与逐一枚举的最小代价一致',
	(mode) => {
		const source = random(mode.length);
		let compared = 0;
		for (let i = 0; i < 700; i++) {
			// 中文、西文各半：两套代价都要查到。
			const fragments =
				i % 2
					? paragraph(source)
					: [
							text(
								Array.from({ length: 8 + source.int(8) }, () =>
									source.pick(['the', 'river', 'was', 'a', 'lantern,', 'burning', 'on', 'still']),
								).join(' '),
							),
						];
			const full = 45 + source.int(70),
				widths = source.next() < 0.5 ? [full] : [full - 20, full];
			const starts = i % 4 === 0 ? [9, 15, 0] : [full - widths[0]!, 0];
			const best = exhaustive(fragments, widths, mode, starts);
			if (best === undefined) continue;
			compared++;
			const plan = typeset(fragments, { widths, mode, starts });
			expect(plan.cost, `第 ${i} 段`).toBeCloseTo(best, 6);
		}
		expect(compared).toBeGreaterThan(450);
	},
	60_000,
);

it.each(['justify', 'ragged', 'balance'] as const)(
	'%s：中途看似放不下，闭合行内元素后恰好能排两行',
	(mode) => {
		const content = [
			text('甲乙丙'),
			edge('start', 40, true),
			text('丁戊'),
			edge('end', -40, true),
			text('己庚辛壬癸'),
		];
		const plan = typeset(content, { widths: 50, mode, words: null });
		expect(plan.lines.map((line) => line.natural)).toEqual([50, 50]);
		expect(plan.cost).toBeCloseTo(exhaustive(content, [50], mode, [0], { words: null })!, 7);
	},
);

it.each(['justify', 'ragged', 'balance'] as const)(
	'%s：字宽倒挂、连字符和术语并存时仍与全枚举一致',
	(mode) => {
		const rng = random(741);
		const options: PrepareOptions = {
			terms: ['甲乙', '丙丁', 'open sky'],
			hyphenate: (word) => (word.length > 3 ? [1, 2, 3] : []),
		};
		for (let i = 0; i < 250; i++) {
			const shift = rng.int(60) - 15;
			const pieces = [
				text(rng.pick(['甲乙', 'open sky ', 'hi ', '甲，乙'])),
				edge('start', shift, true),
				text(rng.pick(['丁丙', '甲乙丙丁', 'green', '甲，乙。'])),
				edge('end', rng.int(25) - shift, true),
				text(rng.pick(['山水，丙丁甲。', ' open sky', '山河湖海', '甲乙丙丁，甲'])),
			];
			const widths = [rng.int(60) + 10, rng.int(60) + 15],
				starts = [rng.int(18), 0];
			const best = exhaustive(pieces, widths, mode, starts, options);
			expect(typeset(pieces, { ...options, widths, starts, mode }).cost, `第 ${i} 段`).toBeCloseTo(
				best!,
				6,
			);
		}
	},
);

it('标题遇到很宽的版心，不为每对断点留一条候选行', () => {
	const value = '一二三四五六七八九十'.repeat(500);
	const plan = typeset([text(value)], { widths: 25_100, mode: 'balance', words: null });
	expect(plan.lines).toHaveLength(2);
	expect(plan.lines[0]?.end.offset).toBe(2500);
});

function covers(plan: Plan) {
	expect(plan.lines[0]!.start).toEqual({ fragment: 0, offset: 0 });
	plan.lines.forEach((line, i) => {
		const next = plan.lines[i + 1];
		if (next) expect(next.start).toEqual(line.end);
		else expect(line.end).toEqual({ fragment: plan.fragments.length, offset: 0 });
	});
}

it('随机段落：各行首尾相接，按浏览器的算法重算的行宽与规划一致', () => {
	const source = random(7);
	for (let i = 0; i < 1500; i++) {
		const fragments = paragraph(source, 4 + source.int(30)),
			full = 60 + source.int(200),
			mode = source.pick(['justify', 'justify', 'ragged', 'balance'] as const);
		const plan = typeset(fragments, { widths: [full - source.int(30), full], mode });
		covers(plan);
		for (const line of plan.lines) {
			expect(rendered(plan, line), `第 ${i} 段\n${explain(plan)}`).toBeCloseTo(
				line.used + line.outdent - (line.hyphen ? 5 - line.hyphen.outdent : 0),
				4,
			);
			if (!line.overflow) expect(line.used).toBeLessThanOrEqual(line.available + 0.021);
		}
	}
});

it('西文补偿以后行宽仍和规划一致，拉满翻成留白、只有一个词的行也一样', () => {
	const source = random(5),
		words = ['of', 'the river', 'lantern,', 'typography', 'internationalization', 'embankment'];
	let flipped = 0,
		alone = 0;
	for (let i = 0; i < 1500; i++) {
		const value = Array.from({ length: 6 + source.int(9) }, () => source.pick(words)).join(' '),
			prepared = prepareParagraph([text(value, { size: 18 })]),
			widths = 120 + source.next() * 400,
			before = planParagraph(prepared, { widths }),
			// 有的差额正好等于余量，这一行就从拉满变成刚好放满。
			corrections = before.lines.map(({ available, natural }) =>
				i % 5 ? (source.next() - 0.5) * 2 : available - natural,
			);
		const after = planParagraph(prepared, { widths }, { keep: before, corrections });
		after.lines.slice(0, -1).forEach((line, n) => {
			const last = before.lines[n]!;
			if (line.overflow || last.overflow) return;
			if (last.used === last.available && line.used < line.available - 1) {
				flipped++;
				expect(line.tracking).toBe(0);
			}
			if (line.tracking && !value.slice(line.start.offset, line.end.offset - 1).includes(' '))
				alone++;
			const error = rendered(after, line) - line.outdent - (line.used - corrections[n]!);
			expect(Math.abs(error), `第 ${i} 段第 ${n} 行`).toBeLessThan(0.021);
		});
	}
	expect(flipped).toBeGreaterThan(5);
	expect(alone).toBeGreaterThan(5);
});

it('一像素多的字偶误差分给几处汉字缝，每处最多调整四十分之一字宽', () => {
	const prepared = prepareParagraph([text('甲乙丙丁戊己庚辛壬癸'.repeat(2), { size: 18 })]);
	const options = { widths: 180 },
		keep = planParagraph(prepared, options);
	for (const delta of [-1.25, 1.25]) {
		const plan = planParagraph(prepared, options, { keep, corrections: [delta] });
		const line = plan.lines[0]!,
			nudges = line.runs.filter(({ before }) => before);
		expect(nudges).toHaveLength(3);
		for (const run of nudges) expect(Math.abs(run.before)).toBeLessThanOrEqual(18 / 40);
		expect(rendered(plan, line)).toBeCloseTo(180 - delta, 6);
	}
});

it('实测差额写回后断行不变，宽度按差额收回', () => {
	const prepared = prepareParagraph([
		text(
			'傍晚的风从江面上吹过来，带着一点潮湿的气味。岸边的灯一盏一盏亮起，远处 Python 船鸣了一声笛。',
		),
	]);
	const before = planParagraph(prepared, { widths: 132 });
	for (const amount of [0.4, -0.3, 1.5]) {
		const after = planParagraph(
			prepared,
			{ widths: 132 },
			{ keep: before, corrections: before.lines.map(() => amount) },
		);
		expect(after.lines.map((line) => line.end)).toEqual(before.lines.map((line) => line.end));
		after.lines.slice(0, -1).forEach((line, i) => {
			expect(line.used).toBeCloseTo(before.lines[i]!.used, 6);
			expect(rendered(after, line) - line.outdent).toBeCloseTo(line.used - amount, 4);
		});
	}
});
