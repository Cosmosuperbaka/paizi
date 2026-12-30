/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分或已检查的区间给出。 */
import type { PrepareOptions } from './model.ts';
import { joined, K, type Section } from './section.ts';

/** 附在前一个词后面的单字：助词、语气词与方位词。落到行首就和它所附的词分在了两行。 */
const enclitics = '的地得了着过们吗呢吧啊呀嘛啦么上下里内外中时于著過們嗎麼裡裏內時於';
/** 靠在后一个词前面的单字：介词、连词、否定词、副词、指代与能愿动词。单独留在行尾，这一句就悬在半空。 */
const proclitics =
	'在从向往朝对把被将由用以为跟和与同给让叫使比按到自至因及或而且并但若如' +
	'不没未别无很太更最极越都也还又再就才只已正刚曾仍便却则' +
	'这那哪每各某几一第会能可要想应该须愿敢' +
	'從對將為與給讓並沒別無極還剛卻則這幾會應該須願';
/** 也靠在后一个词前面，不过常和别的单字合成一个词：「新版本」是两个词，「新增」是一个。 */
const leading = '先仅即均皆共需勿非另新旧原副僅舊';
/**
 * 附在一个词后面的后缀与后置的单字。词典多半只收了前半截，「浏览器」「可读性」「服务端」都会被
 * 切成两段，其实和拆开一个词一样。
 */
const suffixes =
	'者师员家人手方器机仪具件品物剂表图板版片卡册库集包链线源串帧词字名号码键值数量率度级层类型' +
	'式态性化感力观论学法界区域页栏框条项段组池锁头体端侧处点样期季赛站馆院厂店室厅楼场部局科网' +
	'台群树流轴族前后间等' +
	'師員機儀劑圖冊庫鏈線幀詞號碼鍵數級層類態觀論學區頁欄條項組鎖頭體側處點樣賽館廠廳樓場網臺樹軸後間';
/** 说程度的后缀后面接一个形容词，是两个词：「可读性／强」「成功率／低」。 */
const graded = /^[性度率量力感值数數][高低强強弱大小好差多少]$/u;
/** 连续单字中，动词后面的单音节修饰语往往领起宾语，如「拎／红伞」「骑／白马」。 */
const action =
	'拿捧抱提拎端举扛背披穿戴骑乘推拉开关搬攀摘采拾捡选买卖送赠找寻取抓握放装填盖搭架建修种插点燃烧煮喝吃切画挂铺';
const modifier = '大小新旧老长短高低厚薄粗细深浅宽窄轻重冷热红黄蓝绿青黑白紫灰金银';
/** 常紧挨着人名的虚词，不算进名字里。 */
const linkers = '和与及或跟同对把被给向从在是由让叫请與對給從讓請';
/** 常常独自成词的单字。 */
const lone = `${enclitics}${proclitics}${linkers}有请所其此我你他她它您谁年月日来去走看说写做换个些誰來說寫換個`;
const numerals = /[〇零一二两兩三四五六七八九十百千万亿萬億]/u;
const magnitude = /[十百千万亿萬億]/u;
/** 能带量词的字，与跟在它们后面的量词。词典只收了「一个」「三天」这些最常见的。 */
const counts = /[〇零一二两兩三四五六七八九十百千万亿萬億几幾半]/u;
const measures =
	'个只条张本页行次串句段篇种件位名款年月日天周岁秒分点块片层组对双套门间家座台辆架艘把根枝支' +
	'颗粒滴杯瓶碗盒袋包箱桶批群排列轮回遍趟场届代章节字词倍成元角吨克斤米寸尺里亩度声步口头匹笔' +
	'封幅首道级项帧号人份处样多余' +
	'個隻條張頁種週歲點塊層組對雙門間臺輛顆輪場屆節詞噸畝聲頭筆級項幀號處樣餘';
/** 从长到短试完整的量词，不能把「3 小区」里的「小」单独当成单位。 */
const measure =
	/^(?:[平立]方(?:千米|公里|厘米|毫米|公尺|公分|米)|千瓦[时時]|人民[币幣]|毫[秒升米克瓦安伏帕]|厘[米升]|千[米克瓦帕赫]|公[里分尺顷頃斤吨噸升元]|[分秒][钟鐘]|小[时時]|英[里寸尺镑鎊]|[美欧歐日港]元|字[节節]|像素|[摄攝]氏度)/u;
function measureAt(a: Section, i: number) {
	let value = a.text[i]!;
	for (
		let k = i + 1;
		k < i + 4 &&
		k < a.text.length &&
		joined(a, k) &&
		!a.control[k] &&
		!a.soft[k] &&
		!a.style[k]?.code &&
		a.kind[k] === K.han;
		k++
	)
		value += a.text[k];
	return measure.exec(value)?.[0].length ?? (measures.includes(a.text[i]!) ? 1 : 0);
}
let native: Intl.Segmenter | undefined;

