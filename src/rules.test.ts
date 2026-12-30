/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分给出。 */
import { describe, expect, it, vi } from 'vitest';
import {
	atom,
	broad,
	edge,
	font,
	joined,
	ligatures,
	rendered,
	text,
	width,
} from '../fixtures/paragraph.ts';
import {
	defaults,
	type Fragment,
	type LayoutOptions,
	type Line,
	type ParameterOverrides,
	type Plan,
	type PrepareOptions,
	phrases,
	planParagraph,
	prepareParagraph,
	typeset,
} from './index.ts';
import { Geometry } from './line.ts';
import { measuredUnits } from './planner.ts';
import { readParagraph } from './prepare.ts';
import { K } from './section.ts';

const near = (value: number) => expect.closeTo(value, 6);
const section = (value: string, extra = {}) => readParagraph([text(value, extra)], {}).sections[0]!;
const lay = (
	content: string | Fragment[],
	widths: LayoutOptions['widths'] = 1000,
	options: PrepareOptions & Partial<LayoutOptions> = {},
) => typeset(typeof content === 'string' ? [text(content)] : content, { widths, ...options });
/** 各行的原文，软连字符与行尾空格照原样保留。 */
const rows = (plan: Plan) =>
	plan.lines.map(({ start, end }) => {
		let value = '';
		plan.fragments.forEach((item, f) => {
			if (f < start.fragment || f > end.fragment || (f === end.fragment && !end.offset)) return;
			if (item.kind !== 'text') value += item.kind === 'atom' ? '▣' : '';
			else
				value += item.text.slice(
					f === start.fragment ? start.offset : 0,
					f === end.fragment ? end.offset : undefined,
				);
		});
		return value;
	});
/** 某个字符所在的串。 */
const run = (plan: Plan, char: string, line: Line = plan.lines[0]!) =>
	line.runs.find(({ start, end }) => {
		const item = plan.fragments[start.fragment];
		return item?.kind === 'text' && item.text.slice(start.offset, end.offset).includes(char);
	});

describe('禁则', () => {
	it('不换行的行内元素可以包着图片，首字母自动大写的词也不能被强拆', () => {
		const whole = lay(
			[
				text('令', { nowrap: 1 }),
				{ kind: 'atom', width: 10, nowrap: 1 },
				text('牌', { nowrap: 1 }),
			],
			15,
		);
		expect(whole.lines).toHaveLength(1);
		expect(whole.lines[0]!.overflow).toBeCloseTo(15);
		const capital = lay([text('riverbank', { whole: true })], 20, { hyphenate: () => [5] });
		expect(capital.lines).toHaveLength(1);
		expect(capital.lines[0]!.overflow).toBeGreaterThan(0);
	});
	it.each([
		['（〔［｛〈《「『【〖', K.open],
		['）〕］｝〉》」』】〗', K.close],
		['、，：；', K.pause],
		['。．！？', K.stop],
		['・‧', K.dot],
		['…', K.pair],
		['–～／', K.connector],
		['漢あカ한Ａ１', K.han],
		['　＊', K.symbol],
	])('%s 归入同一类', (chars, kind) => {
		for (const char of chars) expect(section(char).kind, char).toEqual([kind]);
	});
	it('点号、收尾夹注、间隔号与连接号不在行首', () => {
		for (const char of '）〕］｝〉》」』】〗、，：；。．！？・‧–～／,.;:!?)]}%')
			expect(section(`甲${char}乙`).rule[1], char).toBe('避头');
	});
	it('开始夹注与货币符号不在行尾', () => {
		for (const char of '（〔［｛〈《「『【〖([{$¥')
			expect(section(`甲${char}乙`).rule[2], char).toBe('避尾');
	});
	it.each([
		['他说"你好"。', '他|说|"你|好"。'],
		['他说 "你好" 了', '他|说|"你|好"|了'],
		['"你好"他说\'走\'', '"你|好"|他|说|\'走\''],
		['说"好"又说"走"了', '说|"好"|又|说|"走"|了'],
		["看it's说'好'了", "看|it's|说|'好'|了"],
		['高6\'2"的人说"好"', '高|6\'2"|的|人|说|"好"'],
		['五5"屏说"好"了', '五|5"|屏|说|"好"|了'],
		['说"好', '说"好'],
	])('直引号分得清左右，配不上的两侧都不断：%s', (value, parts) => {
		const { text, rule } = section(value);
		const result = text.map((char, i) => (i && !rule[i] ? '|' : '') + char).join('');
		expect(result).toBe(parts);
	});
	it('随便多窄，直引号都不会落在错的一头', () => {
		const value = '他说"今天的水位又涨了"，又说\'明天\'"还会"再涨；She said "it\'s fine" and left.';
		for (let width = 40; width < 500; width += 3)
			for (const row of rows(lay(value, width))) {
				expect(row, String(width)).not.toMatch(/(?:说|了|'|said )["']$/u);
				expect(row, String(width)).not.toMatch(/^["'](?:，|"|再| and)/u);
			}
	});
	it('单个长横是连接号，不在行首；两个连用是破折号，可以在行首', () => {
		expect(section('京—沪').rule[1]).toBe('避头');
		expect(section('京——沪').rule[1]).toBe('破折省略避头');
	});
	it.each(['—', '…'])('%s 成对不拆，两对之间可断', (char) => {
		expect(section(`甲${char.repeat(4)}乙`).rule.slice(1, 5)).toEqual([
			'破折省略避头',
			'成对标点',
			'破折省略避头',
			'成对标点',
		]);
	});
	it('数字和它的正负号、货币符号、千分位、单位在一起', () => {
		for (const value of [
			'−123‰',
			'$123%',
			'12℃',
			'±12°',
			'12.34',
			'192.168.0.1',
			'1,234',
			'－１，２３４',
		]) {
			const rules = section(value).rule.slice(1, -1);
			for (const rule of rules) expect(['数字组合', '避头'], value).toContain(rule);
		}
		expect(section('2026 年').rule[4]).toBe('数字接汉字');
	});
	it('不换行空格与黏字符两侧不断，零宽空格与断点元素可断', () => {
		for (const char of ['\u00a0', '\u202f', '\u2007', '\u2011']) {
			const value = `甲${char}乙`;
			expect(rows(lay(value, 15))).toEqual([value]);
			expect(section(value).rule.slice(1, 3)).toEqual(['不换行空格', '不换行空格']);
		}
		for (const char of ['\u2060', '\ufeff']) expect(section(`甲${char}乙`).rule[1]).toBe('黏字符');
		expect(section('ab\u200bcd').rule[2]).toBe('');
		const plan = lay([text('longer'), { kind: 'opportunity' }, text('word')], 35);
		expect(rows(plan)).toEqual(['longer', 'word']);
		expect(plan.lines[0]!.hyphen).toBeUndefined();
	});
	it('不折行的行内元素整个移到下一行', () => {
		const plan = lay([text('一二三四'), text('不可拆开', { nowrap: 1 }), text('五六')], 60);
		expect(rows(plan)).toEqual(['一二三四', '不可拆开五六']);
		const pair = lay([text('甲乙', { nowrap: 1 }), text('丙丁', { nowrap: 2 })], 30);
		expect(rows(pair)).toEqual(['甲乙', '丙丁']);
	});
	it('脚注标记跟着前一个字，普通图片可以单独换行', () => {
		expect(rows(lay([text('甲乙丙'), atom(8, true), text('丁')], 30))).toEqual(['甲乙', '丙▣丁']);
		expect(rows(lay([text('甲乙丙'), atom(8), text('丁')], 30))).toEqual(['甲乙丙', '▣丁']);
	});
	it('带内边距的边可以断开数字串，透明的边不影响相邻规则', () => {
		const split = readParagraph([text('1'), edge('end', 2, true), text('2')], {}).sections[0]!;
		expect(split.rule[1]).toBe('');
		const clear = readParagraph([text('1'), edge('end'), text('2')], {}).sections[0]!;
		expect(clear.rule[1]).toBe('数字组合');
	});
});

