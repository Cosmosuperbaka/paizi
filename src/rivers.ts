/** biome-ignore-all lint/style/noNonNullAssertion: 接缝与前缀和来自同一个已选行。 */
import { type Geometry, startAt } from './line.ts';
import type { Line, Run } from './model.ts';
import { K, position } from './section.ts';

interface Slot {
	left: number;
	right: number;
	offset: number;
	run: number;
}
interface Row {
	slots: Slot[];
	room: number;
	plain: number | undefined;
	at: number;
	peak: number;
}

/**
 * 按已选的字距和词距还原各道空白的横坐标，单位 em，包括缩进和绕排的行起点。
 * 跨透明的链接、强调和字号，用每道空格自己的宽度。可见边界、代码和无法分辨的空格不猜位置。
 */
function openings(
	g: Geometry,
	line: Line,
	s: number,
	e: number,
	origin: number,
	limit: number,
): Row {
	const { a, p } = g,
		{ em, offsets } = p;
	const slots: Slot[] = [];
	const skip = { slots: [], room: 0, plain: undefined, at: 0, peak: 0 };
	if (line.overflow || s === e) return skip;
	// 自然宽度恰好合适时，原本没有间距串。移动后至多引入两串，末行仍保留原样。
	const plain =
		!line.runs.length && line.break === 'wrap' && !line.tracking
			? position(offsets, a.at[s]!).fragment
			: undefined;
	const x = origin - startAt(g, s) - line.tracking * (g.glyphs[s]! + g.lead[s]!);
	let extra = 0,
		k = 0,
		// 末行可与上方两行连成白缝，但不主动移动它的空格，包括已有收紧量的末行。
		room = line.break === 'wrap' ? limit : 0;
	for (let i = s; i < e; i++) {
		const style = a.style[i];
		if (
			a.kind[i] !== K.word ||
			!style ||
			style.code ||
			style.spacing ||
			style.tracking ||
			a.before[i] ||
			a.after[i] ||
			a.leftBarrier[i] ||
			a.rightBarrier[i]
		)
			return skip;
		if (i === s || a.space[i]! < 0) continue;
		const space = a.space[i]!,
			own = a.spaceStyle[i],
			{ fragment, offset } = position(offsets, space);
		if (
			!own ||
			own.code ||
			own.spacing ||
			own.tracking ||
			own.text[offset] !== ' ' ||
			a.spaceEnd[i] !== space + 1 ||
			a.control[i]
		)
			return skip;
		while (k < line.runs.length) {
			const end = line.runs[k]!.end;
			if (end.fragment > fragment || (end.fragment === fragment && end.offset > offset)) break;
			k++;
		}
		const run = line.runs[k];
		const present = run && run.start.fragment === fragment && run.start.offset <= offset;
		const added = (present ? run.word : 0) + line.tracking * g.compensation[i]!;
		const left = (x + g.natural[i]! + line.tracking * (g.glyphs[i]! + g.lead[i]!) + extra) / em;
		const natural = g.gap[i]! / em,
			width = natural + added / em;
		slots.push({ left, right: left + width, offset, run: k });
		// 没有标记的空格，只在能用同一片段内的一对间距串写回时移动。
		room =
			present || plain === fragment
				? Math.min(room, natural * 0.14, width - natural * p.params.wordMin, natural * 1.5 - width)
				: 0;
		extra += added;
	}
	return { slots, room, plain, at: 0, peak: 0 };
}

/** 每组三行里，另外两行共同空着的部分。三种组合分别让当前行作上、中、下行。 */
const maxShift = 0.16;
function crossings(rows: Row[], index: number) {
	const slots = rows[index]!.slots;
	const bands: { left: number; right: number; weight: number; i: number }[] = [];
	for (let a = index - 2; a <= index; a++) {
		if (a < 0 || a + 2 >= rows.length) continue;
		const u = a === index ? a + 1 : a,
			v = a + 2 === index ? a + 1 : a + 2;
		const above = rows[u]!.slots,
			below = rows[v]!.slots;
		for (const slope of [0, -0.1, 0.1]) {
			const du = (index - u) * slope,
				dv = (index - v) * slope;
			let i = 0,
				j = 0,
				from = 0;
			while (i < above.length && j < below.length) {
				const b = above[i]!,
					c = below[j]!;
				const left = Math.max(b.left + du, c.left + dv),
					right = Math.min(b.right + du, c.right + dv);
				if (right - left > 0.025) {
					// 每行的空格从左到右排好。预先筛掉移动到极限也碰不到的空格。
					while (from < slots.length && slots[from]!.right + maxShift <= left) from++;
					for (let k = from; k < slots.length && slots[k]!.left - maxShift < right; k++)
						bands.push({ left, right, weight: slope ? 0.25 : 1, i: k });
				}
				if (b.right + du < c.right + dv) i++;
				else j++;
			}
		}
	}
	return bands;
}

