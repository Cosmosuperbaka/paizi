/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分或已检查的区间给出。 */
import type { Line, Mode, Position, Run, TextFragment, Tone } from './model.ts';
import type { Paragraph } from './prepare.ts';
import { K, position, type Section } from './section.ts';
import {
	ASCII_NO_END,
	ASCII_NO_START,
	ASCII_POINT,
	PROTRUDE_END,
	PROTRUDE_START,
} from './western.ts';

const cjk = (k: number) => k >= K.han && k <= K.symbol;
const bracket = (k: number) => k >= K.open && k <= K.stop;
const visible = (a: Section, i: number) =>
	(a.kind[i]! < K.open || a.kind[i]! > K.connector) && !/^\p{P}/u.test(a.text[i]!);

/** 词内断点、放不下才启用的断点，和普通断点分开存。 */
const LEGAL = 1,
	EMERGENCY = 2;
const emergencies = new Set(['紧急拆词', '数字组合', '协议分隔']);
const letter = /^\p{L}/u;
/** 动得了字距的文字。 */
const elastic = (style: TextFragment | undefined): style is TextFragment =>
	!!style && !style.code && !style.rigid;

/** 一节文字的前缀和与逐接缝属性。下标 i 的接缝在第 i 个字素之前。 */
export class Geometry {
	readonly a: Section;
	readonly p: Paragraph;
	/** 自然宽度、可放宽的留白、四类可收宽度的前缀和。 */
	readonly natural: Float64Array;
	readonly air: Float64Array;
	readonly caps: Float64Array[];
	/** 单个接缝或字素的量，用来扣掉行缘。 */
	readonly joint: Float64Array;
	readonly seam: Float64Array;
	readonly gap: Float64Array;
	readonly original: Float64Array;
	/** 接缝里可收的宽度，标点每侧可收的宽度，以及它们各属哪一类。 */
	readonly gapCap: Float64Array;
	readonly gapTier: Uint8Array;
	readonly half: Float64Array;
	readonly tier: Uint8Array;
	readonly adjacent: Int8Array;
	readonly outStart: Float64Array;
	readonly outEnd: Float64Array;
	/** 断词处补上的连字符：占用版心的宽度与伸出版心的宽度。 */
	readonly hyphen: Float64Array;
	readonly hyphenOut: Float64Array;
	readonly legal: Uint8Array;
	readonly breakCost: Float64Array;
	/** 行首、行尾那个字或词的编号，0 表示不比较。 */
	readonly startWord: Int32Array;
	readonly endWord: Int32Array;
	/** 西文词距所在的接缝，河流只看它们。 */
	readonly spaces: number[] = [];
	readonly spaceIndex: Int32Array;
	/** 西文字形（连同词间空格）的字号前缀和，字距乘上它就是分担掉的宽度。 */
	readonly glyphs: Float64Array;
	/** 从这里起行时要扣掉多少：收掉的空格不在行内；连字正好从中断开，后一半又自成一个字形。 */
	readonly lead: Float64Array;
	readonly orphanAfter: number;
	readonly western: boolean;
	readonly tone: Tone;
	/** 词距放宽到几成时字距用满。和收紧时一样，两者同时到头。 */
	readonly full: number;
	/** 四类空白的权重与它的平方根，以及从小到大的次序。 */
	readonly weights: number[];
	readonly roots: number[];
	readonly order: number[];

