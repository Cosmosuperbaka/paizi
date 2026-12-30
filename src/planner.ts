/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分或已检查的区间给出。 */
import {
	adjacency,
	Evaluation,
	endAt,
	evaluate,
	Geometry,
	type Goal,
	materialize,
	type Shape,
	startAt,
} from './line.ts';
import type { Fragment, LayoutOptions, Line, Plan, PrepareOptions } from './model.ts';
import { type Paragraph, readParagraph } from './prepare.ts';
import { separate } from './rivers.ts';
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
	if (shared.wordMin > 1) throw new RangeError('词距下限不能大于自然宽度');
	if (shared.squeeze.length !== 4 || han.shortfall.length !== 2 || latin.shortfall.length !== 2)
		throw new RangeError('挤压权重须有四项，留白代价须有两项');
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
	starts: readonly number[];
	goal: Goal;
	/** 第一行在 widths 里的位置，原有换行之后接着数。 */
	first: number;
}
const next = ({ widths }: Context, phase: number) => Math.min(phase + 1, widths.length - 1);

function shape(c: Context, phase: number, s: number, e: number, x: number, ragged: boolean): Shape {
	return {
		s,
		e,
		x,
		ragged,
		start: c.starts[phase]!,
		followWidth: c.goal.mode === 'justify' ? c.widths[phase]! : 0,
	};
}

/** 标题对齐每行的余白。缩进和浮动占去的宽度不算余白，原文里的换行另起一组。 */
function balanceTarget({ widths, first, g, goal }: Context, count: number) {
	let spare = -g.natural[g.a.text.length]!;
	for (let i = 0; i < count; i++) spare += widths[Math.min(first + i, widths.length - 1)]!;
	goal.target = Math.max(0, spare / count);
}

/**
 * 从每个断点到段尾最少还要几行。行尾外凸和断词补上的连字符会使相邻两个终点的宽度倒挂，
 * 所以按实际右缘排序。从后向前每次加入一个可达终点，用树状数组查询放得下的终点中最少的行数。
 * 每次超宽另加 stride，比任意多行都贵；余数才是真正的行数。全程不存储落选的行。
 */
function remaining(c: Context) {
	const { g, points, widths, first } = c,
		stride = points.length,
		m = stride - 1;
	const ends = points.map((e, i) => (i ? endAt(g, e) : -Infinity));
	const order = Array.from(points.keys()).sort((a, b) => ends[a]! - ends[b]!);
	const rank = new Int32Array(stride);
	order.forEach((end, i) => {
		rank[end] = i;
	});
	const steps = new Float64Array(widths.length * stride),
		tree = new Float64Array(stride);
	for (let phase = widths.length - 1; phase >= first; phase--) {
		const base = phase * stride,
			after = next(c, phase) * stride,
			width = widths[phase]!;
		tree.fill(Infinity);
		for (let i = m - 1; i >= 0; i--) {
			const suffix = steps[after + i + 1]!;
			for (let k = rank[i + 1]!; k > 0 && k <= m; k += k & -k) tree[k] = Math.min(tree[k]!, suffix);
			const left = startAt(g, points[i]!);
			let lo = 0,
				hi = stride;
			while (lo + 1 < hi) {
				const mid = (lo + hi) >>> 1;
				if (ends[order[mid]!]! - left - width <= g.p.params.tolerance) lo = mid;
				else hi = mid;
			}
			let best = suffix + stride;
			for (let k = lo; k; k -= k & -k) best = Math.min(best, tree[k]!);
			steps[base + i] = 1 + best;
		}
	}
	balanceTarget(c, steps[first * stride]! % stride);
	return steps;
}

/**
 * 行的自然宽度随终点偶尔会变小。负边距、标点外凸和补连字符都可能造成倒挂。
 * 向右找最长行时，用所有更远终点里最小的右缘下界。反过来枚举短行时，只有当前终点
 * 的右缘、可摊余白和可动字距同时不小于此前每个终点，才能用它的放宽代价挡住更短的行。
 */