describe('字素与量宽', () => {
	it('组合符、旗帜、肤色与连接表情跨节点也不拆开', () => {
		const a = readParagraph([text('e'), text('\u0301👩🏽'), text('\u200d💻🇨'), text('🇳')], {});
		expect(a.sections[0]!.text).toEqual(['e\u0301', '👩🏽\u200d💻', '🇨🇳']);
	});
	it('没有原生字素切分器时用近似规则', () => {
		const native = Intl.Segmenter;
		vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
		expect(section('甲e\u0301👩🏽\u200d💻🇨🇳').text).toEqual([
			'甲',
			'e\u0301',
			'👩🏽\u200d💻',
			'🇨🇳',
		]);
		vi.unstubAllGlobals();
		expect(Intl.Segmenter).toBe(native);
	});
	it('西文按整词量，字偶摊进各字母；同样的词只量一次', () => {
		const measure = vi.fn(
			(value: string, size: number) => width(value, size) - (value.length > 1 ? 1 : 0),
		);
		const kerned = { id: '字偶', measure };
		const plan = lay([text('Type and Type', { font: kerned })]);
		// 3 个词各减 1，两个空格各 3。
		expect(plan.lines[0]!.natural).toBeCloseTo(20 + 15 + 20 - 3 + 6, 6);
		expect(measure.mock.calls.filter(([value]) => value === 'Type')).toHaveLength(1);
	});
	it('跨分隔符的字偶只在同一行里才算', () => {
		const kerned = {
			id: '分隔',
			measure: (value: string, size: number) => width(value, size) - (value.includes('/o') ? 2 : 0),
		};
		const words = [text('examples/of/path', { font: kerned })];
		const parameters = { protrusion: 0 };
		expect(lay(words, 1000, { parameters }).lines[0]!.natural).toBeCloseTo(78, 6);
		const broken = lay(words, 50, { parameters });
		expect(broken.lines.map((line) => line.natural)).toEqual([45, 35].map(near));
	});
	it('断词处量到那里的前缀，两行各是自己的宽度', () => {
		// 整词比各字母加起来窄 3，前半截只窄 1，后半截一点不窄。
		const narrow: Record<string, number> = { typography: 3, ty: 1 };
		const kerned = {
			id: '断词',
			measure: (value: string, size: number) => width(value, size) - (narrow[value] ?? 0),
		};
		const naturals = (width: number) =>
			lay([text('typography', { font: kerned })], width, {
				hyphenate: () => [2],
				parameters: { protrusion: 0 },
			}).lines.map((line) => line.natural);
		expect(naturals(1000)).toEqual([near(47)]);
		// 前一行连同补的连字符。
		expect(naturals(45)).toEqual([9 + 5, 40].map(near));
	});
	it('页面自带的字距与词距算进宽度', () => {
		expect(lay([text('甲乙 ab', { tracking: 1, spacing: 2 })]).lines[0]!.natural).toBeCloseTo(
			// 中西之间的空格换成固定间距，不带词距。
			11 + 11 + 2 + 6 + 6,
			6,
		);
	});
	it('同一个西文词里换了字距，量宽按各片段自己的字距算', () => {
		const value = [text('ab', { tracking: 1 }), text('cd', { tracking: 2 }), text('e')];
		const plan = lay(value);
		expect(plan.lines[0]!.natural).toBe(31);
		expect(rendered(plan, plan.lines[0]!)).toBe(31);
	});
});

describe('引号与破折号的语境', () => {
	const kinds = (value: string, extra = {}) => section(value, extra).kind;
	it('中文里的弯引号当全角夹注，西文里的当字母', () => {
		expect(kinds('他说“好”。')).toEqual([K.han, K.han, K.open, K.han, K.close, K.stop]);
		expect(kinds('say “ok” now')[3]).toBe(K.word);
		const marks = (value: string) =>
			kinds(value).filter((kind) => kind === K.open || kind === K.close).length;
		// 引号跟着外面的句子走，里面引的是什么文字不影响。
		expect(marks('读“ok”了')).toBe(2);
		expect(marks('“ok”是好')).toBe(2);
		expect(marks('the word “你好” means hello')).toBe(0);
		expect(marks('他说：“I said ‘no’ twice.”')).toBe(2);
		expect(marks('“甲‘乙’丙”')).toBe(4);
	});
	it('词中的撇号始终属于西文', () => {
		expect(kinds('他说don’t好')[5]).toBe(K.word);
	});
	it('破折号看两侧有没有中文', () => {
		expect(kinds('水——声').slice(1, 3)).toEqual([K.pair, K.pair]);
		expect(kinds('a—b')[1]).toBe(K.word);
	});
	it('代码里的始终属于西文', () => {
		expect(kinds('他说“好”', { code: true })[2]).toBe(K.word);
	});
	it('比例宽度的引号照样避头尾，只是没有空白可收', () => {
		const narrow = {
			id: '比例引号',
			measure: (value: string, size: number) =>
				[...value].reduce((sum, char) => sum + (/[“”‘’]/u.test(char) ? 0.4 : 1), 0) * size,
		};
		const quoted = (value: string) => [text(value, { font: narrow, fullWidth: '' })];
		for (let widths = 30; widths < 140; widths += 3)
			for (const row of rows(lay(quoted('她说：“这是你定的。”然后‘笑了笑’，没再说。'), widths))) {
				expect(row).not.toMatch(/^[”’。，：]/u);
				expect(row).not.toMatch(/[“‘]$/u);
			}
		const natural = (value: string) => lay(quoted(value)).lines[0]!.natural;
		// 句号的右半收掉；冒号的右半是它和前引号之间仅有的空白，留着。
		expect(natural('甲。”乙')).toBe(10 + 5 + 4 + 10);
		expect(natural('甲：“乙')).toBe(10 + 10 + 4 + 10);
		expect(natural('甲”（乙')).toBe(10 + 4 + 10 + 10);
		// 引号不是字母，旁边不加中西间距。
		expect(natural('甲“ab”乙')).toBe(10 + 4 + 20 + 4 + 10);
	});
	it('本来就全宽的字体不必开字体特性', () => {
		const wide = { id: '全宽', measure: (value: string, size: number) => [...value].length * size };
		const plan = lay([text('他说“好”呀', { font: wide, fullWidth: '' })]);
		expect(section('他说“好”', { font: wide, fullWidth: '' }).kind[2]).toBe(K.open);
		expect(plan.lines[0]!.runs.every(({ fullWidth }) => !fullWidth)).toBe(true);
	});
	it('全宽的引号用在西文里就收窄，中文里照旧', () => {
		const natural = (value: string, extra = {}) =>
			lay([text(value, { ...broad, ...extra })]).lines[0]!.natural;
		// 双引号的墨迹占 0.35 个字宽，单引号占 0.15，两侧各留 0.05。
		expect(natural('the “ok” is')).toBeCloseTo(15 + 3 + 4.5 + 10 + 4.5 + 3 + 10);
		expect(natural('don’t')).toBeCloseTo(15 + 2.5 + 5);
		expect(natural('他don’t')).toBeCloseTo(10 + 2 + 15 + 2.5 + 5);
		expect(natural('他说“ok”呀')).toBeCloseTo(20 + 10 + 10 + 10 + 10);
		// 代码按等宽排，一格也不动；不能拆开的词，撇号也不动。
		expect(natural('a “ok”', { code: true })).toBeCloseTo(5 + 3 + 10 + 10 + 10);
		expect(natural('don’t', { whole: true })).toBeCloseTo(15 + 10 + 5);
		const { runs } = lay([text('the “ok” is', broad)]).lines[0]!;
		// 只有引号自己各包一层，词还留在原来的文字里。
		expect(runs.map(({ start, end }) => [start.offset, end.offset])).toEqual([
			[4, 5],
			[7, 8],
		]);
		expect(runs[0]!.before).toBeCloseTo(-5.5);
		expect(runs[1]!.letter).toBeCloseTo(-5.5);
	});
	it('收窄的引号不和旁边的字并成一串，字距一样也不并', () => {
		const value = 'the “first of all” is that they don’t “know” it, he said';
		for (let widths = 60; widths < 200; widths += 7)
			for (const { runs } of lay([text(value, broad)], widths).lines)
				for (const { start, end, unkerned } of runs)
					expect(value.slice(start.offset, end.offset)).toMatch(
						unkerned ? /^[“”‘’]+$/u : /^[^“”‘’]+$/u,
					);
	});
	it('挨着收窄的引号的字不拿原文的宽度去复核', () => {
		// 原文里引号和前面的字母之间可能有字偶，包起来就没有了。
		const units = measuredUnits(prepareParagraph([text('the “first of all” is', broad)]));
		expect([...units].map((unit) => unit.text)).toEqual(['the', 'of', 'is']);
	});
	it('引号本来就窄的字体不去量墨迹', () => {
		const ink = vi.fn(() => ({}));
		const latin = Object.defineProperty(text('the “ok” is—don’t'), 'ink', { get: ink });
		expect(lay([latin]).lines[0]!.runs).toEqual([]);
		expect(ink).not.toHaveBeenCalled();
	});
});

