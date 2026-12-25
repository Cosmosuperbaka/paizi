/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分或已检查的区间给出。 */
import type { PrepareOptions } from './model.ts';
import { joined, K, type Section } from './prepare.ts';

/** 附在前一个词后面的单字：助词、语气词与方位词。落到行首就和它所附的词分在了两行。 */
const enclitics = '的地得了着过们吗呢吧啊呀嘛啦么上下里内外中时于';
/** 靠在后一个词前面的单字：介词、连词、否定词、副词、指代与能愿动词。单独留在行尾，这一句就悬在半空。 */
const proclitics =
	'在从向往朝对把被将由用以为跟和与同给让叫使比按到自至因及或而且并但若如' +
	'不没未别无很太更最极越都也还又再就才只已正刚曾仍便却则' +
	'这那哪每各某几一第会能可要想应该须愿敢';
/** 也靠在后一个词前面，不过常和别的单字合成一个词：「新版本」是两个词，「新增」是一个。 */
const leading = '先仅即均皆共需勿非另新旧原副';
/**
 * 附在一个词后面的后缀与后置的单字。词典多半只收了前半截，「浏览器」「可读性」「服务端」都会被
 * 切成两段，其实和拆开一个词一样。
 */
const suffixes =
	'者师员家人手方器机仪具件品物剂表图板版片卡册库集包链线源串帧词字名号码键值数量率度级层类型' +
	'式态性化感力观论学法界区域页栏框条项段组池锁头体端侧处点样期季赛站馆院厂店室厅楼场部局科网' +
	'台群树流轴族前后间等';
/** 说程度的后缀后面接一个形容词，是两个词：「可读性／强」「成功率／低」。 */
const graded = /^[性度率量力感值数][高低强弱大小好差多少]$/u;
/** 常紧挨着人名的虚词，不算进名字里。 */
const linkers = '和与及或跟同对把被给向从在是由让叫请';
/** 常常独自成词的单字。 */
const lone = `${enclitics}${proclitics}${linkers}有请所其此我你他她它您谁年月日来去走看说写做换个些`;
const numerals = /[〇零一二两三四五六七八九十百千万亿]/u;
/** 能带量词的字，与跟在它们后面的量词。词典只收了「一个」「三天」这些最常见的。 */
const counts = /[〇零一二两三四五六七八九十百千万亿几半]/u;
const measures =
	'个只条张本页行次串句段篇种件位名款年月日天周岁秒分点块片层组对双套门间家座台辆架艘把根枝支' +
	'颗粒滴杯瓶碗盒袋包箱桶批群排列轮回遍趟场届代章节字词倍成元角吨克斤米寸尺里亩度声步口头匹笔' +
	'封幅首道级项帧号人份处样多余毫厘公小';
let native: Intl.Segmenter | undefined;

/**
 * 标出每道接缝两边有多亲。中文每个字后都能断行，但一个词分在两行时，读者要多花一百多毫秒
 * （Li, Zhao & Pollatsek 2012；Zhang, Bai & Li 2022）；单字的虚词离了所附的词也站不住。
 * 都只加代价，不禁止。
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
	for (const { index, segment } of segmenter.segment(text)) {
		edges.add(index);
		// 词典里有「器用」这个词，「浏览器用」就被切成了「浏览」与「器用」。
		if (segment === '器用') edges.add(index + 1);
	}
	const single = (i: number) =>
		a.kind[i] === K.han &&
		edges.has(starts[i]!) &&
		(i + 1 === n || a.space[i + 1]! >= 0 || edges.has(starts[i + 1]!));
	/** 第 i 个字前面是数词。「统一」「唯一」末尾的不算。 */
	const counted = (i: number) => {
		let from = i;
		while (from && counts.test(a.text[from - 1]!)) from--;
		return from < i && (edges.has(starts[from]!) || `${lone}另好数`.includes(a.text[from - 1]!));
	};
	for (let i = 1; i < n; i++) {
		const left = a.text[i - 1]!,
			right = a.text[i]!,
			adjacent = a.kind[i] === K.han && a.kind[i - 1] === K.han && a.space[i]! < 0;
		if (
			adjacent &&
			(!edges.has(starts[i]!) ||
				(numerals.test(right) && (numerals.test(left) || left === '第')) ||
				(measures.includes(right) && counted(i)))
		)
			a.inner[i] = 1;
		else if (single(i) && enclitics.includes(right) && (adjacent || letter.test(left)))
			a.inner[i] = 2;
		else if (single(i - 1) && (proclitics.includes(left) || leading.includes(left))) a.inner[i] = 3;
	}
	// 词典不认识的词会被切成一个个单字，例如「博客」「页面」。连着的这类单字两两并成词，
	// 单数时末三个并在一起。
	const unknown = (i: number) =>
		single(i) && a.inner[i] !== 1 && !lone.includes(a.text[i]!) && !numerals.test(a.text[i]!);
	/** 前面紧挨着一个不止一个字的词，西文词也算。 */
	const follows = (i: number) =>
		i > 0 &&
		(a.kind[i - 1] === K.han
			? a.space[i]! < 0 && !edges.has(starts[i - 1]!)
			: letter.test(a.text[i - 1]!));
	for (let i = 0; i < n; i++) {
		if (!unknown(i)) continue;
		let from = i;
		while (
			i + 1 < n &&
			unknown(i + 1) &&
			a.space[i + 1]! < 0 &&
			!graded.test(a.text[i]! + a.text[i + 1]!)
		)
			i++;
		if (follows(from)) {
			// 「服务端页面」多出来的单数个是后缀；「数据页面」成双，「页」是后一个词的开头。
			let to = from;
			while (to <= i && suffixes.includes(a.text[to]!)) to++;
			if (to <= i) to = Math.min(to, from + ((i - from + 1) % 2));
			for (; from < to; from++) a.inner[from] = 1;
		}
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
		if (a.kind[i] !== K.word || a.style[i]?.code || a.style[i]?.whole) {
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