	constructor(a: Section, p: Paragraph) {
		this.a = a;
		this.p = p;
		const n = a.text.length,
			q = p.params,
			column = () => new Float64Array(n + 1);
		this.natural = column();
		this.air = column();
		this.caps = [column(), column(), column(), column()];
		this.joint = column();
		this.seam = column();
		this.gap = column();
		this.original = column();
		this.gapCap = column();
		this.gapTier = new Uint8Array(n + 1);
		this.half = column();
		this.tier = new Uint8Array(n + 1);
		this.adjacent = new Int8Array(n + 1);
		this.outStart = column();
		this.outEnd = column();
		this.hyphen = column();
		this.hyphenOut = column();
		this.legal = new Uint8Array(n + 1);
		this.breakCost = column();
		this.startWord = new Int32Array(n + 1);
		this.endWord = new Int32Array(n + 1);
		this.spaceIndex = new Int32Array(n + 2);
		this.glyphs = column();
		this.lead = column();
		let at = n,
			content = 0,
			han = 0,
			words = 0;
		while (at > 0 && content < 2) if (visible(a, --at)) content++;
		this.orphanAfter = content === 2 ? at : -1;
		// 西文按词数，一长串网址只算一个：中文句子里夹一个网址，还是中文。
		for (let i = 0; i < n; i++) {
			if (a.kind[i] === K.han) han++;
			else if (a.kind[i] === K.word && (a.kind[i - 1] !== K.word || a.space[i]! >= 0)) words++;
		}
		this.western = han < words;
		this.tone = this.western ? q.latin : q.han;
		this.full = Math.max(1 - q.wordMin, 1e-6);
		this.weights = q.squeeze.map((weight) => Math.max(weight, 1e-6));
		this.roots = this.weights.map(Math.sqrt);
		this.order = [0, 1, 2, 3].sort((x, y) => this.weights[x]! - this.weights[y]!);
		this.words();
		const glyphs = this.tone.tracking ? this.shapes() : undefined;
		const glyph = (text: string, i: number) => p.measure(text, a.style[i]!);
		/** 靠特性换成全宽的，量到的是换之前的字形，不作数。 */
		const inkOf = (i: number) => (a.full[i] ? undefined : a.style[i]?.ink?.[a.text[i]!]);
		/** 占满一格的标点，字面只在半边，另半边是空白。比例宽度的、画在正中的没有这份空白。 */
		const padded = (i: number) => {
			const style = a.style[i],
				size = style?.size ?? p.em,
				ink = inkOf(i);
			return (
				Math.abs(a.width[i]! - (style?.tracking ?? 0) - size) <= size * 0.02 &&
				!(ink && Math.abs(1 - ink[0] - ink[1]) < 0.2)
			);
		};
		for (let i = 0; i < n; i++) {
			const k = a.kind[i]!,
				prev = a.kind[i - 1]!,
				style = a.style[i],
				left = a.style[i - 1],
				spaceStyle = a.spaceStyle[i],
				size = style?.size ?? p.em;
			const clear =
				i > 0 && !a.leftBarrier[i] && !a.rightBarrier[i - 1] && !style?.code && !left?.code;
			this.boundary(i);
			if (
				!style?.code &&
				(bracket(k) || k === K.dot) &&
				(k !== K.stop || q.shrinkStops) &&
				padded(i)
			) {
				this.half[i] = size / (k === K.dot ? 4 : 2);
				this.tier[i] = k === K.pause ? 2 : k === K.stop ? 3 : 1;
				// 行缘收掉半个字宽以后，墨迹外面往往还空着一截，比汉字自己的留白宽，看上去就缺了个口。
				const ink = inkOf(i);
				if (ink && k !== K.dot) {
					const blank = k === K.open ? ink[0] : 1 - ink[1];
					(k === K.open ? this.outStart : this.outEnd)[i] =
						Math.max(0, blank - 0.5 - q.hanGap / 2) * size * q.protrusion;
				}
			}
			if (k === K.word && style && !style.code) {
				this.outStart[i] = (PROTRUDE_START[a.text[i]!] ?? 0) * a.width[i]! * q.protrusion;
				this.outEnd[i] = (PROTRUDE_END[a.text[i]!] ?? 0) * a.width[i]! * q.protrusion;
			}
			let original = 0;
			if (i && spaceStyle)
				original =
					p.measure(' ', spaceStyle) + (spaceStyle.tracking ?? 0) + (spaceStyle.spacing ?? 0);
			this.original[i] = original;
			let gap = original,
				capacity = 0,
				air = original;
			const mixed =
				clear &&
				!spaceStyle?.code &&
				((prev === K.han &&
					k === K.word &&
					a.wordLike[i] &&
					!ASCII_NO_START.includes(a.text[i]!)) ||
					(k === K.han &&
						prev === K.word &&
						a.wordLike[i - 1] &&
						!ASCII_NO_END.includes(a.text[i - 1]!) &&
						!ASCII_POINT.includes(a.text[i - 1]!)));
			// 全角标点的外侧自带半个字的空白，旁边再打的空格是多余的。
			const blank =
				clear &&
				!!spaceStyle &&
				!spaceStyle.code &&
				((prev >= K.close && prev <= K.stop && this.half[i - 1]! > 0) ||
					(k === K.open && this.half[i]! > 0));
			if (mixed) {
				const em = k === K.word ? left!.size : size;
				gap = q.mixedGap * em;
				capacity = Math.max(0, gap - q.mixedMin * em);
				this.gapTier[i] = 1;
				// 和汉字缝加宽同样多。按自身宽度分摊的话，一行只有一两处时会被撑成明显的洞。
				air = q.hanGap * em;
			} else if (blank) {
				gap = 0;
				air = q.hanGap * size;
			} else if (clear && spaceStyle && !spaceStyle.code && prev === K.word && k === K.word) {
				capacity = gap * (1 - q.wordMin);
				this.spaces.push(i);
			} else if (
				cjk(prev) &&
				a.rule[i] !== '成对标点' &&
				!a.attached[i] &&
				(prev !== K.pair || style || spaceStyle)
			) {
				air += q.hanGap * (left?.size ?? p.em);
			}
			this.gap[i] = gap;
			this.gapCap[i] = capacity;
			let discount = 0,
				taken = -1;
			// 「：“」这样一收一开，两侧的空白只留一份。有一侧本来就没有空白时，剩下的那份要留着。
			const facing = prev !== K.open && k === K.open;
			if (
				clear &&
				(!spaceStyle || blank) &&
				bracket(prev) &&
				bracket(k) &&
				(!facing || (padded(i - 1) && padded(i)))
			) {
				if (prev !== K.open && this.half[i - 1]) {
					taken = i - 1;
					this.adjacent[i] = -1;
					// 一串标点只剩末尾那一份空白，它代表整串里最强的停顿：句号后引号的右侧按句号对待。
					this.tier[i] = Math.max(this.tier[i]!, this.tier[i - 1]!);
				} else if (k === K.open && this.half[i]) {
					taken = i;
					this.adjacent[i] = 1;
				}
				if (taken >= 0) discount = this.half[taken]!;
			}
			this.joint[i] = gap - discount + (a.kern[i] ?? 0);
			this.seam[i] = i ? air : 0;
			this.air[i + 1] = this.air[i]! + this.seam[i]!;
			this.natural[i + 1] =
				this.natural[i]! + a.width[i]! + a.before[i]! + a.after[i]! + this.joint[i]!;
			let share = 0;
			if (glyphs) {
				const space = elastic(spaceStyle) ? spaceStyle.size : 0;
				share = Math.max(0, glyphs[i]!) + space;
				this.lead[i] = space + Math.min(0, glyphs[i]!);
			}
			this.glyphs[i + 1] = this.glyphs[i]! + share;
			const sides = k === K.dot ? 2 : 1;
			for (let t = 0; t < 4; t++) {
				const cap = this.caps[t]!;
				cap[i + 1] =
					cap[i]! +
					(this.gapTier[i] === t ? capacity : 0) +
					(t ? 0 : share * this.tone.tracking) +
					(this.half[i] && this.tier[i] === t ? this.half[i]! * sides : 0) -
					(taken >= 0 && this.tier[taken] === t ? discount : 0);
			}
			this.spaceIndex[i + 1] = this.spaces.length;
			if (a.rule[i] === '断词') {
				const width = glyph('-', i - 1);
				this.hyphenOut[i] = width * PROTRUDE_END['-']! * q.protrusion;
				this.hyphen[i] = width - this.hyphenOut[i]!;
			}
		}
		this.legal[n] = LEGAL;
		this.spaceIndex[n + 1] = this.spaces.length;
	}

