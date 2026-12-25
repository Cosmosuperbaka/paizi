/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分或已检查的区间给出。 */
import {
	adjacency,
	Evaluation,
	evaluate,
	Geometry,
	type Goal,
	materialize,
	type Shape,
} from './line.ts';
import type { Fragment, LayoutOptions, Line, Plan, PrepareOptions } from './model.ts';
import { type Paragraph, readParagraph } from './prepare.ts';
import { joined, position } from './section.ts';

const data = Symbol('排版准备结果');
/** 准备好的段落，里面是什么只有规划时用得到。 */
export interface PreparedParagraph {
	readonly [data]: { paragraph: Paragraph; geometry: Geometry[] };
}
/** 切分文字、量宽、算好每处能不能断。同一份结果可以按不同的宽度反复规划。 */
export function prepareParagraph(
	fragments: readonly Fragment[],
	options: PrepareOptions = {},
): PreparedParagraph {
	const p = readParagraph(fragments, options);
	if (!(p.em > 0) || !Number.isFinite(p.em)) throw new RangeError('参考字号必须为正有限数');
	const { han, latin, ...shared } = p.params;
	for (const value of [shared, han, latin].flatMap((group) => Object.values(group).flat())) {
		if (typeof value === 'number' && (!Number.isFinite(value) || value < 0))
			throw new RangeError('排版参数须为非负有限数');
	}
	return { [data]: { paragraph: p, geometry: p.sections.map((a) => new Geometry(a, p)) } };
}

/** 逐个给出量过宽度的词与字，渲染端据此在真实版面里复核。 */
export function* measuredUnits(prepared: PreparedParagraph) {
	const { paragraph: p, geometry } = prepared[data];
	for (const { a } of geometry) {
		const wrapped = (i: number, seam: number) => !!a.blank[i] && joined(a, seam);
		for (const [start, end] of a.units) {
			const style = a.style[start]!;
			// 收窄的引号单独包一层，和两旁的字之间不再有字偶，原文里量到的宽度对不上。
			if (
				a.full[start] ||
				a.blank[start] ||
				wrapped(start - 1, start) ||
				wrapped(end, end) ||
				a.end[end - 1]! - a.at[start]! !== a.text.slice(start, end).join('').length
			)
				continue;
			yield {
				text: a.text.slice(start, end).join(''),
				style,
				start: position(p.offsets, a.at[start]!),
			};
		}
	}
}

interface Context {
	g: Geometry;
	points: number[];
	widths: readonly number[];
	goal: Goal;
	/** 第一行在 widths 里的位置，原有换行之后接着数。 */
	first: number;
}
const next = ({ widths }: Context, phase: number) => Math.min(phase + 1, widths.length - 1);

/** 从每个断点取放得下的最远一行，只用来给全局最优一个上界。 */
function greedy(c: Context) {
	const { g, points } = c,
		out = new Evaluation(),
		path = [0];
	let phase = c.first,
		i = 0;
	while (i < points.length - 1) {
		const s = points[i]!,
			width = c.widths[phase]!;
		let j = i + 1;
		while (j + 1 < points.length && g.least(s, points[j + 1]!) <= width + g.p.em) j++;
		for (; j > i + 1; j--) {
			evaluate(g, s, points[j]!, width, c.goal, out);
			if (!out.overflow) break;
		}
		path.push(j);
		i = j;
		phase = next(c, phase);
	}
	return path;
}

function price(c: Context, path: readonly number[]) {
	const out = new Evaluation();
	let phase = c.first,
		total = 0,
		upper: Shape | undefined;
	for (let k = 1; k < path.length; k++) {
		const s = c.points[path[k - 1]!]!,
			e = c.points[path[k]!]!;
		evaluate(c.g, s, e, c.widths[phase]!, c.goal, out);
		const line = { s, e, x: out.looseness, ragged: out.ragged };
		total += out.cost + (upper ? adjacency(c.g, upper, line) : 0);
		upper = line;
		phase = next(c, phase);
	}
	return total;
}

/**
 * 候选行，按起点状态归组。状态是「行宽档位 × 断点」：前几行宽度各不相同，各占一档，
 * 其余共用最后一档。只列放宽代价不超过 cap 的行，更短的行记在 rest 里，按代价恰为 cap 估下界。
 */
class Graph {
	readonly rows: number[][];
	/** 还没列出的最远终点，0 表示都列完了。 */
	readonly rest: Int32Array;
	readonly to: number[] = [];
	readonly cost: number[] = [];
	private readonly looseness: number[] = [];
	private readonly ragged: boolean[] = [];
	private readonly from: number[] = [];
	readonly stride: number;
	private readonly c: Context;
	private readonly out = new Evaluation();

