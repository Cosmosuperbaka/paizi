/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分给出。 */
import { expect, it } from 'vitest';
import { paragraph, random, rendered, text } from '../fixtures/paragraph.ts';
import {
	explain,
	type Mode,
	type Plan,
	planParagraph,
	prepareParagraph,
	typeset,
} from './index.ts';
import { adjacency, Evaluation, evaluate, Geometry, type Goal, type Shape } from './line.ts';
import { readParagraph } from './prepare.ts';

/** 不剪枝地枚举全部断法，返回最小总代价。断点太多时放弃。 */
function exhaustive(fragments: Parameters<typeof readParagraph>[0], widths: number[], mode: Mode) {
	const p = readParagraph(fragments, {}),
		out = new Evaluation();
	let total = 0,
		first = 0;
	for (const a of p.sections) {
		const g = new Geometry(a, p),
			points = g.points(Math.min(...widths));
		if (points.length > 22) return;
		const goal: Goal = {
			mode,
			target: 0,
			indent: Math.max(0, widths.at(-1)! - widths[0]!),
		};
		if (mode === 'balance') return;
		let best = Infinity,
			lines = 0;
		const visit = (i: number, line: number, cost: number, upper?: Shape) => {
			if (cost >= best) return;
			if (i === points.length - 1) {
				best = cost;
				lines = line;
				return;
			}
			for (let j = i + 1; j < points.length; j++) {
				const s = points[i]!,
					e = points[j]!,
					width = widths[Math.min(first + line, widths.length - 1)]!;
				evaluate(g, s, e, width, goal, out);
				if (out.overflow && j > i + 1) continue;
				const lower = { s, e, x: out.looseness, ragged: out.ragged },
					own = out.cost;
				visit(j, line + 1, cost + own + (upper ? adjacency(g, upper, lower) : 0), lower);
			}
		};
		visit(0, 0, 0);
		total += best;
		first += lines;
	}
	return total;
}

it.each(['justify', 'ragged'] as const)(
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
			const best = exhaustive(fragments, widths, mode);
			if (best === undefined) continue;
			compared++;
			const plan = typeset(fragments, { widths, mode });
			expect(plan.cost, `第 ${i} 段`).toBeCloseTo(best, 6);
		}
		expect(compared).toBeGreaterThan(450);
	},
	60_000,
);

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