describe('标点挤压', () => {
	it('相邻标点收掉中间的空白，行首行尾各收半个字', () => {
		// 「（甲」的左半、「），」之间、句号的右半都收掉。
		const line = lay('（甲），乙。').lines[0]!;
		expect(line.natural).toBe(60 - 5 - 5 - 5);
		expect(run(lay('（甲），乙。'), '（')!.before).toBe(-5);
	});
	it('前后都是可收标点时只收前一个的右侧，不重复收', () => {
		const plan = lay('甲」「乙');
		expect(plan.lines[0]!.natural).toBe(35);
		expect(run(plan, '」')).toMatchObject({ letter: -5, before: 0 });
		expect(run(plan, '「')).toBeUndefined();
	});
	it('各类空白一起收，夹注收得最多，其次句内点号，句末点号最少', () => {
		const content = [text('水 ab《乙》丙，丁。戊己庚')];
		// 中西间距可收 0.75，夹注两侧各 5，逗号 5，句号 5；比例与权重的平方根成反比，这里是 1 : ½ : ⅕。
		const parameters = { squeeze: [0.001, 0.001, 0.004, 0.025] as const };
		const squeeze = (amount: number) =>
			lay(content, 122 - amount, { parameters }).lines[0]!.compression;
		expect(lay(content).lines[0]!.natural).toBe(122);
		expect(squeeze(5.7)).toEqual([0, 4.3, 1, 0.4].map(near));
		expect(squeeze(14.25)).toEqual([0, 10.75, 2.5, 1].map(near));
		expect(squeeze(18)).toEqual([0, 10.75, 5, 2.25].map(near));
	});
	it('同一类里各处收掉的比例相同，字号小的收得少', () => {
		const plan = lay([text('甲，'), text('乙，', { size: 4 }), text('丙，丁戊')], 61);
		// 自然宽度 68，要收 7；三个逗号可收 5、2、5。
		const letters = plan.lines[0]!.runs.map(({ letter }) => letter);
		expect(letters).toEqual([-35 / 12, -14 / 12, -35 / 12].map(near));
	});
	it('相连标点剩下的空白按其中停顿最强的算', () => {
		const compression = (value: string) => {
			const { natural } = lay(value).lines[0]!;
			return lay(value, natural - 1).lines[0]!.compression;
		};
		expect(compression('甲》乙丙')).toEqual([0, 1, 0, 0].map(near));
		expect(compression('甲：“乙丙')).toEqual([0, 0, 1, 0].map(near));
		expect(compression('甲。”）乙丙')).toEqual([0, 0, 0, 1].map(near));
	});
	it('关掉句末点号参与挤压后它始终占满一格', () => {
		const plan = lay('甲。”乙。', 1000, { parameters: { shrinkStops: false } });
		expect(plan.lines[0]!.natural).toBe(50);
	});
	it('全角标点外侧多打的空格不占宽度', () => {
		for (const value of ['甲， 乙', '甲） 乙', '甲 （乙'])
			expect(lay(value).lines[0]!.natural, value).toBe(
				lay(value.replace(' ', '')).lines[0]!.natural,
			);
		expect(run(lay('甲， 乙'), ' ')!.word).toBeCloseTo(-3, 6);
	});
	it('比例宽度的标点没有空白可收', () => {
		const narrow = {
			id: '比例',
			measure: (value: string, size: number) => (value === '，' ? 0.6 : 1) * size,
		};
		expect(lay([text('甲，乙，', { font: narrow })]).lines[0]!.natural).toBe(32);
	});
	it('画在正中的标点两侧都没有半个字的空白，一处都不收', () => {
		const middle = [0.4, 0.6] as const,
			extra = { ink: { '，': middle, '。': middle, '：': middle, '？': middle } };
		const natural = (value: string) => lay([text(value, extra)]).lines[0]!.natural;
		expect(natural('甲？”乙。')).toBe(50);
		expect(natural('甲：“乙')).toBe(40);
		// 夹注照旧收。
		expect(natural('甲）（乙')).toBe(35);
		expect(lay([text('甲，乙，丙。', extra)], 58).lines).toHaveLength(2);
		expect(lay('甲，乙，丙。', 58).lines).toHaveLength(1);
		// 靠特性换成全宽的弯引号，量到的墨迹是比例宽度的那个字形，不作数。
		const quoted = { fullWidth: '“”', ink: { '“': middle, '”': middle } };
		expect(lay([text('甲“乙”', quoted)]).lines[0]!.natural).toBe(35);
	});
	it('居中的全宽间隔号从两边等量收，笔画偏向一侧就按较窄的一侧取限', () => {
		for (const [ink, capacity] of [
			[[0.4, 0.6], 5],
			[[0.2, 0.6], 4],
			[[0.2, 0.95], 1],
		] as const) {
			const plan = lay([text('甲・乙', { ink: { '・': ink } })], 30 - capacity);
			expect(plan.lines).toHaveLength(1);
			expect(run(plan, '・')).toMatchObject({
				letter: near(-capacity / 2),
				before: near(-capacity / 2),
			});
			expect(rendered(plan, plan.lines[0]!)).toBeCloseTo(30 - capacity, 6);
		}
		expect(lay('甲·乙').lines[0]!.natural).toBe(25);
	});
	it('行宽有余量时不把连接号和分隔号的两侧单独撑开', () => {
		for (const sign of ['—', '–', '～', '／']) {
			const p = readParagraph([text(`甲乙${sign}丙丁`)], { words: null });
			const g = new Geometry(p.sections[0]!, p);
			expect(Array.from(g.seam.slice(1, 5))).toEqual([1, 0, 0, 1]);
		}
	});
	it('带边框的元素边缘保留自己的空白', () => {
		const boxed = lay([edge('start', 3, true), text('（甲）'), edge('end', 3, true), text('，')]);
		expect(boxed.lines[0]!.natural).toBe(3 + 30 + 3 + 5);
	});
});

describe('中西混排', () => {
	it('中西之间补固定间距，原有空格换成同样宽', () => {
		for (const value of ['用ab写', '用 ab 写', '用  ab\n写'])
			expect(lay(value).lines[0]!.natural, value).toBeCloseTo(34, 6);
	});
	it('西文收尾标点后面、代码两侧、纯数字与标点之间不补', () => {
		expect(lay('写ab.写').lines[0]!.natural).toBe(10 + 2 + 15 + 10);
		expect(lay([text('用'), text('ab', { code: true }), text('写')]).lines[0]!.natural).toBe(30);
		expect(lay('，ab').lines[0]!.natural).toBe(20);
	});
	it('间距记在汉字的字距或下一串的前边距里，不拆开西文词', () => {
		const plan = lay('用ab写');
		expect(run(plan, '用')).toMatchObject({ letter: 2, before: 0 });
		expect(run(plan, 'a')).toBeUndefined();
		expect(run(plan, '写')).toMatchObject({ letter: 0, before: 2 });
	});
	it('放宽时各道汉字缝与中西缝加得一样多', () => {
		const plan = lay('一二ab三四五六七八九十', 77);
		const [first] = plan.lines;
		expect(first!.looseness).toBeGreaterThan(0);
		const han = run(plan, '三')!,
			extra = first!.looseness;
		expect(han.letter).toBeCloseTo(extra, 6);
		expect(han.before).toBeCloseTo(2 + extra, 6);
	});
});