	constructor(c: Context, cap: number) {
		const { g, points, widths, first } = c,
			m = points.length - 1,
			stride = m + 1;
		this.c = c;
		this.stride = stride;
		this.rows = Array.from({ length: widths.length * stride }, () => []);
		this.rest = new Int32Array(this.rows.length);
		const open = new Uint8Array(this.rows.length);
		open[first * stride] = 1;
		for (let phase = first; phase < widths.length; phase++) {
			const width = widths[phase]!,
				after = next(c, phase) * stride;
			let far = 0;
			for (let i = 0; i < m; i++) {
				const at = phase * stride + i;
				if (!open[at]) continue;
				far = Math.max(far, i + 1);
				while (far < m && g.least(points[i]!, points[far + 1]!) <= width + g.p.em) far++;
				let missed = 0;
				for (let j = far; j > i; j--) {
					open[after + j] = 1;
					if (missed > 1) continue;
					const { out } = this;
					evaluate(g, points[i]!, points[j]!, width, c.goal, out);
					if (out.overflow && j > i + 1) continue;
					// 只有放宽的代价随行变短而递增；收紧的行再贵也列进来，后面还有更合适的。
					if (out.looseness >= 0 && !out.overflow && out.strain > cap) {
						// 断词要补连字符，相邻两个断点的宽度偶尔会倒挂，多看一个再停。
						if (!missed++) this.rest[at] = j;
						continue;
					}
					this.add(at, i, j);
				}
			}
		}
	}
	private add(at: number, i: number, j: number) {
		const { out } = this;
		this.rows[at]!.push(this.to.length);
		this.from.push(i);
		this.to.push(j);
		this.cost.push(out.cost);
		this.looseness.push(out.looseness);
		this.ragged.push(out.ragged);
	}
	/** 补上当初没列、但按上下界算仍可能最优的行。 */
	extend(cap: number, head: Float64Array, tail: Float64Array, bound: number) {
		const { c, out, stride } = this;
		for (let at = 0; at < this.rows.length; at++) {
			const phase = Math.floor(at / stride),
				i = at % stride,
				after = next(c, phase) * stride;
			let missed = 0;
			for (let j = this.rest[at]!; j > i && missed < 2; j--) {
				if (head[at]! + cap + tail[after + j]! > bound) continue;
				evaluate(c.g, c.points[i]!, c.points[j]!, c.widths[phase]!, c.goal, out);
				if (head[at]! + out.strain > bound) missed++;
				else if (head[at]! + out.cost + tail[after + j]! <= bound) this.add(at, i, j);
			}
		}
	}
	shape(l: number): Shape {
		const { points } = this.c;
		return {
			s: points[this.from[l]!]!,
			e: points[this.to[l]!]!,
			x: this.looseness[l]!,
			ragged: this.ragged[l]!,
		};
	}
}

/**
 * 二阶动态规划：状态是整行，相邻两行的代价可以任意定义。先忽略相邻代价跑一遍前向与后向，
 * 得到每一行所在路径的下界，再用上界剪掉不可能最优的行，剩下的才逐对比较。
 */
function solve(c: Context) {
	const { g, points, first } = c,
		m = points.length - 1;
	if (m === 1) return [0, 1];
	let path = greedy(c),
		bound = price(c, path) + 1e-9;
	const cap = c.goal.mode === 'justify' ? Math.min(bound, 1) : bound,
		graph = new Graph(c, cap),
		{ rows, rest, to, cost, stride } = graph,
		states = rows.length,
		start = first * stride;
	const after = (at: number) => next(c, Math.floor(at / stride)) * stride;
	const head = new Float64Array(states).fill(Infinity),
		tail = new Float64Array(states).fill(Infinity),
		real = new Float64Array(states).fill(Infinity),
		choice = new Int32Array(states).fill(-1);
	head[start] = 0;
	for (let at = start; at < states; at++) {
		if (head[at] === Infinity) continue;
		const base = after(at);
		for (const l of rows[at]!)
			head[base + to[l]!] = Math.min(head[base + to[l]!]!, head[at]! + cost[l]!);
		for (let j = rest[at]!; j > at % stride; j--)
			head[base + j] = Math.min(head[base + j]!, head[at]! + cap);
	}
	for (let at = states - 1; at >= start; at--) {
		if (at % stride === m) {
			tail[at] = real[at] = 0;
			continue;
		}
		const base = after(at);
		for (const l of rows[at]!) {
			const end = base + to[l]!;
			tail[at] = Math.min(tail[at]!, cost[l]! + tail[end]!);
			if (cost[l]! + real[end]! < real[at]!) {
				real[at] = cost[l]! + real[end]!;
				choice[at] = l;
			}
		}
		for (let j = rest[at]!; j > at % stride; j--)
			tail[at] = Math.min(tail[at]!, cap + tail[base + j]!);
	}
	if (real[start]! < Infinity) {
		const relaxed = [0];
		for (let at = start; at % stride !== m; ) {
			const l = choice[at]!;
			relaxed.push(to[l]!);
			at = after(at) + to[l]!;
		}
		const value = price(c, relaxed) + 1e-9;
		if (value < bound) {
			bound = value;
			path = relaxed;
		}
	}
	if (bound > cap) graph.extend(cap, head, tail, bound);

	const best = new Float64Array(cost.length).fill(Infinity),
		previous = new Int32Array(cost.length).fill(-1),
		incoming = new Map<number, number[]>();
	let winner = -1;
	for (let at = start; at < states; at++) {
		const base = after(at),
			uppers = incoming.get(at);
		if (at !== start && !uppers) continue;
		for (const l of rows[at]!) {
			const end = base + to[l]!,
				floor = cost[l]! + tail[end]!;
			if (head[at]! + floor > bound) continue;
			if (at === start) best[l] = cost[l]!;
			else {
				const lower = graph.shape(l);
				for (const u of uppers!) {
					// uppers 按到达代价升序，后面的更贵，连相邻代价都不用算。
					if (best[u]! + cost[l]! >= best[l]! || best[u]! + floor > bound) break;
					const value = best[u]! + cost[l]! + adjacency(g, graph.shape(u), lower);
					if (value < best[l]!) {
						best[l] = value;
						previous[l] = u;
					}
				}
			}
			if (best[l] === Infinity) continue;
			if (to[l] === m) {
				if (winner < 0 || best[l]! < best[winner]!) winner = l;
				continue;
			}
			const row = incoming.get(end);
			if (!row) incoming.set(end, [l]);
			else {
				let k = row.length;
				while (k && best[row[k - 1]!]! > best[l]!) k--;
				row.splice(k, 0, l);
			}
		}
	}
	if (winner < 0 || best[winner]! > bound) return path;
	const result: number[] = [];
	for (let l = winner; l >= 0; l = previous[l]!) result.push(to[l]!);
	result.push(0);
	return result.reverse();
}

