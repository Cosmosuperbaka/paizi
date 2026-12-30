/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分给出。 */
import type { Position, TextFragment } from './model.ts';

/** 一个字素属于哪一类，决定它两边能不能断、有没有空白可收。 */
export const K = {
	word: 0,
	han: 1,
	open: 2,
	close: 3,
	pause: 4,
	stop: 5,
	dot: 6,
	pair: 7,
	connector: 8,
	symbol: 9,
	atom: 10,
	nbsp: 11,
	emoji: 12,
} as const;

/** 按列存储，一个下标对应一个可见字素或原子盒；间距和控制符属于右侧字素之前的接缝。 */
export class Section {
	text: string[] = [];
	kind: number[] = [];
	style: (TextFragment | undefined)[] = [];
	at: number[] = [];
	end: number[] = [];
	cut: number[] = [];
	width: number[] = [];
	before: number[] = [];
	after: number[] = [];
	leftBarrier: boolean[] = [];
	rightBarrier: boolean[] = [];
	space: number[] = [];
	spaceEnd: number[] = [];
	spaceStyle: (TextFragment | undefined)[] = [];
	control: string[] = [];
	attached: boolean[] = [];
	/** 不换行的行内元素可以同时包着文字和图片。 */
	nowrap: (number | undefined)[] = [];
	/** 需要字体特性才能变成全宽的弯引号与破折号。 */
	full: boolean[] = [];
	/** 西文里的弯引号左右各要收掉多少空白，只有字体画成一个字宽的才有。 */
	blank: (readonly [start: number, end: number] | undefined)[] = [];
	rule: string[] = [];
	wordLike: boolean[] = [];
	/** 字素之前有软连字符。 */
	soft: boolean[] = [];
	/** 词里已经写了软连字符，断词表给的其余位置只在仍放不下时启用。 */
	reserve: boolean[] = [];
	/** 接缝两边的亲疏：1 在汉语词内，2 后一字附在前一个词上，3 前一字靠在后一个词上。 */
	inner: number[] = [];
	/** 断开时留在停顿旁的单字，或孤悬在行尾的英文短词。 */
	stranded: string[] = [];
	/** 作者术语占 [start, end)，新覆盖的接缝从 from 开始。同一起点按终点递增记录。 */
	terms?: { start: number; from: number; end: number }[];
	/** 词内可断处两侧的字偶距，在这里折行就没有了。 */
	kern: number[] = [];
	/** 量宽时的分段：一个词或一个字，供渲染端按实际版面复核。 */
	units: [start: number, end: number][] = [];
	begin = 0;
	limit = 0;
	hard = false;
}
export function position(offsets: readonly number[], index: number): Position {
	let lo = 0,
		hi = offsets.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >>> 1;
		if (offsets[mid]! <= index) lo = mid;
		else hi = mid - 1;
	}
	return { fragment: lo, offset: index - offsets[lo]! };
}
/** 接缝两边连着写，中间没有空白、可断标记，也没有带内边距的行内元素隔开。 */
export function joined(a: Section, i: number) {
	return (
		i > 0 &&
		a.space[i] === -1 &&
		!a.control[i]?.includes('\u200b') &&
		!a.leftBarrier[i] &&
		!a.rightBarrier[i - 1]
	);
}