describe('断行的取舍', () => {
	const words = (list: string[]) => ({
		segment: (value: string) => {
			const result: { segment: string; index: number; input: string }[] = [];
			for (let index = 0; index < value.length; ) {
				const segment = list.find((word) => value.startsWith(word, index)) ?? value.charAt(index);
				result.push({ segment, index, input: value });
				index += segment.length;
			}
			return result;
		},
	});
	it('不拆汉语词，代价是上一行每道缝多一点点', () => {
		const value = `${'一二三四五六七八九十'.repeat(4).slice(0, 39)}水位${'甲乙丙丁戊己'.repeat(3)}`;
		const plain = rows(lay(value, 400, { words: null }));
		expect(plain[0]).toHaveLength(40);
		const kept = rows(lay(value, 400, { words: words(['水位']) }));
		expect(kept[0]).toHaveLength(39);
		// 窄栏里为保住一个词要把整行拉得很松，不如拆开。
		expect(rows(lay(value, 100, { words: words(['九十']) }))[0]).toHaveLength(10);
	});
	/** 哪几个字前面的接缝在词内。没有列出来的字分词器都单独切开，看引擎自己并了哪些。 */
	const inner = (value: string, list: string[] = []) =>
		readParagraph([text(value)], { words: words(list) }).sections[0]!.inner.flatMap((kind, i) =>
			kind === 1 ? [i] : [],
		);
	/** 照接缝分成不宜拆开的几段。 */
	const parts = (value: string, list: string[]) => phrases(value, { words: words(list) }).join('/');
	it('作者标出的断点不收词内和短语的代价，代码也不套用自然语言的规则', () => {
		for (const fragments of [
			[text('水\u200b位')],
			[text('水'), { kind: 'opportunity' } as const, text('位')],
			[text('水位', { code: true })],
		]) {
			const a = readParagraph(fragments, { words: words(['水位']) }).sections[0]!;
			expect(a.inner[1]).toBeUndefined();
			expect(a.stranded[1]).toBeUndefined();
		}
		expect(section('灯，江\u200b边').stranded[3]).toBeUndefined();
	});
	it('停顿旁边只留一个汉字时加价，夹注、数值与短词看完整的上下文', () => {
		const tags = (s: string, extra = {}) => section(s, extra).stranded.filter(Boolean);
		expect(tags('过桥，江边')).toEqual(['小句孤字', '小句孤字']);
		expect(tags('“江边”，')).toEqual(['小句孤字']);
		expect(tags('桥，灯，船')).toEqual([]);
		expect(tags('3公斤，20 kg.')).toEqual(Array(3).fill('数值与单位'));
		expect(tags('3小时和20厘米')).toEqual(Array(4).fill('数值与单位'));
		expect(tags('8 分钟、16 平方公里、20 千瓦时')).toEqual(Array(9).fill('数值与单位'));
		expect(tags('200 KB, 25 KiB/s. (30 °C)')).toEqual(Array(3).fill('数值与单位'));
		expect(tags('3 公\u200b里')).toEqual([]);
		expect(tags('3 公\u00ad里')).toEqual([]);
		expect(tags('7 小時、8 分鐘、3 平方公尺、20 攝氏度')).toEqual(Array(11).fill('数值与单位'));
		expect(tags('兩億三千')).toEqual(['连续数词', '连续数词']);
		expect(tags('3小区和20公司')).toEqual([]);
		expect(tags('四千六百')).toEqual(['连续数词', '连续数词']);
		expect(tags('型号 USB 插座')).toContain('缩写接中文');
		expect(tags('xUSB 插座')).not.toContain('缩写接中文');
		expect(tags('USB 的参数')).not.toContain('缩写接中文');
		expect(tags('The bank of the river')).toEqual(['短词避尾', '短词避尾', '短词避尾']);
		expect(tags('breathe deeply at home')).toEqual([]);
		expect(tags('the river', { lang: 'fr' })).toEqual([]);
		expect(tags('the river', { code: true })).toEqual([]);
		expect(tags('the\u200b river')).toEqual([]);
		expect(tags('20 kgx')).toEqual([]);
		const cut = (options: PrepareOptions) => lay('the river', 16, options).lines[0]!.rules;
		expect(cut({})).toContain('短词避尾');
		expect(cut({ words: null })).not.toContain('短词避尾');
		expect(cut({ parameters: { latin: { stranded: 0 } } })).not.toContain('短词避尾');
	});
	it('间隔号两侧的单字算同一个人名，不把前面的虚词算进来', () => {
		expect(inner('我和伊凡·屠格涅夫，')).toEqual([3, 6, 7, 8]);
	});
	it('词典不认识的词会被切成单字，连着的单字两两成词，单数时末三个在一起', () => {
		expect(inner('给博客写')).toEqual([2]);
		expect(inner('友链页面')).toEqual([1, 3]);
		expect(inner('组件库')).toEqual([1, 2]);
		expect(inner('在第三十回')).toEqual([2, 3, 4]);
		// 常独自成词的字不并进去。
		expect(inner('混排时的间距')).toEqual([1, 5]);
	});
	it('连续单字里，动词后面的颜色、大小等修饰语另起一组', () => {
		expect(parts('拎红伞', [])).toBe('拎/红伞');
		expect(parts('骑白马', [])).toBe('骑/白马');
		expect(parts('提大桶浇花', [])).toBe('提/大桶/浇花');
		expect(parts('打开关', ['打开'])).toBe('打开/关');
		expect(parts('拎红\u200b伞', [])).not.toContain('红伞');
	});
	it('词典只收了前半截的词，后缀跟着它', () => {
		const list = ['浏览', '服务', '工程', '可读', '成功', '数据', '一个', '器用'];
		expect(inner('浏览器', list)).toEqual([1, 2]);
		expect(parts('可读性强', list)).toBe('可读性/强');
		expect(parts('成功后重试', list)).toBe('成功后/重试');
		expect(parts('服务端工程师组', list)).toBe('服务端/工程师组');
		expect(parts('API 层', list)).toBe('API 层');
		// 后面的单字成双，头一个是下一个词的开头，不是后缀。
		expect(parts('数据页面', list)).toBe('数据/页面');
		expect(parts('服务端页面', list)).toBe('服务端/页面');
		// 前面只有一个字，看不出是不是后缀。
		expect(parts('他家', ['他'])).toBe('他/家');
		// 词典里的「器用」是另一个词。
		expect(parts('浏览器用它', list)).toBe('浏览器/用它');
	});
	it('量词跟着数词，词尾碰巧是数字的不算', () => {
		const list = ['统一', '行动', '每一', '那几', '由一', '毫秒', '半天', '个人'];
		expect(parts('两本五张', list)).toBe('两本/五张');
		expect(parts('每一行那几篇', list)).toBe('每一行/那几篇');
		expect(parts('三个人', list)).toBe('三个人');
		expect(parts('一百多毫秒', list)).toBe('一百多/毫秒');
		// 有的词典把前面的虚词和「一」切在一起。
		expect(parts('由一个', list)).toBe('由一个');
		expect(parts('统一行动', list)).toBe('统一/行动');
	});
	/** 哪几个字前面的接缝不好断：附在前一个词上的记附，靠在后一个词上的记靠。 */
	const clitics = (value: string, list: string[] = []) => {
		const { inner, rule } = readParagraph([text(value)], { words: words(list) }).sections[0]!;
		return inner.flatMap((kind, i) =>
			kind > 1 && !rule[i] ? [`${i}${kind === 2 ? '附' : '靠'}`] : [],
		);
	};
	it('单字的虚词跟着它所附的词，西文词前后也一样', () => {
		expect(clitics('桥上的灯在江边', ['江边'])).toEqual(['1附', '2附', '5靠']);
		expect(clitics('用 River 的数据', ['数据'])).toEqual(['1靠', '6附']);
		// 夹注前面的虚词离了它也悬着；词里的同一个字不算。
		expect(clitics('在《江边》', ['江边'])).toEqual(['1靠']);
		expect(clitics('地方现在', ['地方', '现在'])).toEqual([]);
		// 「新」修饰后面的词；和别的单字合成一个词时，按拆词算。
		expect(clitics('新版本新增', ['版本'])).toEqual(['1靠']);
	});
	it('虚词不单独落到行首，也不悬在行尾', () => {
		const pairs = '甲乙丙丁戊己庚辛壬癸'.repeat(4),
			rest = '子丑寅卯辰巳午未',
			list = `${pairs}${rest}`.match(/../gu) ?? [];
		const first = (between: string) =>
			rows(lay(`${pairs}${between}${rest}`, 410, { words: words(list) }))[0];
		expect(first('桥的')).toBe(pairs);
		expect(first('在')).toBe(pairs);
		// 换成实词，满行断开最匀。
		expect(first('桥')).toBe(`${pairs}桥`);
	});
	it('松紧差不多时，断在标点停顿的地方', () => {
		const value = `${'甲乙丙丁戊己庚辛壬癸'.repeat(8).slice(0, 79)}，子丑寅卯辰巳午未`;
		const last = (parameters = {}) =>
			rows(lay(value, 810, { words: null, parameters }))[0]!.slice(-1);
		expect(last()).toBe('，');
		expect(last({ unpaused: 0 })).toBe('子');
	});
	it('末行不留孤字，带一个点号也算孤字', () => {
		const plan = lay(`${'一二三四五六七八九十'.repeat(2)}甲。`, 200, { words: null });
		expect(plan.lines.at(-1)!.orphan).toBe(false);
		expect(rows(plan).at(-1)!.length).toBeGreaterThanOrEqual(3);
	});
	it('窄栏里给末行留一个字，仍可关掉这项偏好', () => {
		const value = '甲乙丙丁戊己庚辛壬癸甲乙丙。';
		const tail = (parameters: ParameterOverrides) =>
			rows(lay(value, 120, { words: null, parameters })).at(-1);
		expect(tail({})).toBe('乙丙。');
		expect(tail({ han: { orphanScale: 1 } })).toBe('丙。');
		expect(tail({ orphan: 0 })).toBe('丙。');
	});
	it('宁可收标点也不把行拉松', () => {
		const plan = lay('一二，三四《五》六七八九十', 95, { words: null });
		expect(plan.lines[0]!.looseness).toBeLessThan(0);
		expect(plan.lines[0]!.compression[3]).toBe(0);
	});
	it('断词补连字符并伸出一半，连续断词与断开大写词更贵', () => {
		const hyphenate = (word: string) => (word === 'typography' ? [2, 5, 7] : []);
		const plan = lay('a fine typography here', 60, { hyphenate });
		const broken = plan.lines.find((line) => line.hyphen)!;
		expect(broken.hyphen!.outdent).toBeCloseTo(2.5, 6);
		expect(broken.rules).toContain('断词');
		expect(broken.used - broken.available).toBeLessThanOrEqual(0.02);
	});
	/** 断在第 at 个字符之前要付的代价。 */
	const cost = (value: string, at: number, hyphenate?: () => number[]) => {
		const p = readParagraph([text(value)], hyphenate ? { hyphenate } : {});
		return new Geometry(p.sections[0]!, p).breakCost[at]!;
	};
	it('点号、省略号与破折号后面算停顿，引号、括号跟在它们后面也算', () => {
		for (const [value, at] of [
			['甲，乙', 2],
			['甲。”乙', 3],
			['甲……乙', 3],
			['甲——乙', 3],
			['so, it', 3],
			['so,” it', 4],
		] as const)
			expect(cost(value, at), value).toBe(0);
		for (const [value, at] of [
			['《甲》乙', 3],
			['我们走', 2],
			['so it', 2],
			['(so) it', 4],
		] as const)
			expect(cost(value, at), value).toBe(defaults.unpaused);
	});
	it('同一词里的多处断点共享首字母与词尾判断，数断片时忽略撇号和引号', () => {
		const p = readParagraph([text('“Ab’cdefgh,”')], { hyphenate: () => [2, 3, 4, 5, 6] }),
			a = p.sections[0]!,
			g = new Geometry(a, p);
		const marks = a.rule.flatMap((rule, i) => (rule === '断词' ? [i] : []));
		expect(marks).toHaveLength(5);
		const base =
			defaults.latin.hyphen + defaults.hyphenCapital + defaults.hyphenLast + defaults.unpaused;
		for (const i of marks) {
			const length = (s: string[]) => s.filter((c) => /\p{L}/u.test(c)).length;
			const short = length(a.text.slice(0, i)) < 3 || length(a.text.slice(i)) < 4;
			expect(g.breakCost[i]).toBeCloseTo(base + (short ? defaults.hyphenShort : 0), 6);
		}
	});
	it('断词不留两三个字母的一截，单个字母的词不留在行尾', () => {
		const points = () => [2, 4, 7];
		const [head, middle, tail] = [2, 4, 7].map((at) => cost('typography is', at, points)) as [
			number,
			number,
			number,
		];
		expect(head - middle).toBeCloseTo(defaults.hyphenShort, 6);
		expect(tail - middle).toBeCloseTo(defaults.hyphenShort, 6);
		const plain = cost('see it now', 3);
		for (const [value, at] of [
			['see a river', 4],
			['(I agree', 2],
			['a river', 1],
		] as const)
			expect(cost(value, at) - plain, value).toBeCloseTo(defaults.loneLetter, 6);
		// 缩写的后半截、数字和变量旁边的数不算。
		for (const [value, at] of [
			['it’s now', 4],
			['page 7 now', 5],
		] as const)
			expect(cost(value, at), value).toBeCloseTo(plain, 6);
	});
	it('软连字符只在断开时显示，网址、标识符与代码不断词', () => {
		const hyphenate = () => [2, 4];
		expect(section('ty\u00adpo').rule[2]).toBe('断词');
		const rules = (value: string, extra = {}) =>
			readParagraph([text(value, extra)], { hyphenate }).sections[0]!.rule;
		expect(rules('typography')[2]).toBe('断词');
		expect(rules('“Typography,”')[3]).toBe('断词');
		for (const value of ['fooBarBaz', 'a.b/cdef', 'well-known'])
			expect(rules(value), value).not.toContain('断词');
		expect(rules('typography', { code: true })).not.toContain('断词');
		expect(rules('typography', { whole: true })).not.toContain('断词');
	});
	it('软连字符和断词表都不能盖过不换行、黏字符和代码', () => {
		for (const fragments of [
			[text('typography', { nowrap: 1 })],
			[text('typo\u00adgraphy', { nowrap: 1 })],
			[text('typo\u2060graphy')],
			[text('typo\ufeff\u00adgraphy')],
			[text('typo'), text('graphy', { code: true })],
			[text('typo', { whole: true }), text('graphy')],
		]) {
			const { rule } = readParagraph(fragments, { hyphenate: () => [4] }).sections[0]!;
			expect(rule).not.toContain('断词');
		}
	});
	it('原文给过软连字符就先照它断，断完还放不下才用断词表', () => {
		const options = { hyphenate: () => [2, 5, 7] };
		const word = 'typog\u00adraphy';
		const p = readParagraph([text(word)], options);
		const g = new Geometry(p.sections[0]!, p);
		expect(g.points(31)).toEqual([0, 5, 10]);
		expect(g.points(18)).toEqual([0, 2, 5, 7, 10]);
		expect(rows(lay(word, 31, options))).toEqual(['typog\u00ad', 'raphy']);
		const tight = lay(word, 18, options);
		expect(tight.lines.every(({ overflow }) => !overflow)).toBe(true);
		expect(tight.lines.slice(0, -1).every(({ hyphen }) => hyphen)).toBe(true);
	});
	it('分隔符后的断点只给长词，协议与首尾一两个字符不拆', () => {
		expect(
			section('https://example.com/path').rule.flatMap((rule, i) => (rule === '分隔符' ? [i] : [])),
		).toEqual([8, 16, 20]);
		for (const value of ['Node.js', 'HTTP/2', 'a/b'])
			expect(section(value).rule, value).not.toContain('分隔符');
		expect(section('text-wrap').rule[5]).toBe('分隔符');
		expect(section('fontVariantEastAsian', { code: true }).rule[4]).toBe('大小写交界');
	});
	it('放不进一行的长词才逐字拆，短词不动', () => {
		const plan = lay('看 pneumonoultramicroscopic 词', 60);
		expect(plan.lines.every((line) => !line.overflow)).toBe(true);
		expect(plan.lines.some((line) => line.rules.includes('紧急拆词'))).toBe(true);
		expect(rows(lay('看看 river 词', 40)).join('|')).not.toMatch(/riv\|/u);
	});
	it('只差一点点放不下的长词也拆，不让它冒出去', () => {
		for (let widths = 30; widths < 90; widths += 0.25)
			for (const { overflow } of lay('甲乙 abcdefghijkl，丙 mnopqrst 丁', widths).lines)
				expect(overflow, `行宽 ${widths}`).toBe(0);
	});
	it('拆不开的内容照实记超宽，其余行不受影响', () => {
		const plan = lay([text('甲乙'), atom(80), text('丙丁')], 40);
		expect(plan.lines.map((line) => line.overflow)).toEqual([0, 40, 0]);
	});
});