export interface LineFit {
	/** 渲染端量到某一行比规划宽了多少，按行号给出，只重新分配间距，不改断行。 */
	corrections?: readonly number[];
	/** 沿用上一次的断行。 */
	keep?: Plan;
}

/** 按给定的行宽断行。widths 必须非空，每项均为非负有限数，否则抛出 RangeError。 */
export function planParagraph(
	prepared: PreparedParagraph,
	options: LayoutOptions,
	fit: LineFit = {},
): Plan {
	const { paragraph: p, geometry } = prepared[data],
		mode = options.mode ?? 'justify';
	const widths = typeof options.widths === 'number' ? [options.widths] : [...options.widths];
	if (!widths.length || widths.some((w) => !Number.isFinite(w) || w < 0))
		throw new RangeError('行宽须为非负有限数');
	while (widths.length > 1 && widths.at(-1) === widths.at(-2)) widths.pop();
	const narrowest = Math.min(...widths),
		out = new Evaluation(),
		lines: Line[] = [];
	let kept = 0;
	for (const g of geometry) {
		const c: Context = {
			g,
			points: g.points(narrowest),
			widths,
			goal: { mode, target: 0, indent: Math.max(0, widths.at(-1)! - widths[0]!) },
			first: Math.min(lines.length, widths.length - 1),
		};
		if (mode === 'balance') c.goal.target = g.natural[g.a.text.length]! / (greedy(c).length - 1);
		let cuts: number[];
		if (fit.keep) {
			// 断行不变时直接从上一次的结果取回断点。
			cuts = [0];
			for (; kept < fit.keep.lines.length; kept++) {
				const { end, break: kind } = fit.keep.lines[kept]!,
					at = p.offsets[end.fragment]! + end.offset;
				if (kind !== 'wrap') {
					cuts.push(g.a.text.length);
					kept++;
					break;
				}
				cuts.push(g.a.cut.indexOf(at, cuts.at(-1)! + 1));
			}
		} else cuts = solve(c).map((at) => c.points[at]!);
		let upper: Shape | undefined;
		for (let k = 1; k < cuts.length; k++) {
			const s = cuts[k - 1]!,
				e = cuts[k]!,
				width = widths[Math.min(lines.length, widths.length - 1)]!;
			const line = materialize(
				g,
				s,
				e,
				width,
				c.goal,
				upper,
				fit.corrections?.[lines.length],
				fit.keep?.lines[lines.length]?.tracking,
			);
			evaluate(g, s, e, width, c.goal, out);
			const lower: Shape = { s, e, x: out.looseness, ragged: out.ragged };
			lines.push({ ...line, pairCost: upper ? adjacency(g, upper, lower) : 0 });
			upper = lower;
		}
	}
	return {
		fragments: p.fragments,
		lines,
		cost: lines.reduce((sum, line) => sum + line.cost + line.pairCost, 0),
	};
}

/** 一次完成准备与规划。行宽非法时与 planParagraph 一样抛出 RangeError。 */
export function typeset(
	fragments: readonly Fragment[],
	options: PrepareOptions & LayoutOptions,
): Plan {
	return planParagraph(prepareParagraph(fragments, options), options);
}