class Bounds {
	readonly left: Float64Array;
	readonly right: Float64Array;
	readonly dominates: Uint8Array;
	constructor({ g, points, goal }: Context) {
		const n = points.length,
			justify = goal.mode === 'justify';
		this.left = new Float64Array(n);
		this.right = new Float64Array(n);
		this.dominates = new Uint8Array(n);
		let cap = 0,
			edge = -Infinity,
			air = -Infinity,
			letters = -Infinity;
		for (let i = 0; i < n; i++) {
			const at = points[i]!;
			if (i) {
				// 每级只计正增量，任意一段的差都不小于这一段可收的量。首尾还收不掉的部分
				// 可以多计，少计则会错过刚好放得下的行。
				if (justify)
					for (const prefix of g.caps) cap += Math.max(0, prefix[at]! - prefix[points[i - 1]!]!);
				const end = endAt(g, at);
				this.right[i] = end - cap;
				edge = Math.max(edge, end);
				air = Math.max(air, g.air[at]!);
				letters = Math.max(letters, g.glyphs[at]!);
				if (end >= edge && (!justify || (g.air[at]! >= air && g.glyphs[at]! >= letters)))
					this.dominates[i] = 1;
			}
			if (i + 1 === n) break;
			const joint = g.adjacent[at]!;
			const extra = justify
				? Math.max(0, -g.gapCap[at]!) +
					Math.max(0, -g.tight * g.lead[at]!) +
					(joint ? g.half[joint < 0 ? at - 1 : at]! : 0)
				: 0;
			this.left[i] = startAt(g, at) - cap + extra + g.p.params.tolerance + 1e-7;
		}
		for (let i = n - 2; i > 0; i--) this.right[i] = Math.min(this.right[i]!, this.right[i + 1]!);
	}
	farthest(i: number, width: number, from = i + 1) {
		const limit = this.left[i]! + width;
		let j = Math.max(i + 1, from);
		while (j + 1 < this.right.length && this.right[j + 1]! <= limit) j++;
		return j;
	}
}