describe('西文的松紧', () => {
	it.each([
		[
			'数据来自 https://example.com/open-data/2026/observations.csv?station=riverside，每天更新。',
			false,
		],
		['原文是：“Good typography is invisible.” 意思是好的排版让人看不见。', false],
		['The word 排版 covers both typesetting and page layout.', true],
	])('按词数认出西文段落：%s', (value, western) => {
		const p = readParagraph([text(value)], {});
		expect(new Geometry(p.sections[0]!, p).western).toBe(western);
	});
	const words =
		'The first lantern flickered twice before the office windows went dark, and the river kept its own slow counsel until morning.';
	/** 一串行宽下拉满或收紧了的行。字号取大，字距取整就看不出来。 */
	const filled = (extra = {}) =>
		Array.from({ length: 40 }, (_, i) =>
			lay([text(words, { size: 100, ...extra })], 900 + i * 37),
		).flatMap((plan) =>
			plan.lines
				.slice(0, -1)
				.filter(({ used, available }) => Math.abs(used - available) < 0.1)
				.map((line) => ({ plan, line })),
		);
	/** 从空白或串首算起，每个字素各有多少字距。 */
	const letters = ({ plan, line }: ReturnType<typeof filled>[number]) => {
		const value = rows(plan)[plan.lines.indexOf(line)]!.trimEnd();
		return [...value].map(
			(_, i) =>
				line.runs.find(({ start, end }) => {
					const at = line.start.offset + i;
					return start.offset <= at && at < end.offset;
				})?.letter ?? 0,
		);
	};

	it('字距和词距按比例伸缩，分别遵守放宽与收紧上限，到顶以后全由词距承担', () => {
		const limit = 1 - defaults.wordMin,
			lines = filled().map(({ line }) => line);
		for (const { looseness, tracking } of lines) {
			const cap = tracking < 0 ? defaults.latin.tightTracking! : defaults.latin.tracking;
			expect(Math.abs(tracking)).toBeLessThanOrEqual(cap + 1e-9);
			expect(tracking / cap).toBeCloseTo(Math.max(-1, Math.min(1, looseness / limit)), 1);
		}
		expect(lines.some(({ looseness }) => looseness < -limit / 2)).toBe(true);
		expect(lines.some(({ looseness }) => looseness > limit)).toBe(true);
	});
	it('词间空格只承担分给它的伸缩，不再叠加两份字距', () => {
		let compressed = 0,
			stretched = 0;
		for (const { plan, line } of filled()) {
			const gaps: [number, number][] = [];
			rendered(plan, line, gaps);
			const natural = text(' ', { size: 100 }).font.measure(' ', 100);
			if (gaps.length < 2) continue;
			const actual = gaps.reduce((sum, [a, b]) => sum + b - a, 0) / (natural * gaps.length);
			// 字距取整的尾差由空格均分。此处的字号是 100 px。
			expect(actual).toBeCloseTo(1 + line.looseness, 2);
			expect(actual).toBeGreaterThanOrEqual(defaults.wordMin - 0.002);
			if (actual > 1) stretched++;
			if (actual < 1) compressed++;
		}
		expect(Math.min(stretched, compressed)).toBeGreaterThan(5);
	});
	it('在词距允许的区间里取整，一道空格不用替几十个字母兜底', () => {
		for (const wordMin of [0.775, 0.98, 1]) {
			for (const size of [6, 10, 17]) {
				const word = 'X'.repeat(35);
				const ready = prepareParagraph([text(`${word} ${word}`, { size })], {
					parameters: { wordMin },
				});
				for (const shrink of [0.01, 0.39, 0.48, 0.72, 0.84, 1.11]) {
					const plan = planParagraph(ready, { widths: size * (35.3 - shrink) });
					expect(plan.lines).toHaveLength(1);
					const line = plan.lines[0]!,
						gaps: [number, number][] = [];
					expect(rendered(plan, line, gaps)).toBeCloseTo(line.available, 6);
					const [l, r] = gaps[0]!;
					expect(r - l).toBeGreaterThanOrEqual(0.3 * size * wordMin - 1e-6);
					expect(r - l).toBeLessThanOrEqual(0.3 * size + 1e-6);
					expect(line.compression[0]).toBeGreaterThanOrEqual(0);
				}
			}
		}
	});
	it('一行里的字母和空格动得一样多，连字不拆开', () => {
		let joins = 0;
		for (const item of filled({ ligatures })) {
			expect(new Set(letters(item)).size).toBe(1);
			for (const { start, end } of item.line.runs)
				for (let at = start.offset; at < end.offset; at++) {
					const length = joined(words, at, ligatures);
					if (length > 1) joins++;
					expect(at + length).toBeLessThanOrEqual(end.offset);
				}
		}
		expect(joins).toBeGreaterThan(10);
	});
	it('断词正好拆开连字时，后半截在下一行自成一个字形', () => {
		let split = 0;
		for (let width = 900; width < 1500; width += 37) {
			const plan = lay([text('office '.repeat(24), { size: 100, ligatures })], width, {
				hyphenate: () => [2],
				parameters: { protrusion: 0 },
			});
			plan.lines.forEach((line, i) => {
				if (rows(plan)[i]!.startsWith('fice') && line.tracking) split++;
				expect(rendered(plan, line)).toBeCloseTo(line.used - (line.hyphen ? 50 : 0), 6);
			});
		}
		expect(split).toBeGreaterThan(10);
	});
	it.each([
		['字形只能落在整像素上的', { rigid: true }],
		['代码', { code: true }],
	])('%s不动字距', (_, extra) => {
		const lines = filled(extra);
		expect(lines.length).toBeGreaterThan(10);
		for (const item of lines) {
			expect(item.line.tracking).toBe(0);
			expect(new Set(letters(item))).toEqual(new Set([0]));
		}
	});
	it('中文段落里的英文不动字距，免得和旁边的行不一样', () => {
		for (let width = 100; width < 200; width += 9)
			for (const { tracking } of lay('傍晚的风吹过 river bank 两岸，灯一盏一盏亮起来。', width)
				.lines)
				expect(tracking).toBe(0);
	});
	it('河流按画出来的词距位置算，字母分担的那份也算进去', () => {
		let shifted = 0;
		for (let width = 900; width < 1500; width += 61) {
			const plan = lay([text(words, { size: 100 })], width, {
				// 只留河流一项，按像素计。
				parameters: {
					protrusion: 0,
					latin: { contrast: 0, repeatStart: 0, repeatEnd: 0, river: 100, riverShift: 0 },
				},
			});
			const blanks = plan.lines.map((line) => {
				const list: [number, number][] = [];
				rendered(plan, line, list);
				return list;
			});
			plan.lines.forEach((line, i) => {
				if (!i) return;
				let overlap = 0;
				for (const [a, b] of blanks[i - 1]!)
					for (const [c, d] of blanks[i]!) overlap += Math.max(0, Math.min(b, d) - Math.max(a, c));
				expect(Math.abs(line.pairCost - overlap)).toBeLessThan(0.1);
				if (overlap && line.tracking) shifted++;
			});
		}
		expect(shifted).toBeGreaterThan(5);
	});
	it('保持断点、行宽与词距总量，错开连续三行的空白', () => {
		const value = 'red sky red sky '.repeat(10);
		const before = lay(value, 70, { parameters: { latin: { riverShift: 0 } } }),
			after = lay(value, 70);
		expect(rows(before)).toEqual(rows(after));
		expect(after.cost).toBe(before.cost);
		const gaps = (plan: Plan) =>
			plan.lines.map((line) => {
				const list: [number, number][] = [];
				expect(rendered(plan, line, list)).toBeCloseTo(line.used, 6);
				return list;
			});
		const a = gaps(before),
			b = gaps(after);
		const add = (row: [number, number][]) => row.reduce((sum, [l, r]) => sum + r - l, 0);
		for (const [i, row] of b.entries()) {
			expect(add(row)).toBeCloseTo(add(a[i]!), 6);
			expect(after.lines[i]!.runs.length).toBeLessThanOrEqual(before.lines[i]!.runs.length + 1);
			for (const [j, [l, r]] of row.entries()) {
				const [left, right] = a[i]![j]!;
				expect(Math.abs(r - l - (right - left))).toBeLessThanOrEqual(
					10 * defaults.latin.riverShift! + 1e-6,
				);
				expect(r - l).toBeGreaterThanOrEqual(3 * defaults.wordMin - 1e-6);
				expect(r - l).toBeLessThanOrEqual(4.5 + 1e-6);
			}
		}
		const overlap = (list: typeof a) => {
			let sum = 0;
			for (let i = 2; i < list.length; i++)
				for (const [l, r] of list[i]!)
					for (const [x, y] of list[i - 1]!)
						for (const [u, v] of list[i - 2]!)
							sum += Math.max(0, Math.min(r, y, v) - Math.max(l, x, u));
			return sum;
		};
		expect(overlap(b)).toBeLessThan(overlap(a));
		expect(after.lines.some((line) => line.rules.includes('错开白缝'))).toBe(true);
	});
	it('恰好装满的行也能错缝，原样短末行不另加标记', () => {
		const value = `${'red sky red sky '.repeat(8)}red sky`;
		const before = lay(value, 69, { parameters: { latin: { riverShift: 0 } } }),
			after = lay(value, 69);
		expect(before.lines.every((l) => !l.runs.length)).toBe(true);
		expect(rows(after)).toEqual(rows(before));
		expect(after.lines.some((l) => l.rules.includes('错开白缝'))).toBe(true);
		expect(after.lines.at(-1)!.runs).toEqual([]);
		for (const l of after.lines) {
			expect(l.runs.length).toBeLessThanOrEqual(2);
			expect(rendered(after, l)).toBeCloseTo(l.used, 6);
		}
	});
	it('复核按原词距重新分配，已经收紧的末行只参与观察', () => {
		const value = 'we saw a sail '.repeat(6);
		const before = lay(value, 91, { parameters: { latin: { riverShift: 0 } } }),
			after = lay(value, 91);
		expect(rows(after)).toEqual(rows(before));
		expect(before.lines.at(-1)!.runs.length).toBeGreaterThan(0);
		expect(after.lines.at(-1)).toEqual(before.lines.at(-1));
		for (const [i, line] of after.lines.slice(0, -1).entries()) {
			expect(line.rules.filter((rule) => rule === '错开白缝')).toHaveLength(1);
			expect(rendered(after, line)).toBeCloseTo(before.lines[i]!.used, 6);
			expect(line.runs).toHaveLength(2);
			for (const run of line.runs)
				expect(Math.abs(run.word - before.lines[i]!.runs[0]!.word)).toBeLessThanOrEqual(
					10 * defaults.latin.riverShift! + 1e-6,
				);
		}
	});
	it('透明的行内元素和分片不会改变错缝的位置，写回区间也不跨节点', () => {
		const plain = lay('red sky red sky '.repeat(8), 70);
		const marked = lay(
			Array.from({ length: 8 }, () => [
				text('red '),
				edge('start'),
				text('sky red', { font: { ...font, id: '强调' } }),
				edge('end'),
				text(' sky '),
			]).flat(),
			70,
		);
		expect(rows(marked)).toEqual(rows(plain));
		expect(marked.lines.some((l) => l.rules.includes('错开白缝'))).toBe(true);
		for (const [i, l] of marked.lines.entries()) {
			const a: [number, number][] = [],
				b: [number, number][] = [];
			expect(rendered(marked, l, a)).toBeCloseTo(rendered(plain, plain.lines[i]!, b), 6);
			expect(a).toEqual(b);
			for (const r of l.runs) expect(r.start.fragment).toBe(r.end.fragment);
		}
	});
	it('错缝尊重原本的行起点、硬换行和作者设定的间距', () => {
		const value = 'red sky red sky '.repeat(10);
		const repeated = [text(value), { kind: 'break' } as const, text(value)];
		const moved = (p: Plan) => p.lines.some((line) => line.rules.includes('错开白缝'));
		expect(moved(lay(value, 70, { starts: Array.from({ length: 10 }, (_, i) => i * 100) }))).toBe(
			false,
		);
		expect(moved(lay(value, 70, { parameters: { latin: { river: 0 } } }))).toBe(false);
		expect(moved(lay([text(value, { spacing: 1 })], 70))).toBe(false);
		expect(moved(lay([text(value, { tracking: 0.1 })], 70))).toBe(false);
		expect(moved(lay(value, 70, { mode: 'ragged' }))).toBe(false);
		const parts = lay(repeated, 70),
			one = lay(value, 70);
		expect(parts.lines.map((l) => l.runs.map((r) => r.word))).toEqual(
			[...one.lines, ...one.lines].map((l) => l.runs.map((r) => r.word)),
		);
	});
	it('栏宽相等时仍区分左右错开的两行，末行按实际跟随的词距算', () => {
		const value = 'we see we see we see we see';
		const pair = (starts: number[]) => {
			const plan = lay(value, 64, {
				starts,
				parameters: { latin: { contrast: 0, repeatStart: 0, repeatEnd: 0, river: 10 } },
			});
			expect(plan.lines).toHaveLength(2);
			const blanks = plan.lines.map((line, i) => {
				const gaps: [number, number][] = [];
				rendered(plan, line, gaps);
				return gaps.map(([a, b]) => [a + starts[i]!, b + starts[i]!] as const);
			});
			let actual = 0;
			for (const [a, b] of blanks[0]!)
				for (const [c, d] of blanks[1]!) actual += Math.max(0, Math.min(b, d) - Math.max(a, c));
			expect(plan.lines[1]!.pairCost).toBeCloseTo(actual, 6);
			return actual;
		};
		expect(pair([0, 0])).toBeGreaterThan(pair([7, 0]));
		expect(pair([-2, 5])).toBe(pair([0, 7]));
	});
	it('只有一个词的行，差一点就满的靠字距拉满，前面是什么字都一样', () => {
		const lines = ['', 'a ', 'the river ', 'and yet more ', 'still and yet more '].map((before) => {
			const plan = lay([text(`${before}internationalization and`, { size: 18.3 })], 184.5);
			return plan.lines.find((_, i) => rows(plan)[i] === 'internationalization ')!;
		});
		for (const { used, available, tracking, cost } of lines) {
			expect(used).toBe(available);
			expect(tracking).toBeCloseTo(lines[0]!.tracking, 9);
			expect(cost).toBeCloseTo(lines[0]!.cost, 9);
		}
	});
	it('末行跟着上一行放宽时，不会冒出版心', () => {
		for (let width = 60; width < 400; width += 0.7)
			for (const { used, available } of lay(words, width).lines)
				expect(used).toBeLessThanOrEqual(available + 0.021);
	});
});