/** 前 k 道空格均分位移，其余均分反向位移。首尾都不动，已有间距串至多拆一处。 */
function offset(i: number, k: number, n: number, peak: number) {
	return peak * (i <= k ? i / k : (n - i) / (n - k));
}

function shift(line: Line, row: Row, em: number) {
	const { slots, at, peak } = row,
		n = slots.length;
	const cut = slots[at]!.offset,
		grow = (em * peak) / at,
		shrink = (em * peak) / (n - at);
	const runs: Run[] = [];
	if (row.plain !== undefined) {
		const fragment = row.plain;
		line.runs = [
			{
				start: { fragment, offset: slots[0]!.offset },
				end: { fragment, offset: slots[n - 1]!.offset + 1 },
				letter: 0,
				before: 0,
				word: 0,
				fullWidth: false,
				unkerned: false,
			},
		];
	}
	let first = 0;
	for (const [index, run] of line.runs.entries()) {
		let end = first;
		while (end < n && slots[end]!.run === index) end++;
		if (first === end) runs.push(run);
		else if (end <= at) runs.push({ ...run, word: run.word + grow });
		else if (first >= at) runs.push({ ...run, word: run.word - shrink });
		else {
			const point = { fragment: run.start.fragment, offset: cut };
			runs.push(
				{ ...run, end: point, word: run.word + grow },
				{ ...run, start: point, before: 0, word: run.word - shrink },
			);
		}
		first = end;
	}
	line.runs = runs;
	line.rules.push('错开白缝');
}

function moveSlots(slots: Slot[], at: number, peak: number) {
	const n = slots.length;
	for (const [i, slot] of slots.entries()) {
		slot.left += offset(i, at, n, peak);
		slot.right += offset(i + 1, at, n, peak);
	}
}

/** 固定断点后再看三行。只接受连续空白缩小、且足以抵偿词距变化的移动。 */
export function separate(g: Geometry, lines: Line[], cuts: number[], starts: readonly number[]) {
	const limit = g.tone.riverShift ?? 0;
	if (!limit || !g.tone.river || !g.western || cuts.length < 4) return;
	const first = lines.length - cuts.length + 1;
	const rows: Row[] = [];
	for (let i = first; i < lines.length; i++)
		rows.push(
			openings(
				g,
				lines[i]!,
				cuts[i - first]!,
				cuts[i - first + 1]!,
				starts[i] ?? starts.at(-1)!,
				limit,
			),
		);
	// 后两行变动过，才有必要回头重看。复核始终从原来的词距出发，最后只写一次。
	const changed = new Uint8Array(rows.length + 2);
	for (let i = 0; i < rows.length; i++) if (adjust(rows, i)) changed[i] = 1;
	for (let i = rows.length - 2; i >= 0; i--)
		if ((changed[i + 1] || changed[i + 2]) && adjust(rows, i)) changed[i] = 1;
	for (const [i, row] of rows.entries()) if (row.at) shift(lines[first + i]!, row, g.p.em);
}

function adjust(rows: Row[], index: number) {
	const row = rows[index]!;
	const { room, slots } = row,
		n = slots.length;
	if (n < 2 || n > 48 || room < 0.006) return false;
	if (row.at) moveSlots(slots, row.at, -row.peak);
	const bands = crossings(rows, index);
	if (!bands.length && !row.at) return false;
	function score(k: number, peak: number) {
		let cost = 0;
		for (const band of bands) {
			const i = band.i,
				slot = slots[i]!;
			const a = Math.max(band.left, slot.left + offset(i, k, n, peak));
			const b = Math.min(band.right, slot.right + offset(i + 1, k, n, peak));
			// 窄缝也贡献总宽。只用平方时，拆成几段窄缝可能换来更大一片空白。
			const width = b - a;
			if (width > 0) cost += band.weight * width * (width + 0.08);
		}
		return cost + 0.8 * peak ** 2 * (1 / k + 1 / (n - k));
	}
	const old = score(1, 0);
	if (old < 0.00375 && !row.at) return false;
	let best = old - 0.0015,
		at = 0,
		move = 0;
	for (let k = 1; k < n; k++) {
		const max = Math.min(maxShift, room * Math.min(k, n - k));
		for (const factor of [-1, -0.5, 0.5, 1]) {
			const peak = max * factor,
				cost = score(k, peak);
			if (cost < best) {
				best = cost;
				at = k;
				move = peak;
			}
		}
	}
	if (at) moveSlots(slots, at, move);
	const changed = row.at !== at || row.peak !== move;
	row.at = at;
	row.peak = move;
	return changed;
}