/**
 * 标出每道接缝两边有多亲。眼动实验里词跨行会影响局部加工，幅度随词和读法改变，详见研究笔记。
 * 分词和单字虚词都只影响代价，不禁止换行。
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
		if (i && !joined(a, i)) text += ' ';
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
		(i + 1 === n || !joined(a, i + 1) || edges.has(starts[i + 1]!));
	// 中西之间常有手打的空格，「用 API 的」仍然前后相连。作者标出的断点或有边框的两侧例外。
	const connects = (i: number) =>
		!a.control[i] &&
		!a.leftBarrier[i] &&
		!a.rightBarrier[i - 1] &&
		!a.style[i]?.code &&
		!a.style[i - 1]?.code;
	/** 第 i 个字前面是数词。「统一」「唯一」末尾的不算。 */
	const counted = (i: number) => {
		let from = i;
		while (from && counts.test(a.text[from - 1]!) && joined(a, from)) from--;
		return from < i && (edges.has(starts[from]!) || `${lone}另好数`.includes(a.text[from - 1]!));
	};
	for (let i = 1; i < n; i++) {
		if (!connects(i)) continue;
		const left = a.text[i - 1]!,
			right = a.text[i]!,
			adjacent = a.kind[i] === K.han && a.kind[i - 1] === K.han && a.space[i]! < 0;
		if (
			adjacent &&
			(!edges.has(starts[i]!) ||
				(numerals.test(right) && (numerals.test(left) || left === '第')) ||
				(counts.test(left) && measureAt(a, i) && counted(i)))
		)
			a.inner[i] = 1;
		else if (single(i) && enclitics.includes(right) && (adjacent || letter.test(left)))
			a.inner[i] = 2;
		else if (single(i - 1) && (proclitics.includes(left) || leading.includes(left))) a.inner[i] = 3;
	}
	// 词典不认识的词会被切成一个个单字，例如「博客」「页面」。连着的这类单字两两并成词，
	// 单数时末三个并在一起。
	const unknown = (i: number) =>
		single(i) &&
		!a.style[i]?.code &&
		a.inner[i] !== 1 &&
		!lone.includes(a.text[i]!) &&
		!numerals.test(a.text[i]!);
	/** 前面紧挨着一个不止一个字的词，西文词也算。 */
	const follows = (i: number) =>
		i > 0 &&
		connects(i) &&
		(a.kind[i - 1] === K.han
			? a.space[i]! < 0 && !edges.has(starts[i - 1]!)
			: letter.test(a.text[i - 1]!));
	const objectAt = (i: number) =>
		action.includes(a.text[i - 1]!) &&
		modifier.includes(a.text[i]!) &&
		unknown(i + 1) &&
		joined(a, i + 1) &&
		!action.includes(a.text[i + 1]!);
	for (let i = 0; i < n; i++) {
		if (!unknown(i)) continue;
		let from = i;
		while (
			i + 1 < n &&
			unknown(i + 1) &&
			joined(a, i + 1) &&
			!objectAt(i + 1) &&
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
		joined(a, i) &&
		!a.style[i - 1]?.code &&
		!a.style[i]?.code &&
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
const han = /^\p{Script=Han}/u;
const englishLead = /^(?:an|the|of|to|my|your|his|her|its|our|their)$/iu;
const englishContext = /^(?:en|zh|ja|ko)(?:-|$)/iu;
const units =
	/^(?:[kcmμµn]?m(?:[²³]|\/s²?)?|[mkμµn]?g|[mμµn]?s|min|[kKMGT]?i?[bB](?:\/s)?|[kMG]?Hz|[kmM]?Wh?|[mk]?V|[mk]?A|[mh]?L|px|pt|em|rem|dpi|km\/h|[hkM]?Pa|°[CF]|℃|℉|%|％|‰)$/u;

/**
 * 看换行两旁的短语。标点和断行各自都暗示停顿，在它们中间只留一个字容易把小句读断。
 * 只看紧邻的汉字，越过成对的夹注，尊重作者明写的断点。英文只认确定的语言和完整短词。
 */
export function phrasing(a: Section) {
	const n = a.text.length;
	const pause = (i: number) => a.kind[i] === K.pause || a.kind[i] === K.stop;
	for (let i = 1; i < n; i++) {
		if (
			a.stranded[i] ||
			a.control[i] ||
			a.style[i]?.code ||
			a.style[i - 1]?.code ||
			a.leftBarrier[i] ||
			a.rightBarrier[i - 1] ||
			a.spaceStyle[i]?.code
		)
			continue;
		const left = a.text[i - 1]!,
			right = a.text[i]!;
		if (a.rule[i] === '数字接汉字') {
			const length = measureAt(a, i);
			for (let j = i; j < i + length; j++) a.stranded[j] = '数值与单位';
			continue;
		}
		if (a.rule[i]) continue;
		if (
			numerals.test(left) &&
			numerals.test(right) &&
			joined(a, i) &&
			((numerals.test(a.text[i - 2] ?? '') && joined(a, i - 1)) ||
				(numerals.test(a.text[i + 1] ?? '') && joined(a, i + 1)))
		) {
			// 实在要拆，「三千／六百」优于「三／千六百」，数字和紧随的位值靠得更紧。
			if (!magnitude.test(left) || magnitude.test(right)) a.stranded[i] = '连续数词';
			continue;
		}
		// 英文缩写与紧随的汉语名词。只认整个大写词，避开「API 的」「UTF8 中」这样的接缝。
		if (
			a.kind[i - 1] === K.word &&
			/^[A-Z]$/u.test(left) &&
			han.test(right) &&
			a.inner[i + 1] === 1 &&
			!lone.includes(right)
		) {
			let begin = i - 1;
			while (begin && i - begin <= 6 && joined(a, begin) && /^[A-Z]$/u.test(a.text[begin - 1]!))
				begin--;
			if (
				i - begin >= 2 &&
				i - begin <= 6 &&
				(!joined(a, begin) ||
					a.kind[begin - 1] !== K.word ||
					!/^[\p{L}\p{N}_]/u.test(a.text[begin - 1]!))
			)
				a.stranded[i] = '缩写接中文';
		}
		if (
			a.kind[i - 1] === K.han &&
			a.kind[i] === K.han &&
			han.test(left) &&
			han.test(right) &&
			joined(a, i)
		) {
			let from = i - 2,
				to = i + 1;
			while (a.kind[from] === K.open) from--;
			while (a.kind[from] === K.close) from--;
			while (a.kind[to] === K.close) to++;
			if (pause(from) || pause(to)) a.stranded[i] = '小句孤字';
		} else if (a.space[i]! >= 0 && a.kind[i - 1] === K.word && a.kind[i] === K.word) {
			if (/^\p{Nd}/u.test(left)) {
				let end = i + 1;
				while (
					end < n &&
					end - i <= 7 &&
					joined(a, end) &&
					a.kind[end] === K.word &&
					!a.style[end]?.code
				)
					end++;
				if (
					units.test(
						a.text
							.slice(i, end)
							.join('')
							.replace(/[,.;:!?)\]”’]+$/u, ''),
					)
				)
					a.stranded[i] = '数值与单位';
				continue;
			}
			const lang = a.style[i - 1]?.lang;
			if ((lang && !englishContext.test(lang)) || !/^[a-z]$/iu.test(left) || !letter.test(right))
				continue;
			let start = i - 1;
			while (start && i - start <= 5 && joined(a, start) && a.kind[start - 1] === K.word) start--;
			if (
				englishLead.test(
					a.text
						.slice(start, i)
						.join('')
						.replace(/^[("'“‘]/u, ''),
				)
			)
				a.stranded[i] = '短词避尾';
		}
	}
}

/**
 * 找出西文词的断词位置，写进 rule。网址、标识符、代码和带连字符的复合词不断：
 * 补上的连字符会让人误以为它是原文的一部分。
 */
export function hyphenPoints(a: Section, hyphenate: PrepareOptions['hyphenate']) {
	const n = a.text.length;
	for (let i = 0; i < n; ) {
		if (a.kind[i] !== K.word) {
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
		if (
			word.every((ch, k) => {
				const style = a.style[s + k];
				return !style?.code && !style?.whole && (letter.test(ch) || ch === '’' || ch === "'");
			})
		) {
			// 只把本来就可以紧急拆开的接缝升级为断词，保留黏字符和行内不换行等明确的约束。
			let manual = false;
			for (let j = s + 1; j < e; j++) {
				if (!a.soft[j] || a.rule[j] !== '紧急拆词') continue;
				a.rule[j] = '断词';
				manual = true;
			}
			const text = word.join('');
			// 缩写与驼峰标识符没有音节可断。
			if (hyphenate && word.length > 1 && text.slice(1) === text.slice(1).toLowerCase()) {
				const offsets = new Map<number, number>();
				let offset = 0;
				for (let j = s; j < e; j++) {
					offsets.set(offset, j);
					offset += a.text[j]!.length;
				}
				for (const point of hyphenate(text, a.style[s]?.lang)) {
					const at = offsets.get(point);
					if (at === undefined || at <= s || a.rule[at] !== '紧急拆词') continue;
					a.rule[at] = '断词';
					if (manual) a.reserve[at] = true;
				}
			}
		}
		i = end;
	}
}