describe('版式', () => {
	it('行内标点伸出版心的宽度不占行宽', () => {
		const line = lay('word, word, word, word, word,', 82).lines[0]!;
		expect(line.outdent).toBe(2.5);
		expect(lay('word,', 1000, { parameters: { protrusion: 0 } }).lines[0]!.natural).toBe(25);
	});
	it('行缘的中文标点推出去一点，墨迹和上下行的字对齐', () => {
		// 逗号收掉半格以后右边还空 0.27 个字宽，比汉字的留白多 0.22；书名号的墨迹本来就到边。
		const ink = {
			'，': [0.08, 0.23],
			'（': [0.65, 0.94],
			'《': [0.52, 0.96],
			'》': [0.04, 0.48],
		} as const;
		const first = (value: string, extra = {}, options = {}) =>
			lay([text(value, extra)], 1000, options).lines[0]!;
		expect(first('甲乙，', { ink })).toMatchObject({ natural: near(22.8), outdent: near(2.2) });
		expect(first('甲乙，')).toMatchObject({ natural: 25, outdent: 0 });
		expect(first('《甲》', { ink })).toMatchObject({ natural: 20, outdent: 0 });
		const opened = lay([text('（甲乙', { ink })]);
		expect(opened.lines[0]!.natural).toBeCloseTo(24, 6);
		expect(run(opened, '（')!.before).toBeCloseTo(-6, 6);
		// 行首不收左半时不外凸。
		expect(first('（甲乙', { ink }, { parameters: { trimOpening: false } }).natural).toBe(30);
		// 行中间的不动。
		expect(first('甲，乙', { ink }).natural).toBe(30);
	});
	it('字面偏向一侧但笔画越过中线时，最多收到笔画为止', () => {
		const plan = lay([text('（甲，', { ink: { '（': [0.4, 0.93], '，': [0.04, 0.62] } })]);
		expect(run(plan, '（')?.before).toBeCloseTo(-4);
		expect(run(plan, '，')?.letter).toBeCloseTo(-3.8);
		expect(plan.lines[0]!.natural).toBeCloseTo(22.2);
	});
	it('两端对齐的行恰好占满，末行按自然宽度', () => {
		const plan = lay('傍晚的风从江面上吹过来带着一点潮湿的气味岸边的灯亮起', 96);
		for (const line of plan.lines.slice(0, -1)) expect(line.used).toBeCloseTo(96, 6);
		expect(plan.lines.at(-1)!.used).toBe(plan.lines.at(-1)!.natural);
	});
	it('后面的整块放不下时，汉字缝隙拉到四分之一字宽才肯留短，西文词距三倍就留短', () => {
		/** 一直加宽，直到这一行不再拉满，返回最松的一次。 */
		const loosest = (content: string) => {
			let x = 0;
			for (let spare = 1; spare < 90; spare++) {
				const line = lay([text(content), atom(100)], width(content, 10) + spare).lines[0]!;
				if (line.used < line.available - 1) break;
				x = line.looseness;
			}
			return x;
		};
		const gap = loosest('傍晚的风从江面上吹过来带着一点潮湿的气味') * defaults.hanGap;
		expect(gap).toBeGreaterThan(0.25);
		expect(gap).toBeLessThan(0.3);
		const space = 1 + loosest('the wind comes over the river in the dusk');
		expect(space).toBeGreaterThan(2.5);
		expect(space).toBeLessThan(3.1);
	});
	it('长词前面多出来的空匀给前几行，不让哪一行空掉一大截', () => {
		const emptiest = (fragments: Fragment[], widths: number) =>
			Math.min(
				...lay(fragments, widths)
					.lines.slice(0, -1)
					.map((line) => line.used / line.available),
			);
		const chinese = [
			text('我们写了一个脚本，每隔十五分钟拉一次数据。放不下的词整个挪到下一行，'),
			text('这一行剩多少就摊多少，遇到 '),
			text('internationalization', { code: true }),
			text(' 这样的长词，前一行的字就散开了。'),
		];
		for (let widths = 110; widths <= 220; widths += 5)
			expect(emptiest(chinese, widths), `中文，行宽 ${widths}`).toBeGreaterThan(0.7);
		const english = [
			text(
				'the river had been rising since early on Tuesday, and by the time we came to the bridge ',
			),
			text('getBoundingClientRect()', { code: true }),
			text(' was already touching the lowest planks of it'),
		];
		for (let widths = 120; widths <= 220; widths += 5)
			expect(emptiest(english, widths), `西文，行宽 ${widths}`).toBeGreaterThan(0.7);
	});
	it('整行都是代码时没有缝可拉，差一点点不当成留了一大截', () => {
		const cost = (spare: number) => {
			const code = text('reading_bank', { code: true });
			return lay([code, atom(100)], width('reading_bank', 10) + spare).lines[0]!.cost;
		};
		expect(cost(2)).toBeLessThan(cost(20) / 5);
		expect(cost(40)).toBeGreaterThan(cost(20));
	});
	it('西文末行的词距向上一行靠拢，不超过一成半', () => {
		const plan = lay('the river had been rising since early on Tuesday and then it was gone', 130);
		const [upper, last] = plan.lines.slice(-2);
		expect(last!.looseness).toBeCloseTo(Math.min(0.15, Math.max(0, upper!.looseness)), 6);
	});
	it('左齐只选断点，不拉不挤', () => {
		for (const [value, width] of [
			['傍晚的风从江面上吹过来，带着一点潮湿的气味。', 73],
			['甲乙丙，丁', 46],
			['the next', 37],
			['abcdefgh', 39.5],
		] as const) {
			const plan = lay(value, width, { mode: 'ragged' });
			expect(plan.lines.length).toBeGreaterThan(1);
			for (const line of plan.lines) {
				expect(line.looseness).toBe(0);
				expect(line.tracking).toBe(0);
				expect(line.compression).toEqual([0, 0, 0, 0]);
				expect(line.overflow).toBe(0);
			}
		}
	});
	it('均衡用最少的行数，各行差不多长，优先断在标点后', () => {
		const value = '从零开始写一个排版引擎：断行、挤压与留白';
		const greedy = lay(value, 150, { mode: 'ragged' }).lines.length,
			plan = lay(value, 150, { mode: 'balance' });
		expect(plan.lines).toHaveLength(greedy);
		expect(rows(plan)[0]).toBe('从零开始写一个排版引擎：');
	});
	it('标题把首行缩进留出来，末行也计入余白偏差，偏好不能改变行数', () => {
		const options = { mode: 'balance', words: null } as const;
		const plan = lay('甲乙丙丁戊己庚辛壬癸', [50, 70], options);
		expect(rows(plan)).toEqual(['甲乙丙丁', '戊己庚辛壬癸']);
		const odd = lay('甲乙丙丁戊己庚辛壬', 60, options);
		expect(odd.lines.at(-1)!.cost).toBeCloseTo(defaults.line + defaults.balance / 4, 6);
		const heavy = lay('甲乙，丙丁戊己，庚辛', 60, {
			...options,
			parameters: { balanceBreak: 100000 },
		});
		expect(heavy.lines).toHaveLength(2);
		expect(heavy.lines.every(({ overflow }) => !overflow)).toBe(true);
	});
	it('前几行可以更窄，原有换行后接着数行号', () => {
		const plan = lay([text('甲乙丙丁'), { kind: 'break' }, text('戊己庚辛')], [20, 30, 40]);
		expect(plan.lines.map((line) => line.available)).toEqual([20, 30, 40]);
		expect(plan.lines.map((line) => line.break)).toEqual(['wrap', 'source', 'end']);
	});
	it('参数写成 undefined 就用默认值', () => {
		const value = '傍晚的风从江面上吹过来，带着潮气。Lights come on 一盏一盏。';
		const parameters = {
			mixedGap: undefined,
			latin: { shortfall: undefined },
		} as unknown as ParameterOverrides;
		expect(lay(value, 90, { parameters })).toEqual(lay(value, 90));
	});
	it('默认值改不动', () => {
		const loose = defaults as unknown as {
			mixedGap: number;
			han: { tracking: number };
			latin: { shortfall: number[] };
		};
		expect(() => (loose.mixedGap = 1)).toThrow(TypeError);
		expect(() => (loose.han.tracking = 1)).toThrow(TypeError);
		expect(() => (loose.latin.shortfall[0] = 1)).toThrow(TypeError);
	});
	it('行宽与参数在入口检查', () => {
		for (const widths of [[], Number.NaN, -1, [10, Number.POSITIVE_INFINITY]])
			expect(() => lay('甲', widths)).toThrow(RangeError);
		expect(() => lay('甲', 10, { parameters: { line: -1 } })).toThrow(RangeError);
		expect(() => lay('甲', 10, { parameters: { han: { hyphen: Number.NaN } } })).toThrow(
			RangeError,
		);
		for (const starts of [[], [0, Number.NaN]])
			expect(() => lay('甲', 10, { starts })).toThrow(RangeError);
		expect(() => lay('灯', 10, { parameters: { wordMin: 1.2 } })).toThrow(RangeError);
		expect(() => lay([text('灯', { size: 0 })])).toThrow(RangeError);
		expect(() => lay([atom(Number.NaN)])).toThrow(RangeError);
		expect(() => lay([text('灯', { font: { id: '坏数据', measure: () => Infinity } })])).toThrow(
			RangeError,
		);
		const measureCache = new Map([[`${text('灯').size}/${font.id}`, new Map([['灯', NaN]])]]);
		expect(() => lay('灯', 10, { measureCache })).toThrow(RangeError);
		for (const ink of [
			[0.7, 0.3],
			[0, NaN],
			[-Infinity, 0.5],
		] as const)
			expect(() => lay([text('灯，', { ink: { '，': ink } })])).toThrow(RangeError);
		expect(() => lay([text('灯，', { ink: { '，': [-0.05, 0.3] } })])).not.toThrow();
		expect(lay('灯', new Array(200_000).fill(16)).lines).toHaveLength(1);
	});
	it('沿用断行时拒绝不属于这段文字的断点、漏行和无效的补偿', () => {
		const prepared = prepareParagraph([text('河上的船')]),
			options = { widths: 20 };
		const original = planParagraph(prepared, options);
		for (const keep of [
			lay('桥', 10),
			{ ...original, lines: original.lines.slice(0, 1) },
			{ ...original, lines: [...original.lines, ...original.lines] },
			{ ...original, lines: original.lines.map((line) => ({ ...line, tracking: NaN })) },
			{ ...original, lines: original.lines.map((line) => ({ ...line, start: line.end })) },
			{
				...original,
				lines: original.lines.map((line) =>
					line.break === 'wrap'
						? { ...line, end: { fragment: 1, offset: line.end.offset - 4 } }
						: line,
				),
			},
		])
			expect(() => planParagraph(prepared, options, { keep })).toThrow(RangeError);
		expect(() => planParagraph(prepared, options, { corrections: [Number.NaN] })).toThrow(
			RangeError,
		);
	});
	it('空段落、只有空白或图片的段落也有一行', () => {
		expect(lay([], 10).lines).toHaveLength(1);
		expect(lay(' \n ', 10).lines).toHaveLength(1);
		expect(lay([atom(5)], 10).lines[0]!.natural).toBe(5);
	});
	it('同一份准备结果可以按不同宽度反复规划', () => {
		const measure = vi.fn(font.measure);
		const prepared = prepareParagraph([
			text('用 Python 写的脚本', { font: { id: '计数', measure } }),
		]);
		const calls = measure.mock.calls.length;
		const wide = planParagraph(prepared, { widths: 1000 });
		planParagraph(prepared, { widths: 40 });
		expect(planParagraph(prepared, { widths: 1000 })).toEqual(wide);
		expect(measure).toHaveBeenCalledTimes(calls);
	});
});

