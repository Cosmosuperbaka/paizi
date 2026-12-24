/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分或已检查的区间给出。 */
import type { PrepareOptions } from './model.ts';
import { joined, K, type Section } from './prepare.ts';

/** 附在前一个词上的虚词。落到行首会把一个短语拆成两半，读者要回头找它修饰的是什么。 */
const particles = '的地得了着过们吗呢吧啊呀嘛啦么';
/** 常紧挨着人名的虚词，不算进名字里。 */
const linkers = '和与及或跟同对把被给向从在是由让叫请';
/** 常常独自成词的单字。 */
const lone =
	`${particles}${linkers}不没也都就还又再才只很太更最已曾将会能可要想有无为以于到至而但若如因` +
	'所其此这那哪每各某我你他她它们您谁上下里外中内前后时年月日来去走看说写做用换个些点';
const numerals = /[〇零一二两三四五六七八九十百千万亿]/u;
let native: Intl.Segmenter | undefined;

/**
 * 标出汉字之间哪些接缝在词内。中文每个字后都能断行，但按词分行读得更快
 * （Li, Zhao & Pollatsek 2012），所以词内断开只加一点代价，不禁止。
 */
export function wordInteriors(a: Section, segmenter: PrepareOptions['words']) {
	const n = a.text.length;
	if (segmenter === null || !a.kind.includes(K.han)) return;
	if (!segmenter) {
		if (typeof Intl.Segmenter !== 'function') return;
		segmenter = native ??= new Intl.Segmenter('zh', { granularity: 'word' });
	}
	const starts: number[] = [];
	let text = '';
	for (let i = 0; i < n; i++) {
		if (a.space[i]! >= 0) text += ' ';
		starts.push(text.length);
		text += a.text[i]!;
	}
	const edges = new Set<number>();
	for (const { index } of segmenter.segment(text)) edges.add(index);
	for (let i = 1; i < n; i++) {
		if (a.kind[i] !== K.han || a.kind[i - 1] !== K.han || a.space[i]! >= 0) continue;
		const left = a.text[i - 1]!,
			right = a.text[i]!;
		if (!edges.has(starts[i]!) || (numerals.test(left) && numerals.test(right))) a.inner[i] = 1;
		else if (particles.includes(right)) a.inner[i] = 2;
	}
	const single = (i: number) =>
		a.kind[i] === K.han &&
		edges.has(starts[i]!) &&
		(i + 1 === n || a.space[i + 1]! >= 0 || edges.has(starts[i + 1]!));
	// 词典不认识的词会被切成一个个单字，例如「博客」「页面」。连着的这类单字两两并成词，
	// 单数时末三个并在一起。
	const unknown = (i: number) =>
		single(i) && !lone.includes(a.text[i]!) && !numerals.test(a.text[i]!);
	for (let i = 0; i < n; i++) {
		if (!unknown(i)) continue;
		const from = i;
		while (i + 1 < n && unknown(i + 1) && a.space[i + 1]! < 0) i++;
		for (let j = from + 1; j <= i; j++) if ((j - from) % 2 || j === i) a.inner[j] = 1;
	}
	// 音译人名也多半不在词典里，而且更长。间隔号两侧连着的单字当成同一个名字。
	const linked = (i: number) =>
		a.kind[i] === K.han &&
		a.kind[i - 1] === K.han &&
		a.space[i]! < 0 &&
		!linkers.includes(a.text[i - 1]!) &&
		!linkers.includes(a.text[i]!);
	a.kind.forEach((kind, dot) => {
		if (kind !== K.dot) return;
		for (let i = dot - 1; i > 0 && linked(i) && single(i) && single(i - 1); i--) a.inner[i] = 1;
		for (let i = dot + 2; i < n && linked(i) && single(i - 1); i++) a.inner[i] = 1;
	});
}

const letter = /^\p{L}\p{M}*$/u;
const opening = /^[("'“‘[]$/u;
const closing = /^[)\]"'”’,.;:!?…—]$/u;

/**
 * 找出西文词的断词位置，写进 rule。网址、标识符、代码和带连字符的复合词不断：
 * 补上的连字符会让人误以为它是原文的一部分。
 */
export function hyphenPoints(a: Section, hyphenate: PrepareOptions['hyphenate']) {
	const n = a.text.length;
	for (let i = 0; i < n; ) {
		if (a.kind[i] !== K.word || a.style[i]?.code) {
			i++;
			continue;
		}
		let end = i + 1;
		while (end < n && a.kind[end] === K.word && joined(a, end)) end++;
		let s = i,
			e = end;
		while (s < e && opening.test(a.text[s]!)) s++;
		while (e > s && closing.test(a.text[e - 1]!)) e--;
		const word = a.text.slice(s, e);
		if (word.every((ch) => letter.test(ch) || ch === '’' || ch === "'")) {
			for (let j = s + 1; j < e; j++) if (a.soft[j]) a.rule[j] = '断词';
			const text = word.join('');
			// 缩写与驼峰标识符没有音节可断。
			if (hyphenate && word.length >= 5 && text.slice(1) === text.slice(1).toLowerCase()) {
				const offsets = new Map<number, number>();
				let offset = 0;
				for (let j = s; j < e; j++) {
					offsets.set(offset, j);
					offset += a.text[j]!.length;
				}
				for (const point of hyphenate(text, a.style[s]?.lang)) {
					const at = offsets.get(point);
					if (at !== undefined && at > s) a.rule[at] = '断词';
				}
			}
		}
		i = end;
	}
}
