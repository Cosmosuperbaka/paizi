/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分或已检查的区间给出。 */
import { inkOf } from './metrics.ts';
import type { Line, Mode, Position, Run, TextFragment, Tone } from './model.ts';
import type { Paragraph } from './prepare.ts';
import { joined, K, position, type Section } from './section.ts';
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
const phraseCost = (tone: Tone, reason: string) =>
	reason === '数值与单位' || reason === '连续数词'
		? (tone.quantity ?? tone.stranded ?? 0)
		: (tone.stranded ?? 0);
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
	/** 只在命中术语时分配。按接缝存术语独占一行时的自然宽度。 */
	readonly termWidth?: Float64Array;
	/** 行首、行尾那个字或词的编号，0 表示不比较。 */
	readonly startWord: Int32Array;
	readonly endWord: Int32Array;
	/** 西文词距所在的接缝，河流只看它们。 */
	readonly spaces: number[] = [];
	readonly spaceIndex: Int32Array;
	/** 西文字形（连同词间空格）的字号前缀和，字距乘上它就是分担掉的宽度。 */
	readonly glyphs: Float64Array;
	/** 一个词间空格还承受前一个字形和它自己的两份字距。分配时先预扣，写回时等量归还。 */
	readonly compensation: Float64Array;
	/** 从这里起行时要扣掉多少：收掉的空格不在行内；连字正好从中断开，后一半又自成一个字形。 */
	readonly lead: Float64Array;
	readonly orphanAfter: number;
	readonly western: boolean;
	readonly tone: Tone;
	/** 字距上下限提前落到浏览器的网格上，避免取整后突破上限。 */
	readonly track: number;
	readonly tight: number;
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
		this.compensation = column();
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
		const unit = 60 * p.em;
		const grid = (value: number) => Math.floor(value * unit + 1e-9) / unit;
		this.track = grid(this.tone.tracking);
		this.tight = Math.min(this.track, grid(this.tone.tightTracking ?? this.tone.tracking));
		this.full = Math.max(1 - q.wordMin, 1e-6);
		this.weights = q.squeeze.map((weight) => Math.max(weight, 1e-6));
		this.roots = this.weights.map(Math.sqrt);
		this.order = [0, 1, 2, 3].sort((x, y) => this.weights[x]! - this.weights[y]!);
		this.words();
		const glyphs = this.track ? this.shapes() : undefined;
		const glyph = (text: string, i: number) => p.measure(text, a.style[i]!);
		/** 靠特性换成全宽的，量到的是换之前的字形，不作数。 */
		const measuredInk = (i: number) => (a.full[i] ? undefined : inkOf(a.style[i], a.text[i]!));
		/** 占满一格的标点，字面只在半边，另半边是空白。比例宽度的、画在正中的没有这份空白。 */
		const padded = (i: number) => {
			const style = a.style[i],
				size = style?.size ?? p.em,
				ink = measuredInk(i);
			return (
				Math.abs(a.width[i]! - (style?.tracking ?? 0) - size) <= size * 0.02 &&
				// 居中的间隔号可以左右等量收。普通居中标点没有足够的单侧空白。
				(a.kind[i] === K.dot || !ink || Math.abs(1 - ink[0] - ink[1]) >= 0.2)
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
				const ink = measuredInk(i);
				const blank = !ink
					? 1
					: k === K.dot
						? Math.min(ink[0], 1 - ink[1])
						: k === K.open
							? ink[0]
							: 1 - ink[1];
				// 字面靠一侧，不等于另一半全空。笔画跨过中线时只能收到笔画为止。
				const empty = Math.max(0, blank * (a.width[i]! - (style?.tracking ?? 0)));
				this.half[i] = Math.min(size / (k === K.dot ? 4 : 2), empty);
				this.tier[i] = k === K.pause ? 2 : k === K.stop ? 3 : 1;
				// 行缘收掉半个字宽以后，墨迹外面往往还空着一截，比汉字自己的留白宽，看上去就缺了个口。
				if (ink && k !== K.dot) {
					(k === K.open ? this.outStart : this.outEnd)[i] =
						Math.max(0, empty - this.half[i]! - (size * q.hanGap) / 2) * q.protrusion;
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
				// 避免把「北京—上海」中的连接号或「和／或」中的分隔号单独撑开。
				prev !== K.connector &&
				k !== K.connector &&
				a.rule[i] !== '成对标点' &&
				a.rule[i] !== '数字组合' &&
				a.rule[i] !== '不换行空格' &&
				a.rule[i] !== '黏字符' &&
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
				const outside = this.spaces.at(-1) === i ? space + (elastic(left) ? left.size : 0) : 0;
				this.compensation[i] = outside;
				share = Math.max(0, glyphs[i]!) + space - outside;
				this.lead[i] = space - outside + Math.min(0, glyphs[i]!);
			}
			this.glyphs[i + 1] = this.glyphs[i]! + share;
			const sides = k === K.dot ? 2 : 1;
			for (let t = 0; t < 4; t++) {
				const cap = this.caps[t]!;
				cap[i + 1] =
					cap[i]! +
					(this.gapTier[i] === t ? capacity : 0) +
					(t ? 0 : share * this.tight) +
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
		if (a.terms && this.tone.term) {
			const widths = column();
			this.termWidth = widths;
			// 相交处只收费一次，优先保住实际较窄的词，不能按字数猜宽度。
			for (const { start, from, end } of a.terms) {
				const width = endAt(this, end) - startAt(this, start);
				if (width <= 0) continue;
				for (let i = from; i < end; i++) if (!widths[i] || width < widths[i]!) widths[i] = width;
			}
		}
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
				let hyphens = false;
				while (end < a.text.length && a.kind[end] === K.word && joined(a, end)) {
					if (a.rule[end] === '断词') hyphens = true;
					end++;
				}
				const original = a.text.slice(i, end).join('');
				if (hyphens) this.hyphenCosts(i, end, original);
				const word = original.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();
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
		else if (rule === '断词') cost = this.breakCost[i]!;
		else if (emergencies.has(rule)) {
			this.legal[i] = EMERGENCY;
			this.breakCost[i] = q.emergency * (rule === '紧急拆词' ? 1 : 2);
			return;
		} else return;
		if (i && i < a.text.length && !this.paused(i)) {
			cost += q.unpaused;
			if (this.alone(i - 1)) cost += q.loneLetter;
			if (a.stranded[i]) cost += phraseCost(this.tone, a.stranded[i]!);
		}
		this.legal[i] = i ? LEGAL : 0;
		this.breakCost[i] = cost;
	}

	/** 每个词只数一次字母。断点很多时，逐个回头找词首、再数到词尾会反复扫描整词。 */
	private hyphenCosts(start: number, end: number, word: string) {
		const { a, p, tone } = this,
			q = p.params;
		const base =
			tone.hyphen +
			(/^\P{L}*\p{Lu}/u.test(word) ? q.hyphenCapital : 0) +
			(end === a.text.length ? q.hyphenLast : 0);
		// 从两端各找足够多的字母，撇号和引号不计。中间的所有断点都不会留下短断片。
		const edge = (i: number, step: number, left: number) => {
			while (i >= start && i < end) {
				if (letter.test(a.text[i]!) && --left === 0) return i;
				i += step;
			}
			return i;
		};
		const third = edge(start, 1, 3),
			fourthLast = edge(end - 1, -1, 4);
		for (let i = start + 1; i < end; i++)
			if (a.rule[i] === '断词')
				this.breakCost[i] = base + (i <= third || i > fourthLast ? q.hyphenShort : 0);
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

	/** 断点从小到大。整段放不进最窄一行的词才逐字素开放。 */
	points(narrowest: number, mode: Mode = 'justify') {
		const points = [0],
			n = this.a.text.length,
			goal: Goal = { mode, target: 0, indent: 0 },
			out = new Evaluation();
		/** 先用含行缘和连字符的自然宽度。真要挤压时才分配各级空白。 */
		const fits = (s: number, e: number) => {
			if (endAt(this, e) - startAt(this, s) <= narrowest + this.p.params.tolerance) return true;
			evaluate(this, s, e, narrowest, goal, out);
			return !out.overflow;
		};
		let last = 0;
		for (let i = 1; i <= n; i++) {
			if (this.legal[i] !== LEGAL || this.a.reserve[i]) continue;
			if (last + 1 < i && !fits(last, i)) {
				// 先按原文的软连字符分段。某段仍放不下才用其中的自动断词，最后才逐字素拆。
				let from = last;
				for (let j = last + 1; j <= i; j++) {
					if (j !== i && !this.a.reserve[j]) continue;
					if ((from === last && j === i) || !fits(from, j))
						for (let k = from + 1; k < j; k++) if (this.legal[k] === EMERGENCY) points.push(k);
					if (j !== i) points.push(j);
					from = j;
				}
			}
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
	/** 放宽与右端留空两者的代价下界。不计未拉满时的额外罚分。 */
	stretchFloor = 0;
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
/** 整段共用的目标。target 是标题每行希望剩下的宽度，indent 是首行缩进。 */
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

/** 不拉不挤时，一行的宽度等于行尾坐标减去行首坐标。两端各自只跟断点有关。 */
const trimHead = (g: Geometry, s: number) =>
	g.p.params.trimOpening && !g.a.leftBarrier[s] && g.a.kind[s] === K.open ? g.half[s]! : 0;
const trimTail = (g: Geometry, end: number) =>
	!g.a.rightBarrier[end] && g.a.kind[end]! >= K.close && g.a.kind[end]! <= K.stop
		? g.half[end]!
		: 0;
export const startAt = (g: Geometry, s: number, head = trimHead(g, s)) =>
	g.natural[s]! +
	g.joint[s]! +
	head +
	(g.a.leftBarrier[s] || (g.a.kind[s] === K.open && !head) ? 0 : g.outStart[s]!);
export const endAt = (g: Geometry, e: number, tail = trimTail(g, e - 1)) =>
	g.natural[e]! -
	tail -
	(g.a.rightBarrier[e - 1] || g.a.rule[e] === '断词' ? 0 : g.outEnd[e - 1]!) +
	g.hyphen[e]!;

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
	const head = trimHead(g, s),
		tail = trimTail(g, end);
	const natural = endAt(g, e, tail) - startAt(g, s, head);
	const air = openness(g, s, e),
		letters = lettering(g, s, e) * (natural > width ? g.tight : g.track),
		{ caps, ratios } = out,
		need = natural - width;
	let strain = 0;
	ratios.fill(0);
	out.stretchFloor = 0;
	out.tracking = 0;
	out.head = head;
	out.tail = tail;
	out.natural = natural;
	out.overflow = 0;
	out.ragged = false;
	out.looseness = 0;
	if (need > 0 && goal.mode !== 'justify') {
		// 左齐和标题不为塞进最后几个字而收紧。放不下的整块仍如实报告超宽。
		out.used = natural;
		out.ragged = true;
		if (need > q.tolerance) {
			out.overflow = need;
			strain = q.overflow * (1 + need / p.em);
		}
	} else if (need > 0) {
		const { weights, roots } = g;
		let rest = need,
			flow = 0;
		for (let t = 0; t < 4; t++) {
			const prefix = g.caps[t]!;
			let cap = prefix[e]! - prefix[s]! - (g.gapTier[s] === t ? g.gapCap[s]! : 0);
			if (!t) cap -= g.tight * g.lead[s]!;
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
		out.looseness = Math.min(0, (ratios[0] * letters + excess - need) / Math.max(air, p.em / 2));
	} else {
		const slack = -need;
		out.used = natural;
		if (goal.mode === 'ragged') {
			if (!last) out.stretchFloor = strain = (slack / Math.max(width, 1)) ** 2;
			out.ragged = true;
		} else if (goal.mode === 'balance') out.ragged = true;
		else if (last) out.ragged = slack > q.tolerance;
		else if (slack > q.tolerance) {
			// 拉满与留白各有代价，取便宜的一种；两者都随空余递增，合起来仍然单调。
			const x = stretch(slack, air, letters, g.full),
				// 刚过界线的松行加价。超过三倍以后，立方项已经占主导，给额外的代价封顶。
				surplus = tone.loose ? Math.min(2 * q.noticeable, Math.max(0, x - q.noticeable)) : 0,
				stretched =
					x * x * x + Math.min(tone.looseCap ?? Infinity, (tone.loose ?? 0) * surplus * surplus),
				blank = slack / Math.max(width, 1),
				[fixed, slope] = tone.shortfall,
				short = fixed * Math.min(1, blank / evident) + slope * blank;
			out.stretchFloor = Math.min(stretched, short);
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
	if (goal.mode === 'balance') strain += q.balance * ((width - natural - goal.target) / p.em) ** 2;
	let cost = q.line + strain + g.breakCost[e]!;
	// 术语长到需要整行容纳时，移到下一行也未必有用。折扣随该行的实际可用宽度重算。
	if (g.termWidth?.[e] && width > 0)
		cost += (tone.term ?? 0) * Math.max(0, Math.min(1, 2 - (2 * g.termWidth[e]!) / width)) ** 2;
	out.orphan = last && s > 0 && s > g.orphanAfter;
	if (out.orphan) cost += q.orphan * (goal.mode === 'justify' ? (tone.orphanScale ?? 1) : 1);
	else if (last && s > 0) {
		if (g.western && width > 0)
			cost += tone.shortLast * Math.max(0, 1 - natural / (width * 0.25)) ** 2;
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
	/** 这一行在版心里的实际起点。 */
	start: number;
	/** 两端对齐时的可用宽度，供末行跟随上一行的词距。其他模式为 0。 */
	followWidth: number;
}

/** 末行只略微跟随上一行的松紧，且不能超出实际余量。 */
function following(g: Geometry, s: number, e: number, slack: number, upper: Shape) {
	const room = stretch(slack, openness(g, s, e), g.track * lettering(g, s, e), g.full);
	return Math.min(0.15, room, Math.max(0, upper.x));
}

/**
 * 字距取整的尾差要由词距接住。设整行待分配的量为 d，可以收的词距为 c，
 * 则压紧时须有 -c ≤ d - 字距 × 字号之和 ≤ 0。只在可行区间里找最近的 1/60 px。
 * 一行只有一道空格或根本不准收词距时，区间中可能没有格点，这时保留原精度。
 */
function snap(g: Geometry, requested: number, letters: number, delta: number, capacity: number) {
	if (!letters) return 0;
	const step = 60 * g.p.em,
		low = delta < 0 ? Math.max(-g.tight, delta / letters) : 0,
		high =
			delta < 0 ? Math.min(0, (delta + capacity) / letters) : Math.min(g.track, delta / letters),
		from = Math.ceil(low * step - 1e-8),
		to = Math.floor(high * step + 1e-8);
	return from <= to
		? Math.max(from, Math.min(to, Math.round(requested * step))) / step
		: Math.max(low, Math.min(high, requested));
}

/** 两行词距在水平方向重叠的总宽度。看得见的河流要连着几行，两行之间越少越不容易连成。 */
function overlap(g: Geometry, upper: Shape, lower: Shape) {
	let i = g.spaceIndex[upper.s + 1]!,
		j = g.spaceIndex[lower.s + 1]!,
		sum = 0;
	const iEnd = g.spaceIndex[upper.e]!,
		jEnd = g.spaceIndex[lower.e]!;
	if (i === iEnd || j === jEnd) return 0;
	const positions = (line: Shape) => {
		const { s, e } = line,
			{ a } = g,
			start = startAt(g, s);
		let x = Math.max(line.x, -1);
		const follows = line.followWidth && g.western && e === a.text.length && line.ragged;
		if (follows) {
			const natural = endAt(g, e) - start;
			x = following(g, s, e, line.followWidth - natural, upper);
		}
		const air = openness(g, s, e),
			letters = lettering(g, s, e);
		if (x < 0 && air) x *= Math.max(air, g.p.em / 2) / air;
		let tracking = (x < 0 ? g.tight : g.track) * Math.min(1, Math.max(-1, x / g.full));
		if (!x && letters && g.p.params.wordMin === 1 && line.followWidth && !line.ragged) {
			// 词距完全锁定时，x 为零也可能用字距收短了这一行。
			tracking = Math.max(
				-g.tight,
				Math.min(0, (line.followWidth - endAt(g, e) + start) / letters),
			);
		} else if (tracking && air) {
			const step = 60 * g.p.em,
				rounded = follows
					? Math.floor(tracking * step) / step
					: snap(
							g,
							tracking,
							letters,
							tracking * letters + x * air,
							air * (1 - g.p.params.wordMin),
						);
			if (!follows) x += ((tracking - rounded) * letters) / air;
			tracking = rounded;
		}
		const base =
			line.start - start - x * (g.air[s]! + g.seam[s]!) - tracking * (g.glyphs[s]! + g.lead[s]!);
		return { base, x, tracking };
	};
	const above = positions(upper),
		below = positions(lower);
	while (i < iEnd && j < jEnd) {
		const u = g.spaces[i]!,
			l = g.spaces[j]!,
			a =
				above.base +
				g.natural[u]! +
				above.x * g.air[u]! +
				above.tracking * (g.glyphs[u]! + g.lead[u]!),
			b = a + g.gap[u]! + above.x * g.seam[u]!,
			c =
				below.base +
				g.natural[l]! +
				below.x * g.air[l]! +
				below.tracking * (g.glyphs[l]! + g.lead[l]!),
			d = c + g.gap[l]! + below.x * g.seam[l]!;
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
	if (g.a.rule[upper.e] === '断词' && g.a.rule[lower.e] === '断词') cost += q.hyphenLadder;
	if (g.startWord[upper.s] && g.startWord[upper.s] === g.startWord[lower.s])
		cost += tone.repeatStart;
	if (lower.e < n && g.endWord[upper.e] && g.endWord[upper.e] === g.endWord[lower.e])
		cost += tone.repeatEnd;
	if (tone.river && g.spaces.length > 1) cost += (tone.river * overlap(g, upper, lower)) / em;
	return cost;
}

/**
 * 小误差均摊到整行会被浏览器取整吃掉。改动整行的松紧还可能让字偶时合时分，来回差一两个像素。
 * 优先挑几道分散的汉字缝，每处最多动 0.025 em。不够时才交给整行重新分配。
 */
function nudgeSeams(g: Geometry, s: number, e: number, delta: number) {
	if (!delta || Math.abs(delta) > Math.min(2, g.p.em / 8)) return;
	const { a } = g,
		middle = (s + e) / 2,
		safe: number[] = [],
		count = Math.ceil(Math.abs(delta) / (g.p.em * 0.025));
	let best = -1;
	for (let i = s + 1; i < e; i++) {
		if (!a.style[i] || !g.seam[i] || !joined(a, i) || a.style[i]?.code || a.style[i - 1]?.code)
			continue;
		if (best < 0 || Math.abs(i - middle) < Math.abs(best - middle)) best = i;
		if (
			a.kind[i - 1] === K.han &&
			a.kind[i] === K.han &&
			Math.min(a.style[i - 1]?.size ?? 0, a.style[i]?.size ?? 0) >= g.p.em
		)
			safe.push(i);
	}
	if (safe.length >= count)
		return Array.from(
			{ length: count },
			(_, i) => safe[Math.floor(((i + 0.5) * safe.length) / count)]!,
		);
	if (best >= 0 && Math.abs(delta) < Math.min(1, g.p.em * 0.05)) return [best];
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
const tidy = (value: number) => (Math.abs(value) < 1e-6 ? 0 : value);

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
	const nudged = nudgeSeams(g, s, e, correction),
		nudge = nudged ? correction : 0;
	evaluate(g, s, e, width - (correction - nudge), goal, out);
	const { a, p, tone } = g,
		air = openness(g, s, e),
		locate = (n: number) => position(p.offsets, n);
	const letters = lettering(g, s, e),
		{ ratios } = out,
		// 末行不拉满，词距跟着上一行走一点，免得段尾突然变密。
		follows = goal.mode === 'justify' && g.western && e === a.text.length && upper && out.ragged;
	if (follows) {
		out.looseness = following(g, s, e, width - out.natural, upper);
		out.tracking = Math.min(1, out.looseness / g.full);
	}
	let loose = Math.max(0, out.looseness),
		tracking = letters ? (out.tracking < 0 ? g.tight : g.track) * out.tracking : 0;
	const words = Math.max(0, out.caps[0] - g.tight * letters);
	if (follows && air) {
		// 末行没有拉满，往小里取，免得冒出版心。
		const step = 60 * p.em;
		tracking = Math.floor(tracking * step) / step;
	} else if (air && letters && !out.ragged) {
		const delta = ratios[0] ? -ratios[0] * out.caps[0] : out.used - out.natural;
		tracking = snap(g, fixed ?? tracking, letters, delta, words);
	}
	const tracked = tracking * letters;
	if (follows) out.used = out.natural + loose * air + tracked;
	else if (ratios[0])
		ratios[0] =
			words > 1e-9 ? Math.min(1, Math.max(0, (ratios[0] * out.caps[0] + tracked) / words)) : 0;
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
	let carry = 0,
		shifted = 0;
	for (let i = s; i < e; i++) {
		if (nudged && i === nudged[shifted]) {
			carry -= nudge / nudged.length;
			shifted++;
		}
		const inner = i + 1 < e,
			spaced = inner && a.space[i + 1]! >= 0;
		const seam = inner
			? g.gap[i + 1]! -
				(spaced ? g.original[i + 1]! : 0) -
				ratios[g.gapTier[i + 1]!]! * g.gapCap[i + 1]! +
				loose * g.seam[i + 1]! -
				tracking * g.compensation[i + 1]!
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
	if (a.stranded[e] && phraseCost(tone, a.stranded[e]!)) rules.add(a.stranded[e]!);
	if (g.termWidth?.[e] && g.termWidth[e]! < width) rules.add('术语跨行');
	if (a.inner[e]) rules.add(['', '词内', '虚词避头', '虚词避尾'][a.inner[e]!]!);
	return {
		start: locate(s ? a.cut[s]! : a.begin),
		end: locate(e === a.text.length ? a.limit : a.cut[e]!),
		break: e === a.text.length ? (a.hard ? 'source' : 'end') : 'wrap',
		...(a.rule[e] === '断词' && { hyphen: { outdent: g.hyphenOut[e]! } }),
		natural: out.natural,
		available: width,
		used: out.used + (correction - nudge),
		outdent: a.rule[e] === '断词' || a.rightBarrier[e - 1] ? 0 : g.outEnd[e - 1]!,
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