describe('作者给出的术语', () => {
	const value = '打开文件，新建一个离线地图，再保存。';
	const terms = Object.freeze(['离线地图', 'New York', '咖啡馆', 'River API', 'café noir']);
	const mark = (fragments: Fragment[], list: readonly string[] = terms) =>
		readParagraph(fragments, { terms: list, words: null }).sections[0]!.terms;
	it('先按原文和字素匹配，原样保留折叠空格和组合音标', () => {
		const raw = '在New York 和River   API前喝cafe\u0301 noir';
		const chunks = phrases(raw, { terms, words: null });
		expect(chunks.join('')).toBe(raw);
		expect(chunks).toEqual(['在', 'New York ', '和', 'River   API', '前', '喝', 'cafe\u0301 noir']);
		expect(mark([text('New Yorker / theRiver API / new York')])).toBeUndefined();
		expect(mark([text('👩‍🌾田地')], ['🌾田'])).toBeUndefined();
		expect(mark([text('甲乙')], ['', '   ', '甲'])).toBeUndefined();
	});
	it('跨越透明样式，但把明写的断点、代码、带边框的元素和原子当成边界', () => {
		const a = text('离线'),
			b = text('地图', { size: 11 });
		expect(mark([a, edge('start'), b, edge('end')])).toEqual([{ start: 0, from: 1, end: 4 }]);
		for (const content of [
			[a, { kind: 'opportunity' } as const, b],
			[a, atom(10), b],
			[a, edge('start', 1, true), b, edge('end')],
			[a, { ...b, code: true }],
			[a, { kind: 'break' } as const, b],
			[text('离线\u200b地图')],
			[text('离线\u00ad地图')],
		])
			expect(mark(content)).toBeUndefined();
	});
	it('相交的词表不重复罚分，也不吞掉重叠部分的短名', () => {
		const list = ['甲乙丙丁戊', '乙丙', '丁戊己', '乙丙'];
		const content = [text('甲乙丙丁戊己')];
		const p = readParagraph(content, { terms: list });
		expect(Array.from(new Geometry(p.sections[0]!, p).termWidth!.slice(1, 6))).toEqual([
			50, 20, 50, 30, 30,
		]);
		expect(mark(content, list.toReversed())).toEqual(mark(content, list));
		const empty: string[] = [];
		expect(mark([text(value)], empty)).toBeUndefined();
		empty.push('离线地图');
		expect(mark([text(value)], empty)).toBeDefined();
	});
	it('重叠术语按实测宽度取舍，三个大字也可能比四个小字更长', () => {
		const content = [text('甲', { size: 40 }), text('乙丙丁戊')];
		const p = readParagraph(content, { terms: ['甲乙丙', '乙丙丁戊'] });
		expect(Array.from(new Geometry(p.sections[0]!, p).termWidth!.slice(1, 5))).toEqual([
			60, 40, 40, 40,
		]);
		expect(phrases('甲乙丙丁戊', { terms: ['甲乙丙', '乙丙丁戊'], words: null })).toEqual([
			'甲乙丙丁戊',
		]);
	});
	it('足够宽时能把专名移到下一行，也能单独关闭术语偏好', () => {
		const plan = lay(value, 95, { words: null, terms }),
			plain = lay(value, 95, { words: null });
		expect(rows(plain)[0]).toBe('打开文件，新建一个离');
		expect(rows(plan)[0]).toBe('打开文件，新建一个');
		expect(lay(value, 95, { words: null, terms, parameters: { han: { term: 0 } } })).toEqual(plain);
	});
	it('同一份准备结果用于窄栏时，长过整行的词不改变代价，不触发超宽', () => {
		const fragments = [text(value)];
		const ready = prepareParagraph(fragments, { terms, words: null });
		for (const widths of [21, 30, 40]) {
			const plan = planParagraph(ready, { widths });
			expect(plan).toEqual(lay(fragments, widths, { words: null }));
			expect(plan.lines.every((l) => !l.overflow)).toBe(true);
		}
		expect(planParagraph(ready, { widths: 95 })).toEqual(
			lay(fragments, 95, { terms, words: null }),
		);
	});
});

describe('短语切分', () => {
	it.each([
		['写一个排版引擎：断行、挤压与留白', '写|一个|排版|引擎：|断行、|挤压|与留白'],
		['他说"你好"，就走了', '他|说|"你好"，|就走了'],
		['把 Node.js 升到 26.8 以后', '把 Node.js |升到 |26.8 以后'],
		['2026 年的 100% 折扣', '2026 年的 |100% |折扣'],
		['第一\n第二', '第一\n|第二'],
	])('只在词与词之间分开，标点、单位跟着前后的词：%s', (value, parts) => {
		expect(phrases(value).join('|')).toBe(parts);
	});
});
