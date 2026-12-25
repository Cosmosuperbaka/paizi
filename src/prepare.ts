/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分或已检查的区间给出。 */
import { visitGraphemes } from './grapheme.ts';
import { type Metrics, metricsOf } from './metrics.ts';
import {
	defaults,
	type Fragment,
	type Parameters,
	type Position,
	type PrepareOptions,
	type TextFragment,
} from './model.ts';
import * as punct from './punctuation.ts';
import { hyphenPoints, wordInteriors } from './words.ts';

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
const wide =
	/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u30ff\uff01-\uff60]/u;
const ideograph = /[\p{L}\p{N}]/u;
const latin = /^\p{Script=Latin}/u;
const digit = /^\p{Nd}/u;
const currency = /^\p{Sc}/u;
const ambiguous = (s: string) => s.length === 1 && punct.FULL_WIDTH_BY_FEATURE.includes(s);

function classify(s: string, full = false) {
	const cp = s.codePointAt(0) ?? 0;
	if (cp < 128) return K.word;
	if (cp >= 0x4e00 && cp <= 0x9fff) return K.han;
	const first = String.fromCodePoint(cp);
	if (!full && ambiguous(first)) return K.word;
	if (punct.OPENING.includes(first)) return K.open;
	if (punct.CLOSING.includes(first)) return K.close;
	if (punct.PAUSE.includes(first)) return K.pause;
	if (punct.STOP.includes(first)) return K.stop;
	if (punct.MIDDLE_DOT.includes(first)) return K.dot;
	if (punct.UNBREAKABLE_PAIR.includes(first)) return K.pair;
	if (punct.CONNECTOR.includes(first)) return K.connector;
	if (wide.test(first)) return ideograph.test(first) ? K.han : K.symbol;
	if (s === '\u00a0') return K.nbsp;
	if (/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(s)) return K.emoji;
	return K.word;
}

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
	/** 需要字体特性才能变成全宽的弯引号与破折号。 */
	full: boolean[] = [];
	/** 西文里的弯引号左右各要收掉多少空白，只有字体画成一个字宽的才有。 */
	blank: (readonly [start: number, end: number] | undefined)[] = [];
	rule: string[] = [];
	wordLike: boolean[] = [];
	/** 字素之前有软连字符。 */
	soft: boolean[] = [];
	/** 接缝两边的亲疏：1 在汉语词内，2 后一字附在前一个词上，3 前一字靠在后一个词上。 */
	inner: number[] = [];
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

/** 西文里的弯引号每侧留几个字宽。各家西文字体大多在这上下。 */
const BEARING = 0.05;
/**
 * 弯引号在中文字体里多半画成一个字宽，墨迹只占一边。西文里照原样用，引号外面就空出一大块，
 * 所以两侧都收到和西文字体差不多。
 */
function narrow(a: Section, i: number, m: Metrics) {
	const char = a.text[i]!,
		style = a.style[i];
	if (char === '—' || !style || style.code || style.whole) return;
	const width = m(char, style);
	if (width < style.size * 0.98) return;
	const ink = style.ink?.[char],
		keep = BEARING * style.size;
	if (ink)
		a.blank[i] = [Math.max(0, ink[0] * width - keep), Math.max(0, (1 - ink[1]) * width - keep)];
}
/**
 * 弯引号与破折号中西文共用一个码位，看语境归类。中文里的一律按夹注与破折号对待，不管字体有没有
 * 全宽字形：避头尾照样要守，比例宽度的引号只是没有空白可收。
 */
