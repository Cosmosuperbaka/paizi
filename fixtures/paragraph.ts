import type { Fragment, Line, Plan, TextFragment } from '../src/model.ts';

/** 西文与弯引号半宽、空格 0.3、其余全宽的可加字体，宽度能手算。 */
export const width = (text: string, size: number) =>
	[...text].reduce(
		(sum, char) => sum + (/[\x21-\x7e“”‘’·]/u.test(char) ? 0.5 : char === ' ' ? 0.3 : 1) * size,
		0,
	);
export const font = { id: '正文', measure: width };
export const text = (value: string, extra: Partial<TextFragment> = {}): TextFragment => ({
	kind: 'text',
	text: value,
	font,
	size: 10,
	fullWidth: '“”‘’—',
	...extra,
});
/** 多数中文字体这样画弯引号：占一个字宽，墨迹只在一边。 */
export const broad = {
	font: {
		id: '全宽引号',
		measure: (value: string, size: number) => width(value.replace(/[“”‘’]/gu, '口'), size),
	},
	fullWidth: '—',
	ink: { '“': [0.6, 0.95], '”': [0.05, 0.4], '‘': [0.8, 0.95], '’': [0.05, 0.2] },
} satisfies Partial<TextFragment>;
/** 测试字体里合成一个字形的字母。 */
export const ligatures = ['ffi', 'ff', 'fi'];
/** 从 at 起的几个字母合成了一个字形，没有就是一个。 */
export const joined = (value: string, at: number, joins: readonly string[] = []) =>
	joins.find((item) => value.startsWith(item, at))?.length ?? 1;
export const atom = (size: number, attachPrevious = false): Fragment => ({
	kind: 'atom',
	width: size,
	...(attachPrevious && { attachPrevious }),
});
export const edge = (side: 'start' | 'end', size = 0, barrier = false): Fragment => ({
	kind: 'edge',
	side,
	width: size,
	barrier,
});

/** 固定种子的随机数，失败时能原样重跑。 */
export function random(seed: number) {
	let state = seed;
	const next = () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
	return {
		next,
		int: (max: number) => Math.floor(next() * max),
		pick: <T>(items: readonly T[]) => items[Math.floor(next() * items.length)] as T,
	};
}
export type Random = ReturnType<typeof random>;

const pieces = [
	...['水位', '的', '一盏灯', '我', '河', '了', '重新', '慢慢地', '二〇二六年'],
	...['，', '。', '、', '；', '“', '”', '（', '）', '《', '》', '——', '……', '？', '·'],
	...[' ', ' ', ' ab ', 'word', ' 3 ', '15', ' to ', 'to ', 'longerword', 'a-b', 'path/to/file'],
	...[' office ', 'the first '],
];
/** 随机段落：中文、西文、标点、行内代码、图片、带内边距的元素和软连字符混在一起。 */
export function paragraph({ int, next, pick }: Random, length = 6 + int(9)): Fragment[] {
	const result: Fragment[] = [];
	for (let i = 0; i < length; i++) {
		const kind = next();
		if (kind < 0.72) result.push(text(pick(pieces), { ligatures }));
		else if (kind < 0.78) result.push(text(pick(['x = 1', 'fooBar', 'a_b.c']), { code: true }));
		else if (kind < 0.8) result.push(text(pick(pieces), { size: 8 }));
		else if (kind < 0.82) result.push(text(pick(['“river”', ' don’t ', '”', '“']), broad));
		else if (kind < 0.86) result.push(atom(5 + int(20), next() < 0.3));
		else if (kind < 0.92) {
			const barrier = next() < 0.5,
				size = barrier ? 3 : 0;
			result.push(edge('start', size, barrier), text(pick(pieces)), edge('end', size, barrier));
		} else if (kind < 0.95) result.push({ kind: 'opportunity' });
		else result.push(text('ty\u00adpog\u00adra\u00adphy'));
	}
	return result;
}

/**
 * 照浏览器的算法重算一行的宽度，不碰引擎内部的数据：逐字取宽，加上所在串的字距、词距与前边距；
 * 一个连字只有一份字距，连续空白折成一个，行首行尾的空白收掉。各处空白的起止记进 blanks。
 */
export function rendered(plan: Plan, line: Line, blanks: [start: number, end: number][] = []) {
	const { fragments } = plan;
	let total = 0,
		previousLetter = 0,
		// 还没决定要不要显示的空白：行尾的会被收掉，连续几个只留第一个。
		pending: number | undefined,
		started = false;
	/** 要画东西了，前面攒着的空白才算数。 */
	const show = () => {
		// 可见词距从前一字形的自然末端量起，和浏览器逐字取起点的口径一样。
		if (pending !== undefined) blanks.push([total - previousLetter, total + pending]);
		total += pending ?? 0;
		pending = undefined;
		started = true;
	};
	const from = line.start.fragment,
		to = line.end.offset ? line.end.fragment : line.end.fragment - 1;
	for (let f = from; f <= to; f++) {
		const item = fragments[f];
		if (!item) continue;
		if (item.kind === 'atom' || item.kind === 'edge') {
			if (item.kind === 'atom') show();
			if (item.kind === 'atom' || item.width) previousLetter = 0;
			total += item.width;
		}
		if (item.kind !== 'text') continue;
		const begin = f === line.start.fragment ? line.start.offset : 0,
			end = f === line.end.fragment ? line.end.offset : item.text.length;
		// 前面的字母合成的字形到哪里为止。
		let glyph = begin;
		for (let i = begin; i < end; i++) {
			const char = item.text.charAt(i);
			const run = line.runs.find(
				(r) => r.start.fragment === f && r.start.offset <= i && i < r.end.offset,
			);
			if (run?.start.offset === i) total += run.before;
			if (char === '\u00ad' || char === '\u200b') continue;
			if (/\s/u.test(char)) {
				if (started)
					pending ??= item.font.measure(' ', item.size) + (run?.word ?? 0) + (run?.letter ?? 0);
				continue;
			}
			show();
			total += run?.fullWidth ? item.size : item.font.measure(char, item.size);
			if (i >= glyph) {
				previousLetter = run?.letter ?? 0;
				total += previousLetter;
				glyph = i + joined(item.text.slice(0, run ? run.end.offset : end), i, item.ligatures);
			}
			if (item.font.measure(char, item.size) && item.tracking) total += item.tracking;
		}
	}
	return total;
}