	private words() {
		const { a } = this,
			ids = new Map<string, number>();
		const id = (text: string) => {
			let value = ids.get(text);
			if (!value) {
				value = ids.size + 1;
				ids.set(text, value);
			}
			return value;
		};
		for (let i = 0; i < a.text.length; ) {
			let end = i + 1;
			if (a.kind[i] === K.word) {
				while (end < a.text.length && a.kind[end] === K.word && a.space[end]! < 0) end++;
				const word = a.text
					.slice(i, end)
					.join('')
					.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
					.toLowerCase();
				if (word) {
					this.startWord[i] = id(word);
					this.endWord[end] = id(word);
				}
			} else if (a.kind[i] === K.han) {
				this.startWord[i] = id(a.text[i]!);
				this.endWord[end] = id(a.text[i]!);
			}
			i = end;
		}
	}

	/** 每个西文字母的字号。并进前一个字母、不再自成一个字形的记成负数。 */
	private shapes() {
		const { a } = this,
			result = new Float64Array(a.text.length);
		for (const [start, end] of a.units) {
			if (a.kind[start] !== K.word) continue;
			for (let s = start, e = s; s < end; s = e) {
				const style = a.style[s];
				while (e < end && a.style[e] === style) e++;
				if (!elastic(style)) continue;
				result.fill(style.size, s, e);
				const word = a.text.slice(s, e).join(''),
					joins = style.ligatures?.filter((text) => word.includes(text));
				if (!joins?.length || word.length !== e - s) continue;
				for (let i = 0; i < word.length; ) {
					const { length } = joins.find((text) => word.startsWith(text, i)) ?? '';
					if (length) result.fill(-style.size, s + i + 1, s + i + length);
					i += length || 1;
				}
			}
		}
		return result;
	}