function quotes(a: Section, distance: (from: number, to: number) => number, m: Metrics) {
	const n = a.text.length,
		previous = new Int32Array(n),
		next = new Int32Array(n);
	const pairs = new Int32Array(n).fill(-1),
		single: number[] = [],
		double: number[] = [];
	const apostrophe = (i: number) =>
		a.text[i] === '’' &&
		latin.test(a.text[i - 1] ?? '') &&
		latin.test(a.text[i + 1] ?? '') &&
		a.space[i] === -1 &&
		a.space[i + 1] === -1 &&
		!a.control[i] &&
		!a.control[i + 1];
	/** 归类要看语境的字符。代码里的和词中的撇号始终是西文。 */
	const open = (i: number) =>
		ambiguous(a.text[i]!) && !!a.style[i] && !a.style[i]!.code && !apostrophe(i);
	let neighbor = -1;
	for (let i = 0; i < n; i++) {
		if (a.kind[i] === K.atom) {
			neighbor = -1;
			single.length = 0;
			double.length = 0;
		}
		previous[i] = neighbor;
		const ch = a.text[i]!;
		if (!ambiguous(ch)) {
			neighbor = i;
			continue;
		}
		if (!open(i) || ch === '—') continue;
		const stack = ch === '‘' || ch === '’' ? single : double;
		if (ch === '‘' || ch === '“') stack.push(i);
		else {
			const left = stack.pop();
			if (left !== undefined) {
				pairs[i] = left;
				pairs[left] = i;
			}
		}
	}
	neighbor = -1;
	const chinese = (i: number) => i >= 0 && a.kind[i]! >= K.han && a.kind[i]! <= K.symbol;
	for (let i = n - 1; i >= 0; i--) {
		if (a.kind[i] === K.atom) neighbor = -1;
		next[i] = neighbor;
		if (!ambiguous(a.text[i]!)) neighbor = i;
	}
	for (let i = 0; i < n; i++) {
		if (!open(i)) {
			if (ambiguous(a.text[i]!)) narrow(a, i, m);
			continue;
		}
		const ch = a.text[i]!;
		const pair = pairs[i]!,
			lo = Math.min(i, pair),
			hi = Math.max(i, pair);
		const left = previous[i]!,
			right = next[i]!;
		const dl = left < 0 ? Infinity : distance(a.end[left]!, a.at[i]!),
			dr = right < 0 ? Infinity : distance(a.end[i]!, a.at[right]!);
		// 一对引号属于它所在的句子，看引号外面是什么文字；整段都在引号里时才看里面。
		// 连用的破折号要一起换宽度，只看整串两侧有没有中文，不比较远近。
		const outer = [previous[lo] ?? -1, next[hi]!],
			inChinese =
				ch === '—'
					? chinese(left) || chinese(right)
					: pair < 0
						? (dl <= dr && chinese(left)) || (dr <= dl && chinese(right))
						: (outer.some((j) => j >= 0) ? outer : [next[lo]!, previous[hi]!]).some(chinese);
		if (inChinese) {
			// 单独一个是连接号（北京—上海），两个连用才是破折号，两者的禁则不同。
			const lone = ch === '—' && a.text[i - 1] !== ch && a.text[i + 1] !== ch;
			a.kind[i] = lone ? K.connector : classify(ch, true);
			// 能换就一律换：单独包起来的破折号会失去上下文，字形跟着浏览器各走各的。
			a.full[i] = !!a.style[i]?.fullWidth?.includes(ch);
		} else narrow(a, i, m);
	}
}
/** 不补连字符就能断开的西文接缝，两侧分别量宽。 */
const splits = new Set(['分隔符', '大小写交界', '断词']);
export function joined(a: Section, i: number) {
	return (
		i > 0 &&
		a.space[i] === -1 &&
		!a.control[i]?.includes('\u200b') &&
		!a.leftBarrier[i] &&
		!a.rightBarrier[i - 1]
	);
}
/**
 * 西文按整词、成对的破折号与省略号按对塑形，字偶与连字都算在内。词里能断开的地方量到那里的
 * 前缀，余下的差额摊给各字母，断词处也够准。
 */
function measureWords(a: Section, m: Metrics) {
	const n = a.text.length;
	for (let i = 0; i < n; ) {
		const kind = a.kind[i]!;
		if (!a.style[i]) {
			i++;
			continue;
		}
		let end = i + 1;
		if (kind === K.word) while (end < n && joined(a, end) && a.kind[end] === K.word) end++;
		else if (kind === K.pair && a.rule[end] === '成对标点') end++;
		for (let s = i; s < end; ) {
			const font = a.style[s]!;
			let e = s + 1;
			while (
				e < end &&
				a.style[e]!.font.id === font.font.id &&
				a.style[e]!.size === font.size &&
				a.full[e] === a.full[s] &&
				!a.blank[s] &&
				!a.blank[e]
			)
				e++;
			let text = '',
				total = 0;
			for (let from = s; from < e; ) {
				let to = from + 1;
				while (to < e && !splits.has(a.rule[to]!)) to++;
				let sum = 0;
				for (let j = from; j < to; j++) {
					const blank = a.blank[j];
					a.width[j] = a.full[j] ? font.size : m(a.text[j]!, font);
					if (blank) a.width[j]! -= blank[0] + blank[1];
					sum += a.width[j]!;
				}
				const part = a.text.slice(from, to).join('');
				text += part;
				const own = a.full[s] || to === from + 1 ? sum : m(part, font);
				const share = (own - sum) / (to - from) + (font.tracking ?? 0);
				for (let j = from; j < to; j++) a.width[j]! += share;
				const whole = from === s ? own : m(text, font);
				if (from > s) a.kern[from] = whole - total - own;
				total = whole;
				from = to;
			}
			a.units.push([s, e]);
			s = e;
		}
		let letters = false;
		if (kind === K.word) {
			for (let j = i; j < end && !letters; j++) letters = ideograph.test(a.text[j]!);
		}
		for (let j = i; j < end; j++) a.wordLike[j] = letters;
		i = end;
	}
}
const FRONT = 1,
	BACK = 2;