/** 从每个断点取放得下的最远一行，只用来给全局最优一个上界。 */
function greedy(c: Context, bounds: Bounds) {
	const { g, points } = c,
		out = new Evaluation(),
		path = [0];
	let phase = c.first,
		i = 0;
	while (i < points.length - 1) {
		const s = points[i]!,
			width = c.widths[phase]!;
		let j = bounds.farthest(i, width);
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
		const line = shape(c, phase, s, e, out.looseness, out.ragged);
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

	constructor(c: Context, cap: number, bounds: Bounds | undefined) {
		const { g, points, widths, first } = c,
			m = points.length - 1,
			stride = m + 1;
		this.c = c;
		this.stride = stride;
		this.rows = Array.from({ length: widths.length * stride }, () => []);
		this.rest = new Int32Array(this.rows.length);
		const open = new Uint8Array(this.rows.length);
		open[first * stride] = 1;
		if (!bounds) {
			this.balance(open);
			return;
		}
		for (let phase = first; phase < widths.length; phase++) {
			const width = widths[phase]!,
				after = next(c, phase) * stride;
			let far = 0;
			for (let i = 0; i < m; i++) {
				const at = phase * stride + i;
				if (!open[at]) continue;
				far = bounds.farthest(i, width, far);
				// 后面补列的短行也会抵达这些断点，先把它们都打开。
				open.fill(1, after + i + 1, after + far + 1);
				for (let j = far; j > i; j--) {
					const { out } = this;
					evaluate(g, points[i]!, points[j]!, width, c.goal, out);
					if (out.overflow && j > i + 1) continue;
					// 只有放宽的代价随行变短而递增；收紧的行再贵也列进来，后面还有更合适的。
					if (out.stretchFloor > cap && bounds.dominates[j]) {
						this.rest[at] = j;
						break;
					}
					this.add(at, j);
				}
			}
		}
	}
	private add(at: number, j: number) {
		const { out } = this;
		this.rows[at]!.push(this.to.length);
		this.from.push(at);
		this.to.push(j);
		this.cost.push(out.cost);
		this.looseness.push(out.looseness);
		this.ragged.push(out.ragged);
	}
	/** 只给确实能用最少行数到达段尾的走法建图，均衡代价也只需算这一遍。 */
	private balance(open: Uint8Array) {
		const { stride, c, out } = this,
			{ g, points, widths, first } = c,
			steps = remaining(c);
		for (let phase = first; phase < widths.length; phase++) {
			const after = next(c, phase) * stride,
				width = widths[phase]!,
				groups = new Map<number, number[]>();
			for (let j = stride - 1; j > 0; j--) {
				const count = steps[after + j]!,
					row = groups.get(count);
				if (row) row.push(j);
				else groups.set(count, [j]);
			}
			for (let i = 0; i < stride - 1; i++) {
				const at = phase * stride + i;
				if (!open[at]) continue;
				const rest = steps[at]! - 1;
				for (const j of groups.get(rest) ?? []) {
					if (j <= i) break;
					evaluate(g, points[i]!, points[j]!, width, c.goal, out);
					if (out.overflow) continue;
					this.add(at, j);
					open[after + j] = 1;
				}
				if (steps[after + i + 1]! + stride === rest) {
					evaluate(g, points[i]!, points[i + 1]!, width, c.goal, out);
					this.add(at, i + 1);
					open[after + i + 1] = 1;
				}
			}
		}
	}
	/** 补上当初没列、但按上下界算仍可能最优的行。 */
	extend(cap: number, head: Float64Array, tail: Float64Array, bound: number, bounds: Bounds) {
		const { c, out, stride } = this;
		for (let at = 0; at < this.rows.length; at++) {
			const phase = Math.floor(at / stride),
				i = at % stride,
				after = next(c, phase) * stride;
			for (let j = this.rest[at]!; j > i; j--) {
				if (head[at]! + cap + tail[after + j]! > bound) continue;
				evaluate(c.g, c.points[i]!, c.points[j]!, c.widths[phase]!, c.goal, out);
				if (head[at]! + out.stretchFloor > bound && bounds.dominates[j]) break;
				if (head[at]! + out.cost + tail[after + j]! <= bound) this.add(at, j);
			}
		}
	}
	shape(l: number): Shape {
		const { points } = this.c,
			at = this.from[l]!;
		return shape(
			this.c,
			Math.floor(at / this.stride),
			points[at % this.stride]!,
			points[this.to[l]!]!,
			this.looseness[l]!,
			this.ragged[l]!,
		);
	}
}

/**
 * 二阶动态规划：状态是整行，相邻两行的代价可以任意定义。先忽略相邻代价跑一遍前向与后向，
 * 得到每一行所在路径的下界，再用上界剪掉不可能最优的行，剩下的才逐对比较。
 */
function solve(c: Context) {
	const { g, points, first } = c,
		m = points.length - 1,
		balanced = c.goal.mode === 'balance';
	if (m === 1 || endAt(g, points[m]!) - startAt(g, 0) <= c.widths[first]!) {
		if (balanced) balanceTarget(c, 1);
		return [0, m];
	}
	const bounds = balanced ? undefined : new Bounds(c);
	let path = bounds ? greedy(c, bounds) : [0, m],
		bound = balanced ? Infinity : price(c, path) + 1e-9;
	const cap = c.goal.mode === 'justify' ? Math.min(bound, 1) : bound,
		graph = new Graph(c, cap, bounds),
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
	if (bounds && bound > cap) graph.extend(cap, head, tail, bound, bounds);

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
	const starts = [...(options.starts ?? [0])];
	if (!starts.length || starts.some((value) => !Number.isFinite(value)))
		throw new RangeError('行起点须为有限数');
	if (fit.corrections?.some((value) => !Number.isFinite(value)))
		throw new RangeError('行宽补偿须为有限数');
	if (fit.keep && fit.keep.fragments !== p.fragments) {
		const previous = fit.keep.fragments;
		if (
			previous.length !== p.fragments.length ||
			p.fragments.some((item, i) => {
				const old = previous[i];
				return (
					old?.kind !== item.kind ||
					(item.kind === 'text' && old.kind === 'text' && item.text !== old.text)
				);
			})
		)
			throw new RangeError('沿用的断行来自不同的原文');
	}
	const indent = Math.max(
		0,
		options.starts ? starts[0]! - starts.at(-1)! : widths.at(-1)! - widths[0]!,
	);
	// 物理行至多每个字素占一行。多给的档位不能迫使短段落分配巨大的状态表。
	const max = geometry.reduce((sum, g) => sum + g.a.text.length, 0);
	if (widths.length > max) widths.length = max;
	if (starts.length > max) starts.length = max;
	while (starts.length < widths.length) starts.push(starts.at(-1)!);
	while (widths.length < starts.length) widths.push(widths.at(-1)!);
	while (widths.length > 1 && widths.at(-1) === widths.at(-2) && starts.at(-1) === starts.at(-2)) {
		widths.pop();
		starts.pop();
	}
	const narrowest = widths.reduce((small, width) => Math.min(small, width)),
		out = new Evaluation(),
		lines: Line[] = [];
	let kept = 0;
	for (const g of geometry) {
		const c: Context = {
			g,
			points: g.points(narrowest, mode),
			widths,
			starts,
			goal: { mode, target: 0, indent },
			first: Math.min(lines.length, widths.length - 1),
		};
		let cuts: number[];
		if (fit.keep) {
			// 断行不变时直接从上一次的结果取回断点。
			cuts = [0];
			let from = g.a.begin;
			for (; kept < fit.keep.lines.length; kept++) {
				const { start, end, break: kind, tracking } = fit.keep.lines[kept]!,
					at = p.offsets[end.fragment]! + end.offset,
					begin = position(p.offsets, from),
					stop = position(p.offsets, at);
				if (
					start.fragment !== begin.fragment ||
					start.offset !== begin.offset ||
					end.fragment !== stop.fragment ||
					end.offset !== stop.offset ||
					!Number.isFinite(tracking)
				)
					throw new RangeError('沿用的行首尾不连续，或字距无效');
				if (kind !== 'wrap') {
					if (at !== g.a.limit || kind !== (g.a.hard ? 'source' : 'end'))
						throw new RangeError('沿用的段落边界与原文不符');
					cuts.push(g.a.text.length);
					kept++;
					break;
				}
				const cut = g.a.cut.indexOf(at, cuts.at(-1)! + 1);
				if (cut < 0 || !g.legal[cut]) throw new RangeError('沿用的断点与原文不符');
				cuts.push(cut);
				from = at;
			}
			if (cuts.at(-1) !== g.a.text.length) throw new RangeError('沿用的断行不完整');
			if (mode === 'balance') balanceTarget(c, cuts.length - 1);
		} else cuts = solve(c).map((at) => c.points[at]!);
		let upper: Shape | undefined;
		for (let k = 1; k < cuts.length; k++) {
			const s = cuts[k - 1]!,
				e = cuts[k]!,
				phase = Math.min(lines.length, widths.length - 1),
				width = widths[phase]!;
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
			const lower = shape(c, phase, s, e, out.looseness, out.ragged);
			lines.push({ ...line, pairCost: upper ? adjacency(g, upper, lower) : 0 });
			upper = lower;
		}
		if (mode === 'justify') separate(g, lines, cuts, starts);
	}
	if (fit.keep && kept !== fit.keep.lines.length) throw new RangeError('沿用的断行多于原文');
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