	private boundary(i: number) {
		const { a, p } = this,
			q = p.params,
			rule = a.rule[i]!,
			left = a.style[i - 1];
		let cost = 0;
		if (rule === '') cost = [0, q.insideWord, q.enclitic, q.proclitic][a.inner[i] ?? 0]!;
		else if (rule === '数字接汉字') cost = q.digitHan;
		else if (rule === '破折省略避头') cost = q.dashStart;
		// 句点后面断开会被看成一句话说完了，比斜杠、连字符难认。
		else if (rule === '分隔符')
			cost = (left?.code ? q.codeSeparator : q.separator) * (a.text[i - 1] === '.' ? 3 : 1);
		else if (rule === '大小写交界') cost = q.codeHump;
		else if (rule === '断词') cost = this.hyphenCost(i);
		else if (emergencies.has(rule)) {
			this.legal[i] = EMERGENCY;
			this.breakCost[i] = q.emergency * (rule === '紧急拆词' ? 1 : 2);
			return;
		} else return;
		if (i && i < a.text.length && !this.paused(i)) {
			cost += q.unpaused;
			if (this.alone(i - 1)) cost += q.loneLetter;
		}
		this.legal[i] = i ? LEGAL : 0;
		this.breakCost[i] = cost;
	}

	/** 断开一个词的代价。首字母大写的多半是专名；只剩两三个字母的那一头，看不出是什么词。 */
	private hyphenCost(i: number) {
		const { a, p, tone } = this,
			q = p.params;
		let start = i,
			end = i;
		while (start > 0 && a.kind[start - 1] === K.word && a.space[start]! < 0) start--;
		while (end < a.text.length && a.kind[end] === K.word && (end === i || a.space[end]! < 0)) end++;
		const letters = (from: number, to: number) =>
			a.text.slice(from, to).filter((ch) => letter.test(ch)).length;
		return (
			tone.hyphen +
			(/^\P{L}*\p{Lu}/u.test(a.text.slice(start, i).join('')) ? q.hyphenCapital : 0) +
			(end === a.text.length ? q.hyphenLast : 0) +
			(letters(start, i) < 3 || letters(i, end) < 4 ? q.hyphenShort : 0)
		);
	}