/**
 * 直引号不分左右。一侧有空格的看空格，两侧都挨着字的按先后次序配对，配不上的两侧都不断。
 * 代码里的、词中的撇号、数字后面的分秒与英寸不参与配对。
 */
function straight(a: Section) {
	const side = new Uint8Array(a.text.length);
	const open = new Map<string, { at: number; sure: boolean }>();
	const letter = (i: number) => latin.test(a.text[i]!) || digit.test(a.text[i]!);
	for (let i = 0; i < a.text.length; i++) {
		const char = a.text[i]!;
		if ((char !== '"' && char !== "'") || !a.style[i] || a.style[i]!.code) continue;
		const left = i > 0 && a.space[i]! < 0,
			right = i + 1 < a.text.length && a.space[i + 1]! < 0,
			sure = left !== right;
		if ((!left && !right) || (!sure && letter(i - 1) && letter(i + 1))) continue;
		const front = sure ? right : !open.has(char) && !digit.test(a.text[i - 1]!);
		side[i] = front ? FRONT : BACK;
		if (front) open.set(char, { at: i, sure });
		else open.delete(char);
	}
	for (const { at, sure } of open.values()) if (!sure) side[at] = FRONT | BACK;
	return side;
}
function boundaries(a: Section) {
	const quote = straight(a);
	let streak = 1;
	a.rule[0] = '';
	for (let i = 1; i < a.text.length; i++) {
		const left = a.text[i - 1]!,
			right = a.text[i]!,
			lk = a.kind[i - 1]!,
			rk = a.kind[i]!;
		// 带内边距或边框的接缝可以断开数字串。
		const continuous = joined(a, i);
		const samePair = continuous && lk === K.pair && left === right;
		let rule = '';
		if (a.attached[i]) rule = '附前原子';
		else if (a.style[i]?.nowrap && a.style[i - 1]?.nowrap === a.style[i]!.nowrap) rule = '不换行';
		else if (lk === K.nbsp || rk === K.nbsp) rule = '不换行空格';
		else if (/[\u2060\ufeff]/u.test(a.control[i]!)) rule = '黏字符';
		else if (
			continuous &&
			((digit.test(left) && (digit.test(right) || punct.NUMBER_SUFFIX.includes(right))) ||
				((currency.test(left) ||
					punct.NUMBER_SIGN.includes(left) ||
					(punct.NUMBER_SEPARATOR.includes(left) &&
						digit.test(a.text[i - 2] ?? '') &&
						joined(a, i - 1))) &&
					digit.test(right)))
		)
			rule = '数字组合';
		else if (lk === K.open || punct.ASCII_NO_END.includes(left) || quote[i - 1]! & FRONT)
			rule = '避尾';
		else if (
			rk === K.close ||
			rk === K.pause ||
			rk === K.stop ||
			rk === K.dot ||
			rk === K.connector ||
			punct.ASCII_NO_START.includes(right) ||
			quote[i]! & BACK
		)
			rule = '避头';
		else if (samePair && streak % 2 === 1) rule = '成对标点';
		else if (continuous && lk === K.word && rk === K.word) {
			if (
				right === '/' &&
				((left === ':' && a.text[i + 1] === '/' && joined(a, i + 1)) ||
					(left === '/' && a.text[i - 2] === ':' && joined(a, i - 1)))
			)
				rule = '协议分隔';
			else if (
				punct.WORD_BREAK_AFTER.includes(left) ||
				(punct.WESTERN_DASH.includes(left) && right !== left)
			)
				rule = '分隔符';
			else if (a.style[i]?.code && /^\p{Ll}/u.test(left) && /^\p{Lu}/u.test(right))
				rule = '大小写交界';
			else rule = '紧急拆词';
		} else if (rk === K.pair) rule = '破折省略避头';
		else if (digit.test(left) && rk === K.han) rule = '数字接汉字';
		a.rule[i] = rule;
		streak = samePair ? streak + 1 : 1;
	}
	a.rule[a.text.length] = '';
	separators(a);
}
/**
 * 分隔符后面能不能断要看整个词：Node.js、HTTP/2 这样的短词拆开只会更难认，
 * 网址、路径和长标识符才需要；行首行尾也不留单个字符。
 */
function separators(a: Section) {
	for (let i = 0; i < a.text.length; ) {
		let end = i + 1;
		if (a.kind[i] === K.word) {
			while (end < a.text.length && a.kind[end] === K.word && joined(a, end)) end++;
			for (let j = i + 1; j < end; j++) {
				if (!splits.has(a.rule[j]!)) continue;
				const dash = a.text[j - 1] === '-' || punct.WESTERN_DASH.includes(a.text[j - 1]!);
				if ((end - i < 10 && !dash) || j - i < 3 || end - j < 2) a.rule[j] = '紧急拆词';
			}
		}
		i = end;
	}
}
export function readParagraph(fragments: readonly Fragment[], options: PrepareOptions) {
	const offsets = [0],
		sections: Section[] = [];
	const measure = metricsOf(options.measureCache ?? new Map());
	// 已有内容的祖先占栈底 [0, assigned)，其余开始边仍各自等待首个字素或原有换行。
	const openEdges: { at: number; width: number; barrier: boolean }[] = [];
	let assigned = 0;
	const transparent = [0];
	for (const f of fragments) {
		offsets.push(offsets.at(-1)! + (f.kind === 'text' ? f.text.length : 1));
		transparent.push(transparent.at(-1)! + Number(f.kind === 'edge' && !f.width && !f.barrier));
	}
	// 空的透明元素只有源坐标，不改变孤引号到左右文字的距离。
	const distance = (from: number, to: number) =>
		to -
		from -
		(transparent[position(offsets, to).fragment]! - transparent[position(offsets, from).fragment]!);
	let a = new Section(),
		edge = 0,
		edgeAt = -1,
		barrier = false,
		space = -1,
		spaceEnd = -1,
		spaceStyle: TextFragment | undefined,
		control = '',
		soft = false;
	const reset = () => {
		edge = 0;
		edgeAt = -1;
		barrier = false;
		space = -1;
		spaceEnd = -1;
		spaceStyle = undefined;
		control = '';
		soft = false;
	};
	function assignStarts() {
		while (assigned < openEdges.length) {
			const frame = openEdges[assigned++]!;
			if (edgeAt < 0) edgeAt = frame.at;
			edge += frame.width;
			barrier ||= frame.barrier;
		}
	}
	function append(width: number, blocked: boolean) {
		const last = a.after.length - 1;
		a.after[last]! += width;
		a.rightBarrier[last] ||= blocked;
	}
	function glyph(
		text: string,
		at: number,
		end: number,
		kind: number,
		style: TextFragment | undefined,
		width = 0,
		attached = false,
	) {
		if (assigned < openEdges.length) assignStarts();
		a.text.push(text);
		a.at.push(at);
		a.end.push(end);
		a.kind.push(kind);
		a.style.push(style);
		a.width.push(width);
		a.before.push(edge);
		a.after.push(0);
		a.leftBarrier.push(barrier);
		a.rightBarrier.push(false);
		// 断在行内元素前面，除非空格写在元素里：行首的空格会折叠掉，复制出来两个词就粘在一起。
		a.cut.push(edgeAt < 0 || (space > edgeAt && !edge && !barrier) ? at : edgeAt);
		a.space.push(space);
		a.spaceEnd.push(spaceEnd);
		a.spaceStyle.push(spaceStyle);
		a.control.push(control);
		a.soft.push(soft);
		a.attached.push(attached);
		reset();
	}
	function finish(limit: number, hard: boolean) {
		a.limit = limit;
		a.hard = hard;
		// 空行也占用一次物理行宽；空元素的两边由这一行的零字素盒承载。
		assignStarts();
		if (a.after.length) append(edge, barrier);
		else glyph('\ufffc', a.begin, limit, K.atom, undefined);
		if (a.text.some(ambiguous)) quotes(a, distance, measure);
		boundaries(a);
		hyphenPoints(a, options.hyphenate);
		wordInteriors(a, options.words);
		measureWords(a, measure);
		sections.push(a);
		a = new Section();
		a.begin = limit;
		reset();
	}
	function addEdge(item: Extract<Fragment, { kind: 'edge' }>, at: number, insideGlyph = false) {
		if (item.side === 'start') {
			openEdges.push({ at: insideGlyph ? -1 : at, width: item.width, barrier: item.barrier });
			return;
		}
		const frame = openEdges.pop();
		const empty = frame && openEdges.length >= assigned ? frame : undefined;
		assigned = Math.min(assigned, openEdges.length);
		if (insideGlyph) return;
		const width = (empty?.width ?? 0) + item.width;
		const blocked = !!empty?.barrier || item.barrier;
		if (a.after.length) append(width, blocked);
		else {
			edge += width;
			barrier ||= blocked;
		}
	}
	for (let f = 0; f < fragments.length; f++) {
		const item = fragments[f]!,
			at = offsets[f]!;
		if (item.kind === 'text') {
			// 先拼相邻文本节点再切字素，样式边界不会拆散代理对、组合符或表情。
			let last = f,
				value = item.text;
			const edges: { index: number; fragment: number }[] = [];
			for (let j = f + 1; j < fragments.length; j++) {
				const next = fragments[j]!;
				if (next.kind === 'text') {
					last = j;
					value += next.text;
				} else if (next.kind === 'edge' && !next.width && !next.barrier)
					edges.push({ index: value.length, fragment: j });
				else break;
			}
			let owner = f,
				consumed = 0;
			// 只有透明边可以落在字素内部，带宽度或屏障的边本身就是切分边界。
			function consumeEdges(index: number, apply: boolean) {
				while (
					consumed < edges.length &&
					edges[consumed]!.index <= index &&
					edges[consumed]!.fragment < last
				) {
					const marker = edges[consumed++]!.fragment;
					addEdge(
						fragments[marker] as Extract<Fragment, { kind: 'edge' }>,
						offsets[marker]!,
						!apply,
					);
				}
			}
			// 软连字符在切字素之前消去，但它仍占源文本的一个码元。
			const hidden: number[] = [];
			for (let i = value.indexOf('\u00ad'); i >= 0; i = value.indexOf('\u00ad', i + 1))
				hidden.push(i);
			let skipped = 0;
			visitGraphemes(
				hidden.length ? value.replaceAll('\u00ad', '') : value,
				options.segmenter,
				(s, clean) => {
					while (skipped < hidden.length && hidden[skipped] === clean + skipped) {
						skipped++;
						soft = true;
					}
					const index = clean + skipped;
					consumeEdges(index, true);
					const pos = at + index + consumed;
					while (skipped < hidden.length && hidden[skipped]! < clean + s.length + skipped)
						skipped++;
					const rawEnd = clean + s.length + skipped;
					consumeEdges(rawEnd - 1, false);
					const stop = at + rawEnd + consumed;
					while (owner < last && offsets[owner + 1]! <= pos) owner++;
					const style = fragments[owner] as TextFragment;
					if (/^[ \t\r\n\f]+$/u.test(s)) {
						if (space < 0) {
							space = pos;
							spaceEnd = stop;
							spaceStyle = style;
						}
					} else if (s === '\u200b' || s === '\u2060' || s === '\ufeff') control += s;
					else glyph(s, pos, stop, classify(s), style);
				},
			);
			consumeEdges(value.length, true);
			f = last;
		} else if (item.kind === 'opportunity') control += '\u200b';
		else if (item.kind === 'atom')
			glyph('\ufffc', at, at + 1, K.atom, undefined, item.width, !!item.attachPrevious);
		else if (item.kind === 'break') finish(at + 1, true);
		else addEdge(item, at);
	}
	finish(offsets.at(-1)!, false);
	const { han, latin, ...shared } = options.parameters ?? {};
	const params: Parameters = {
		...defaults,
		...shared,
		han: { ...defaults.han, ...han },
		latin: { ...defaults.latin, ...latin },
	};
	return {
		fragments,
		offsets,
		sections,
		params,
		measure,
		em: options.em ?? fragments.find((f) => f.kind === 'text')?.size ?? 16,
	};
}
export type Paragraph = ReturnType<typeof readParagraph>;