	/** 前面刚停顿过：点号、省略号或破折号，后面还可以跟着收尾的引号与括号。 */
	private paused(i: number) {
		const { a } = this;
		let j = i - 1;
		while (j > 0 && (a.kind[j] === K.close || /[’”'")\]]/u.test(a.text[j]!))) j--;
		return (
			/[\u2014\u2026,.;:!?]/u.test(a.text[j]!) || a.kind[j] === K.pause || a.kind[j] === K.stop
		);
	}

	/** 自成一词的单个字母，后面是空格。 */
	private alone(i: number) {
		const { a } = this;
		return (
			a.kind[i] === K.word &&
			a.space[i + 1]! >= 0 &&
			letter.test(a.text[i]!) &&
			(!i || a.space[i]! >= 0 || a.kind[i - 1] !== K.word || /^[("'“‘[]/u.test(a.text[i - 1]!))
		);
	}

	/** 从 s 到 e 至少要占多宽：能收的都收到底，行缘也按收过的算。 */
	least(s: number, e: number) {
		let width = this.natural[e]! - this.natural[s]! - this.joint[s]!;
		for (const cap of this.caps) width -= cap[e]! - cap[s]!;
		return width;
	}

	/** 断点从小到大。整段放不进最窄一行的词才逐字素开放。 */
	points(narrowest: number) {
		const points = [0],
			n = this.a.text.length,
			goal: Goal = { mode: 'justify', target: 0, indent: 0 },
			out = new Evaluation();
		/** 下界把行首收不掉的间距也算成能收，只用来粗筛，放不放得下以真排一行为准。 */
		const fits = (s: number, e: number) => {
			if (this.least(s, e) <= narrowest - this.p.em) return true;
			evaluate(this, s, e, narrowest, goal, out);
			return !out.overflow;
		};
		let last = 0;
		for (let i = 1; i <= n; i++) {
			if (this.legal[i] !== LEGAL) continue;
			if (!fits(last, i))
				for (let j = last + 1; j < i; j++) if (this.legal[j] === EMERGENCY) points.push(j);
			points.push(i);
			last = i;
		}
		return points;
	}
}

/** 一行的评分结果。规划时反复复用同一个对象。 */
export class Evaluation {
	natural = 0;
	used = 0;
	looseness = 0;
	/** 只含放宽或缩紧的代价，行越短越大，用来提前停止枚举。 */
	strain = 0;
	cost = 0;
	overflow = 0;
	orphan = false;
	/** 西文字距用掉了几成，收紧为负。 */
	tracking = 0;
	/** 没有拉满，右侧留白。 */
	ragged = false;
	head = 0;
	tail = 0;
	/** 四类空白各能收多少、收掉几成。 */
	readonly caps: [number, number, number, number] = [0, 0, 0, 0];
	readonly ratios: [number, number, number, number] = [0, 0, 0, 0];
}
/** 整段共用的目标。target 只用于均衡，indent 是首行比其余各行缩进多少。 */
export interface Goal {
	mode: Mode;
	target: number;
	indent: number;
}

/** 右侧的空余占到行宽的几成才算显眼。没有缝可拉的行常常只短一点，不该和短一大截的一样贵。 */
const evident = 0.1;
/** 占到几成就开始像段落的结尾。 */
const hollow = 0.2;
/** 行内西文字形合计的字号。 */
const lettering = (g: Geometry, s: number, e: number) => g.glyphs[e]! - g.glyphs[s]! - g.lead[s]!;
/** 行内可以拉开的空合计多宽。前缀和相减会剩一点残差，只有一个词的行要算成没有空。 */
function openness(g: Geometry, s: number, e: number) {
	const air = g.air[e]! - g.air[s]! - g.seam[s]!;
	return air > 1e-6 ? air : 0;
}

/**
 * 把余量摊到各缝，返回相对放宽。西文行的字距跟着词距一起动，词距放宽到 full 时字距用满，
 * 往后全由词距承担。
 */
function stretch(slack: number, air: number, letters: number, full: number) {
	const x = slack / (air + letters / full);
	return x <= full ? x : (slack - letters) / air;
}

export function evaluate(
	g: Geometry,
	s: number,
	e: number,
	width: number,
	goal: Goal,
	out: Evaluation,
) {
	const { a, p, tone } = g,
		q = p.params,
		end = e - 1,
		last = e === a.text.length;
	const head = q.trimOpening && !a.leftBarrier[s] && a.kind[s] === K.open ? g.half[s]! : 0;
	const tail =
		!a.rightBarrier[end] && a.kind[end]! >= K.close && a.kind[end]! <= K.stop ? g.half[end]! : 0;
	const natural =
		g.natural[e]! -
		g.natural[s]! -
		g.joint[s]! -
		head -
		tail -
		(a.leftBarrier[s] || (a.kind[s] === K.open && !head) ? 0 : g.outStart[s]!) -
		(a.rightBarrier[end] || g.hyphen[e] ? 0 : g.outEnd[end]!) +
		g.hyphen[e]!;
	const air = openness(g, s, e),
		letters = lettering(g, s, e) * tone.tracking,
		{ caps, ratios } = out,
		need = natural - width;
	let strain = 0;
	ratios.fill(0);
	out.tracking = 0;
	out.head = head;
	out.tail = tail;
	out.natural = natural;
	out.overflow = 0;
	out.ragged = false;
	out.looseness = 0;
	if (need > 0) {
		const { weights, roots } = g;
		let rest = need,
			flow = 0;
		for (let t = 0; t < 4; t++) {
			const prefix = g.caps[t]!;
			let cap = prefix[e]! - prefix[s]! - (g.gapTier[s] === t ? g.gapCap[s]! : 0);
			if (!t) cap -= tone.tracking * g.lead[s]!;
			// 行首接缝不在行内：相邻标点已收的一侧退回来，再扣掉行缘默认收掉的。
			const joint = g.adjacent[s]!;
			if (joint) {
				const at = joint < 0 ? s - 1 : s;
				if (g.tier[at] === t) cap += g.half[at]!;
			}
			if (head && g.tier[s] === t) cap -= head;
			if (tail && g.tier[end] === t) cap -= tail;
			caps[t] = Math.max(0, cap);
			flow += caps[t]! / roots[t]!;
		}
		// 各类收掉的比例与权重的平方根成反比，这样总代价最小；先到顶的退出，余下的继续分。
		let level = flow > 0 ? rest / flow : Infinity;
		for (const t of g.order) {
			if (level <= roots[t]!) break;
			rest -= caps[t]!;
			flow -= caps[t]! / roots[t]!;
			level = flow > 1e-9 ? rest / flow : Infinity;
		}
		const excess = level === Infinity ? Math.max(0, rest) : 0;
		for (let t = 0; t < 4; t++) {
			const ratio = Math.min(1, level / roots[t]!);
			ratios[t] = ratio;
			strain += (weights[t]! * caps[t]! * ratio ** 3) / p.em;
		}
		if (excess > q.tolerance) {
			out.overflow = excess;
			strain += q.overflow * (1 + excess / p.em);
		}
		out.used = width + excess;
		out.tracking = -ratios[0];
		out.looseness = (ratios[0] * letters + excess - need) / Math.max(air, p.em / 2);
	} else {
		const slack = -need;
		out.used = natural;
		if (goal.mode === 'ragged') {
			if (!last) strain = (slack / Math.max(width, 1)) ** 2;
			out.ragged = true;
		} else if (goal.mode === 'balance') {
			if (!last) strain = q.balance * ((natural - goal.target) / p.em) ** 2;
			out.ragged = true;
		} else if (last) out.ragged = slack > q.tolerance;
		else if (slack > q.tolerance) {
			// 拉满与留白各有代价，取便宜的一种；两者都随空余递增，合起来仍然单调。
			const x = stretch(slack, air, letters, g.full),
				stretched = x * x * x,
				blank = slack / Math.max(width, 1),
				[fixed, slope] = tone.shortfall,
				short = fixed * Math.min(1, blank / evident) + slope * blank;
			if (stretched <= short) {
				out.looseness = x;
				out.tracking = Math.min(1, x / g.full);
				out.used = width;
				strain = stretched;
			} else {
				out.ragged = true;
				strain = short + tone.hollow * Math.max(0, blank - hollow) ** 2;
			}
		} else out.used = width;
	}
	out.strain = strain;
	// 均衡先求最少的行数，再比较各行是否一样长。
	let cost = (goal.mode === 'balance' ? 1000 : q.line) + strain + g.breakCost[e]!;
	out.orphan = last && s > 0 && s > g.orphanAfter;
	if (out.orphan) cost += q.orphan;
	else if (last && s > 0) {
		if (g.western) cost += tone.shortLast * Math.max(0, 1 - natural / (width * 0.25)) ** 2;
		else if (natural < goal.indent + p.em / 2) cost += tone.shortLast;
	}
	if (goal.mode === 'balance' && !last) {
		if (!bracket(a.kind[end]!) && !ASCII_POINT.includes(a.text[end]!)) cost += q.balanceBreak;
		if (a.inner[e]) cost += q.balanceWord;
	}
	out.cost = cost;
}

/** 已经选定的一行，供比较相邻两行。x 是相对放宽。 */
export interface Shape {
	s: number;
	e: number;
	x: number;
	ragged: boolean;
}

/** 两行词距在水平方向重叠的总宽度。看得见的河流要连着几行，两行之间越少越不容易连成。 */
function overlap(g: Geometry, upper: Shape, lower: Shape) {
	const place = (line: Shape, index: number) => {
		const i = g.spaces[index]!,
			x = Math.max(line.x, -1),
			tracking = g.tone.tracking * Math.min(1, Math.max(-1, x / g.full));
		const left =
			g.natural[i]! -
			g.natural[line.s]! -
			g.joint[line.s]! +
			x * (g.air[i]! - g.air[line.s]! - g.seam[line.s]!) +
			tracking * lettering(g, line.s, i);
		return [left, left + g.gap[i]! + x * g.seam[i]! + tracking * g.lead[i]!] as const;
	};
	let i = g.spaceIndex[upper.s + 1]!,
		j = g.spaceIndex[lower.s + 1]!,
		sum = 0;
	const iEnd = g.spaceIndex[upper.e]!,
		jEnd = g.spaceIndex[lower.e]!;
	while (i < iEnd && j < jEnd) {
		const [a, b] = place(upper, i),
			[c, d] = place(lower, j);
		sum += Math.max(0, Math.min(b, d) - Math.max(a, c));
		if (b < d) i++;
		else j++;
	}
	return sum;
}

/** 相邻两行之间的代价：松紧、连续断词、首尾同字、词距上下连通。 */
export function adjacency(g: Geometry, upper: Shape, lower: Shape) {
	const { params: q, em } = g.p,
		{ tone } = g,
		n = g.a.text.length;
	let cost = 0;
	if (!upper.ragged && !lower.ragged && lower.e < n) {
		const step = upper.x - lower.x,
			loose = Math.min(upper.x, lower.x) - q.noticeable;
		cost += tone.contrast * step * step;
		if (loose > 0) cost += tone.streak * loose;
	}
	if (g.hyphen[upper.e] && g.hyphen[lower.e]) cost += q.hyphenLadder;
	if (g.startWord[upper.s] && g.startWord[upper.s] === g.startWord[lower.s])
		cost += tone.repeatStart;
	if (lower.e < n && g.endWord[upper.e] && g.endWord[upper.e] === g.endWord[lower.e])
		cost += tone.repeatEnd;
	if (tone.river && g.spaces.length > 1) cost += (tone.river * overlap(g, upper, lower)) / em;
	return cost;
}

/** 离行中最近、又不会拆开西文词的一道缝；没有时返回 -1。 */
function middleSeam(g: Geometry, s: number, e: number) {
	const { a } = g,
		middle = (s + e) / 2;
	let best = -1;
	for (let i = s + 1; i < e; i++) {
		if (!a.style[i] || !g.seam[i] || a.space[i]! >= 0) continue;
		if (best < 0 || Math.abs(i - middle) < Math.abs(best - middle)) best = i;
	}
	return best;
}

/** 收集一行里的间距，相邻且相同的并成一串。 */
class Runs {
	readonly list: (Run & { spaced: boolean })[] = [];
	/** 每串真正需要调整的末端。词距串会顺带收进后面的原样文字，收尾时去掉。 */
	private readonly ends: Position[] = [];
	private readonly p: Paragraph;
	constructor(p: Paragraph) {
		this.p = p;
	}
	/** 最近一串是否正好结束在这个位置。 */
	touches(at: number) {
		const last = this.ends.at(-1);
		return !!last && this.p.offsets[last.fragment]! + last.offset === at;
	}
	/** word 为空表示这一段里没有空格，跟着前一串走。 */
	add(
		at: number,
		stop: number,
		run: Pick<Run, 'letter' | 'before' | 'fullWidth' | 'unkerned'> & { word?: number },
		plain = false,
	) {
		const { list, ends, p } = this,
			previous = list.at(-1),
			start = position(p.offsets, at),
			end = position(p.offsets, stop);
		// 末端落在下一片段开头时记成本片段末尾，渲染端按片段取文字。
		if (!end.offset && end.fragment > start.fragment) {
			end.fragment = start.fragment;
			end.offset = p.offsets[start.fragment + 1]! - p.offsets[start.fragment]!;
		}
		if (
			previous &&
			!run.before &&
			previous.fullWidth === run.fullWidth &&
			previous.unkerned === run.unkerned &&
			previous.end.fragment === start.fragment &&
			previous.end.offset === start.offset &&
			Math.abs(previous.letter - run.letter) < 1e-6 &&
			(run.word === undefined || !previous.spaced || Math.abs(previous.word - run.word) < 1e-6)
		) {
			previous.end = end;
			if (run.word !== undefined) {
				previous.word = run.word;
				previous.spaced = true;
			}
			if (!plain) ends[list.length - 1] = end;
			return;
		}
		if (plain) return;
		const spaced = run.word !== undefined;
		list.push({ start, end, ...run, word: run.word ?? 0, spaced });
		ends.push(end);
	}
	finish(): Run[] {
		return this.list.map(({ spaced: _, ...run }, i) => ({ ...run, end: this.ends[i]! }));
	}
}
/** 小到显示不出来的间距不值得多包一个盒。 */
const tidy = (value: number) => (Math.abs(value) < 1e-3 ? 0 : value);

/**
 * 把选中的一行展开成逐串的间距。upper 是上一行，西文末行的词距向它靠拢；
 * correction 是渲染端实测后要扣掉的宽度，这时字距沿用上一次的 fixed：字距从无到有会让浏览器
 * 关掉连字，行宽跟着跳变，校正就收不住了。
 */
export function materialize(
	g: Geometry,
	s: number,
	e: number,
	width: number,
	goal: Goal,
	upper?: Shape,
	correction = 0,
	fixed?: number,
): Omit<Line, 'pairCost'> {
	const out = new Evaluation();
	// 不到一个像素的差额集中放进一道缝：均分以后每份低于浏览器的取整单位，写了也不生效。
	const nudged = Math.abs(correction) < 1 && correction ? middleSeam(g, s, e) : -1,
		nudge = nudged < 0 ? 0 : correction;
	evaluate(g, s, e, width - (correction - nudge), goal, out);
	const { a, p, tone } = g,
		air = openness(g, s, e),
		locate = (n: number) => position(p.offsets, n);
	const letters = lettering(g, s, e),
		{ ratios } = out,
		// 末行不拉满，词距跟着上一行走一点，免得段尾突然变密。
		follows = goal.mode === 'justify' && g.western && e === a.text.length && upper && out.ragged;
	if (follows) {
		const room = stretch(width - out.natural, air, tone.tracking * letters, g.full);
		out.looseness = Math.min(0.15, room, Math.max(0, upper.x));
		out.tracking = Math.min(1, out.looseness / g.full);
	}
	let loose = Math.max(0, out.looseness),
		tracking = letters ? tone.tracking * out.tracking : 0;
	// 补偿让这一行改成不拉满，字距就跟着去掉；只有一个词的行没有词距可调，也只能动字距。
	if (fixed !== undefined && air && !out.ragged) tracking = fixed;
	// 字距取到 1/60 px 的整数倍：有的浏览器按这个精度保存长度，一行几十个字母会积出明显的误差。
	// 取整差出来的归词距，没有词距可调的行就不取整。末行没有拉满，往小里取，免得冒出版心。
	const words = tidy(out.caps[0] - tone.tracking * letters),
		step = 60 * p.em,
		round = follows ? Math.floor : Math.round;
	if (loose ? air > 0 : words > 0) tracking = round(tracking * step) / step;
	const tracked = tracking * letters;
	if (follows) out.used = out.natural + loose * air + tracked;
	else if (ratios[0]) ratios[0] = words > 0 ? (ratios[0] * out.caps[0] + tracked) / words : 0;
	else if (air && (loose || tracked)) loose = (out.used - out.natural - tracked) / air;
	const left = new Float64Array(e - s),
		right = new Float64Array(e - s);
	const trimmed = (i: number, side: 'left' | 'right') =>
		side === 'left'
			? (i === s && out.head > 0) || (i > s && g.adjacent[i] === 1)
			: (i === e - 1 && out.tail > 0) || (i + 1 < e && g.adjacent[i + 1] === -1);
	for (let i = s; i < e; i++) {
		const h = g.half[i]!,
			k = a.kind[i]!,
			blank = a.blank[i];
		if (blank) [left[i - s], right[i - s]] = blank;
		if (!h) continue;
		const take = ratios[g.tier[i]!]! * h;
		left[i - s] = trimmed(i, 'left') ? h : k === K.open || k === K.dot ? take : 0;
		right[i - s] = trimmed(i, 'right') ? h : k === K.open ? 0 : take;
	}
	const runs = new Runs(p);
	let carry = 0;
	for (let i = s; i < e; i++) {
		if (i === nudged) carry -= nudge;
		const inner = i + 1 < e,
			spaced = inner && a.space[i + 1]! >= 0;
		const seam = inner
			? g.gap[i + 1]! -
				(spaced ? g.original[i + 1]! : 0) -
				ratios[g.gapTier[i + 1]!]! * g.gapCap[i + 1]! +
				loose * g.seam[i + 1]!
			: 0;
		const style = a.style[i],
			at = a.at[i]!,
			latin = a.kind[i] === K.word;
		let before = carry - left[i - s]!,
			letter = -right[i - s]!;
		carry = 0;
		if (i === s && !a.leftBarrier[s] && (a.kind[s] !== K.open || out.head))
			before -= g.outStart[s]!;
		if (tracking && latin && elastic(style)) letter += tracking * style.size;
		if (!spaced && seam) {
			// 汉字后面的间距记在它自己的字距里。西文词尾和成对的破折号不能加字距，
			// 那会拆开字偶与合字，留给后一个字素的前边距。
			if (style && !latin && a.kind[i] !== K.pair) letter += seam;
			else carry = seam;
		}
		if (style) {
			const run = {
				letter: tidy(letter),
				before: tidy(before),
				fullWidth: !!a.full[i],
				unkerned: !!a.blank[i],
			};
			// 前边距落在西文词首时把整个词包进来，只包首字母会拆开字偶。收窄的引号自己一串。
			const inWord =
				latin && i > s && a.kind[i - 1] === K.word && !a.blank[i - 1] && runs.touches(at);
			runs.add(at, a.end[i]!, run, !run.letter && !run.before && !run.fullWidth && !inWord);
		}
		if (spaced) {
			const own = a.spaceStyle[i + 1],
				letter = tracking && elastic(own) ? tidy(tracking * own.size) : 0;
			if (letter || Math.abs(seam) > 1e-6)
				runs.add(a.space[i + 1]!, a.spaceEnd[i + 1]!, {
					letter,
					word: seam,
					before: 0,
					fullWidth: false,
					unkerned: false,
				});
		}
	}
	const rules = new Set<string>();
	if (a.rule[e]) rules.add(a.rule[e]!);
	if (a.inner[e]) rules.add(['', '词内', '虚词避头', '虚词避尾'][a.inner[e]!]!);
	return {
		start: locate(s ? a.cut[s]! : a.begin),
		end: locate(e === a.text.length ? a.limit : a.cut[e]!),
		break: e === a.text.length ? (a.hard ? 'source' : 'end') : 'wrap',
		...(g.hyphen[e] && { hyphen: { outdent: g.hyphenOut[e]! } }),
		natural: out.natural,
		available: width,
		used: out.used + (correction - nudge),
		outdent: g.hyphen[e] || a.rightBarrier[e - 1] ? 0 : g.outEnd[e - 1]!,
		looseness: out.looseness,
		tracking,
		compression: [words, ...out.caps.slice(1)].map((cap, t) =>
			ratios[t] ? ratios[t]! * cap : 0,
		) as Line['compression'],
		overflow: out.overflow,
		orphan: out.orphan,
		cost: out.cost,
		rules: [...rules],
		runs: runs.finish(),
	};
}
