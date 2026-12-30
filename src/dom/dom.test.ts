// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { markup, page } from '../../fixtures/page.ts';
import { random, width } from '../../fixtures/paragraph.ts';
import { controller, type Typesetter, type TypesetterOptions } from './controller.ts';
import { browserLayout } from './layout.ts';
import { contentHeight, contentWidth, frame, indentOf, readSource } from './read.ts';
import { dress, hold } from './split.ts';

const story =
	'傍晚的风从江面上吹过来，带着一点潮湿的气味。岸边的灯一盏一盏亮起，远处的货船鸣了一声笛。';
function paragraph(html = story, width = 105) {
	const element = document.createElement('p');
	element.dataset.width = String(width);
	element.innerHTML = html;
	document.body.append(element);
	return element;
}
/** 这一条测试里开始的跟踪。尺寸观察器全页共用，没停的会留给下一条。 */
const running: (() => void)[] = [];
function setup(options: TypesetterOptions = {}, pageOptions?: Parameters<typeof page>[0]) {
	const fake = page(pageOptions),
		engine = controller(options, fake.layout);
	const watch: Typesetter['watch'] = (...range) => {
		const stop = engine.watch(...range);
		running.push(stop);
		return stop;
	};
	return { ...fake, engine: { ...engine, watch } };
}
const lines = (element: Element) => {
	const copy = element.cloneNode(true) as Element;
	for (const marker of copy.querySelectorAll('.pz-break,br')) marker.replaceWith('|');
	return copy.textContent.split('|');
};
const select = (element?: Element) => {
	if (element) document.getSelection()?.selectAllChildren(element);
	else document.getSelection()?.removeAllRanges();
	document.dispatchEvent(new Event('selectionchange'));
};

afterEach(() => {
	for (const stop of running.splice(0)) stop();
	select();
	document.body.replaceChildren();
	document.head.replaceChildren();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('读取', () => {
	const read = (html: string, styles: [string, Record<string, string>][] = [], atoms?: string) => {
		const fake = page({ ligatures: ['fi'] }),
			element = paragraph(html);
		for (const [selector, style] of styles)
			for (const node of [element, ...element.querySelectorAll(selector)])
				if (node.matches(selector)) fake.styles.set(node, style);
		return readSource(element, fake.layout.style(element), fake.layout, atoms);
	};
	const fragments = (...args: Parameters<typeof read>) => {
		const source = read(...args);
		if (typeof source === 'string') throw new Error(source);
		return source.fragments;
	};

	it('行内元素读成开始边、文字、结束边，字号、语言与代码随祖先', () => {
		const list = fragments('甲<em>乙<code lang="en">x</code></em>', [
			['code', { paddingLeft: '3px', paddingRight: '3px', fontSize: '9px' }],
		]);
		expect(list.map(({ kind }) => kind)).toEqual([
			'text',
			'edge',
			'text',
			'edge',
			'text',
			'edge',
			'edge',
		]);
		expect(list[1]).toMatchObject({ side: 'start', width: 0, barrier: false });
		expect(list[3]).toMatchObject({ side: 'start', width: 3, barrier: true });
		expect(list[4]).toMatchObject({ text: 'x', size: 9, code: true, lang: 'en' });
		expect(list[2]).not.toHaveProperty('code');
	});
	it.each([
		[{}, '"liga", "clig", "calt"', ['fi']],
		[{ fontFeatureSettings: '"onum"' }, '"liga", "clig", "calt", "onum"', ['fi']],
		[{ fontFeatureSettings: '"liga" 0' }, '"calt", "liga" 0', []],
		[{ fontVariantLigatures: 'no-common-ligatures' }, '"calt"', []],
		[{ fontVariantLigatures: 'no-contextual' }, '"liga", "clig"', ['fi']],
		[{ fontVariantLigatures: 'none' }, '', []],
		[
			{ fontVariantLigatures: 'discretionary-ligatures historical-ligatures' },
			'"liga", "clig", "calt", "dlig", "hlig"',
			['fi'],
		],
		[
			{ fontVariantLigatures: 'no-discretionary-ligatures no-historical-ligatures' },
			'"liga", "clig", "calt"',
			['fi'],
		],
		[{ textRendering: 'optimizespeed' }, '', []],
		[{ letterSpacing: '1px' }, '', []],
	])('动字距时要写明的合字特性，页面写着 %o', (style, features, ligatures) => {
		expect(read('first', [['p', style]])).toMatchObject({
			features: [features],
			fragments: [{ ligatures }],
		});
	});
	it('段首的字单独放大过，多占的宽度记在它前面；浮动的不接管', () => {
		const start = (html: string, own: Record<string, string>, strong = {}) => {
			const fake = page(),
				element = paragraph(html),
				{ style: plain } = fake.layout;
			fake.layout.style = (node, name) =>
				name === '::first-letter'
					? ({ ...plain(node, name), ...own } as CSSStyleDeclaration)
					: plain(node, name);
			for (const node of element.querySelectorAll('b')) fake.styles.set(node, strong);
			const source = readSource(element, plain(element), fake.layout);
			return typeof source === 'string' ? source : source.fragments;
		};
		const enlarged = (width: number) => [{ kind: 'edge', side: 'start', width }, { kind: 'text' }];
		expect(start('甲乙', { fontSize: '30px' })).toMatchObject(enlarged(20));
		expect(start(' （甲）乙', { fontSize: '30px' })).toMatchObject(enlarged(60));
		expect(start('甲乙', { marginRight: '4px', letterSpacing: '1px' })).toMatchObject(enlarged(5));
		expect(start('<b>甲</b>乙', { fontSize: '30px' })).toMatchObject([
			{ kind: 'edge', width: 0 },
			...enlarged(20),
			{ kind: 'edge' },
			{ kind: 'text' },
		]);
		// 段首是图片，::first-letter 就不作数；没有单独改过的，行内元素自己的字号不算。
		expect(start('<img width="9">甲', { fontSize: '30px' })).toMatchObject([
			{ kind: 'atom' },
			{ kind: 'text' },
		]);
		expect(start('<b>甲</b>', {}, { fontSize: '14px' })).toHaveLength(3);
		expect(start('甲', { cssFloat: 'left' })).toBe('float');
	});
	it('首字母大写的文字里，西文的词不拆开', () => {
		const [piece] = fragments('first', [['p', { textTransform: 'capitalize' }]]);
		expect(piece).toMatchObject({ whole: true });
		expect(fragments('first')[0]).not.toHaveProperty('whole');
	});
	it('行内有另一个书写方向，或者文字字号为零，整段交还页面', () => {
		expect(read('开头<span>正文</span>', [['span', { direction: 'rtl' }]])).toBe('direction');
		expect(read('开头<span>正文</span>', [['span', { writingMode: 'vertical-rl' }]])).toBe(
			'direction',
		);
		expect(read('开头<span>正文</span>', [['span', { fontSize: '0px' }]])).toBe('narrow');
	});
	it('页面自带的字距、词距与不换行带进片段', () => {
		const list = fragments('甲<span>乙</span><span>丙</span>', [
			['p', { letterSpacing: '1px', wordSpacing: '2px' }],
			['span', { whiteSpace: 'nowrap' }],
		]);
		expect(list[0]).toMatchObject({ tracking: 1, spacing: 2 });
		expect(list[2]).toMatchObject({ nowrap: 1 });
		expect(list[5]).toMatchObject({ nowrap: 2 });
	});
	it('图片、注音、表单、行内块与指定的元素当成整块，脚注跟着前一个字', () => {
		const kinds = (html: string, ...rest: [[string, Record<string, string>][]?, string?]) =>
			fragments(html, ...rest).map(({ kind }) => kind);
		for (const html of [
			'<img width="9">',
			'<ruby>尉<rt>wei</rt></ruby>',
			'<input>',
			'<math>x</math>',
		])
			expect(kinds(`甲${html}`), html).toEqual(['text', 'atom']);
		expect(kinds('甲<b>乙</b>', [['b', { display: 'inline-block' }]])).toEqual(['text', 'atom']);
		expect(kinds('甲<i class="formula">乙</i>', [], '.formula')).toEqual(['text', 'atom']);
		expect(fragments('甲<sup><a data-footnote-ref href="#">1</a></sup>')[1]).toMatchObject({
			kind: 'atom',
			attachPrevious: true,
		});
	});
	it('行内元素前后由样式生成的内容算进边里，不和正文相连', () => {
		const style = (content: string, rest: Record<string, string> = {}) => {
			const fake = page(),
				element = paragraph('甲<a>乙</a>丙'),
				{ style: plain } = fake.layout;
			fake.layout.style = (node, name) =>
				name === '::after' && node.localName === 'a'
					? ({
							...plain(document.body),
							display: 'inline',
							fontSize: '10px',
							content,
							...rest,
						} as CSSStyleDeclaration)
					: plain(node, name);
			const source = readSource(element, plain(element), fake.layout);
			return typeof source === 'string' ? source : source.fragments[3];
		};
		const edge = { kind: 'edge', side: 'end' };
		expect(style('none')).toMatchObject({ ...edge, width: 0, barrier: false });
		expect(style('"外站"')).toMatchObject({ ...edge, width: 20, barrier: true });
		expect(style('"外站"', { marginLeft: '2px', letterSpacing: '1px' })).toMatchObject({
			width: 24,
		});
		expect(style('"\\"" / "新窗口打开"')).toMatchObject({ width: width('"', 10) });
		expect(style('""', { display: 'inline-block', width: '12px' })).toMatchObject({ width: 12 });
		expect(style('"外"', { position: 'absolute' })).toMatchObject({ width: 0, barrier: false });
	});
	it('看不见的与脱离文档流的元素不占位置，display: contents 只看里面', () => {
		const texts = fragments('甲<i>乙</i><b>丙</b><u>丁</u>', [
			['i', { display: 'none' }],
			['b', { position: 'absolute' }],
			['u', { display: 'contents' }],
		]);
		expect(texts.map((item) => item.kind === 'text' && item.text)).toEqual(['甲', '丁']);
	});
	it.each([
		['', [], 'empty'],
		['甲', [['p', { display: 'flex' }]], 'display'],
		['甲', [['p', { direction: 'rtl' }]], 'direction'],
		['甲', [['p', { writingMode: 'vertical-rl' }]], 'direction'],
		['甲', [['p', { whiteSpace: 'pre-wrap' }]], 'white-space'],
		['甲<b>乙</b>', [['b', { whiteSpace: 'pre' }]], 'white-space'],
		['甲<div>乙</div>', [], 'block-child'],
		['甲<b>乙</b>', [['b', { cssFloat: 'left' }]], 'float'],
		['甲<b>乙</b>', [['b', { cssFloat: 'right', width: '9px', marginRight: '-8px' }]], 'float'],
	] as [string, [string, Record<string, string>][], string][])(
		'不接管：%s %j → %s',
		(html, styles, reason) => {
			// 只比较字符串：断言失败时打印整棵节点树会卡死。
			const result = read(html, styles);
			expect(typeof result === 'string' ? result : '接管').toBe(reason);
		},
	);
	it('段首的浮动、挪到版心外的旁注、浮层都不算正文，里面照旧折行', () => {
		const source = read('<b>乙</b><s>丙</s>甲<i>丁</i><u>戊</u>己', [
			['b', { cssFloat: 'right' }],
			['s', { cssFloat: 'left' }],
			['i', { cssFloat: 'right', width: '40px', marginRight: '-50px' }],
			['u', { position: 'absolute' }],
		]);
		if (typeof source === 'string') throw new Error(source);
		const names = (list: Element[]) => list.map(({ localName }) => localName);
		expect(source.nodes.map(({ textContent }) => textContent)).toEqual(['甲', '己']);
		expect(names(source.floats)).toEqual(['b', 's']);
		expect(names(source.boxes)).toEqual(['b', 's', 'i', 'u']);
	});
	it('行宽与行高按内容盒算；首行缩进与浮动只占前几行', () => {
		const { layout, styles } = page();
		const element = paragraph('甲乙', 200);
		styles.set(element, {
			boxSizing: 'border-box',
			paddingLeft: '10px',
			paddingTop: '4px',
			borderRightWidth: '5px',
			borderBottomWidth: '1px',
			textIndent: '10%',
			height: '45px',
		});
		const style = layout.style(element);
		expect(contentWidth(style)).toBe(185);
		expect(contentHeight(style)).toBe(40);
		expect(indentOf(style, 185)).toBe(18.5);
		styles.set(element, { ...styles.get(element), display: 'table-cell' });
		expect(contentHeight(layout.style(element))).toBeUndefined();
		const sides = (...starts: number[]) => starts.map((start) => ({ start, end: 185 }));
		expect(frame(18.5, 185)).toEqual({ widths: [166.5, 185], starts: [18.5, 0] });
		expect(frame(18.5, 185, sides(18.5, 0, 0))).toEqual(frame(18.5, 185));
		expect(frame(18.5, 185, sides(68.5, 50, 0, 0))).toEqual({
			widths: [116.25, 134.75, 185],
			starts: [68.5, 50, 0],
		});
		expect(frame(18.5, 185, [{ start: 18.5, end: 100 }, ...sides(0, 0)])).toEqual({
			widths: [81.25, 185],
			starts: [18.5, 0],
		});
		// 量到最后一行还被挡着，往下就都照它排。
		expect(frame(18.5, 185, sides(68.5, 50))).toEqual({
			widths: [116.25, 134.75],
			starts: [68.5, 50],
		});
		expect(frame(18.5, 185, sides(190, 0))).toBeUndefined();
	});
});

describe('写回与还原', () => {
	it.each([
		'<p></p>',
		'<p class="" style=""></p>',
		'<p class=" lead  pz-set " style="color:red;height:3em"></p>',
	])('借用类名与高度以后逐字节还原：%s', (html) => {
		document.body.innerHTML = html;
		const element = document.body.firstElementChild as HTMLElement;
		const undo = [dress(element, 'pz-set', 'pz-probe'), hold(element, '40px')];
		expect([...element.classList]).toEqual(expect.arrayContaining(['pz-set', 'pz-probe']));
		expect(element.style.height).toBe('40px');
		for (const restore of undo) restore();
		expect(document.body.innerHTML).toBe(html);
	});
	it('原文一字不差，各行都有自己的换行标记，还原后和原来一样', () => {
		const { engine } = setup();
		const element = paragraph();
		const before = element.outerHTML;
		engine.typeset([element]);
		const { plan, error, rounds, status } = engine.inspect(element) ?? {};
		expect(status).toBe('set');
		expect(element.textContent).toBe(story);
		expect(element.querySelectorAll('.pz-break')).toHaveLength((plan?.lines.length ?? 0) - 1);
		expect(error).toBeLessThan(1e-3);
		expect(rounds).toBe(0);
		engine.reset([element]);
		expect(element.outerHTML).toBe(before);
		expect(element.childNodes).toHaveLength(1);
		expect(engine.inspect(element)).toBeUndefined();
	});
	it('随机嵌套的段落：每行右缘与规划一致，还原后逐字节相同', () => {
		const source = random(3);
		const { engine, measure } = setup();
		for (let i = 0; i < 250; i++) {
			const element = paragraph(markup(source), 60 + source.int(160));
			if (source.next() < 0.3) element.className = source.pick(['lead', ' a  b ', '']);
			const before = element.outerHTML,
				content = element.textContent;
			engine.typeset([element]);
			const { status, reason, plan, error } = engine.inspect(element) ?? {};
			if (status === 'skipped') expect(reason).toBe('empty');
			else {
				expect(error, `第 ${i} 段 ${before}`).toBeLessThan(0.01);
				const widths = [...measure(element).values()];
				plan?.lines.forEach((line, row) => {
					expect(widths[row], `第 ${i} 段第 ${row} 行 ${before}`).toBeCloseTo(
						line.used + (line.hyphen?.outdent ?? line.outdent),
						1,
					);
				});
			}
			expect(element.textContent).toBe(content);
			engine.reset([element]);
			expect(element.outerHTML).toBe(before);
			element.remove();
		}
	});
	it('手动重排会重新读取内容；宽度为零的段落先不动', () => {
		const { engine } = setup();
		const element = paragraph('甲乙丙');
		engine.typeset([element]);
		element.textContent = story;
		engine.typeset([element]);
		expect(element.textContent).toBe(story);
		expect(lines(element).length).toBeGreaterThan(2);
		const hidden = paragraph(story, 0);
		engine.typeset([hidden]);
		expect(engine.inspect(hidden)).toEqual({ status: 'skipped', reason: 'narrow' });
		expect(hidden.querySelector('.pz-break')).toBeNull();
	});
	it('data-typeset 逐段指定排法', () => {
		const { engine } = setup();
		const element = paragraph();
		element.dataset.typeset = 'ragged';
		engine.typeset([element]);
		expect(engine.inspect(element)?.plan?.lines.every((line) => line.looseness === 0)).toBe(true);
	});
	it('行尾的空格单独包起来，落在行内元素里也找得到，换行标记仍在它后面', () => {
		const { engine } = setup();
		const words = 'The river keeps its own time and nobody has ever managed to hurry it along ';
		for (const html of [
			words.repeat(2),
			words.repeat(2).replaceAll(/(\w+) /gu, '<em>$1 </em>'),
			words.repeat(2).replaceAll(/ (\w+)/gu, '<em> $1</em>'),
			words.repeat(2).replaceAll(/(\w+) (\w+)/gu, '<b>$1</b> \n<i>$2</i>'),
		]) {
			const element = paragraph(html);
			engine.typeset([element]);
			const rows = lines(element);
			expect(rows.length).toBeGreaterThan(5);
			for (const row of rows.slice(0, -1)) expect(row).toMatch(/\s$/u);
			const gaps = [...element.querySelectorAll('.pz-gap')];
			expect(gaps).toHaveLength(rows.length - 1);
			for (const { textContent } of gaps) expect(textContent).toMatch(/^\s+$/u);
			engine.reset([element]);
			expect(element.innerHTML).toBe(html);
		}
	});
	it('动了字距的行写明合字特性，连字照样合着，不必重写', () => {
		const english =
			'The office officer filed the first affidavit and the final figures of the official brief before the offices closed for the evening.';
		// 字号取大，少算一份字距就看得出来。
		const { engine, styles } = setup({}, { size: 40, ligatures: ['ffi', 'fi'] }),
			element = paragraph(english, 520);
		const settings = (style: Record<string, string> = {}) => {
			styles.set(element, style);
			engine.typeset([element]);
			expect(engine.inspect(element)).toMatchObject({ status: 'set', rounds: 0 });
			const spaced = [...element.querySelectorAll<HTMLElement>('.pz-run')].filter(
				(run) => run.style.letterSpacing,
			);
			expect(spaced.length).toBeGreaterThan(2);
			return new Set(spaced.map((run) => run.style.fontFeatureSettings));
		};
		expect(settings()).toEqual(new Set(['"liga", "clig", "calt"']));
		// 页面后来关掉了连字。
		expect(settings({ fontVariantLigatures: 'none' })).toEqual(new Set(['']));
	});
	it('西文里收窄的引号自己一层，还原以后不留痕迹', () => {
		const { engine } = setup({}, { broad: true }),
			element = paragraph('They said “that will do” and didn’t look back at “nobody” again.', 150);
		const before = element.innerHTML;
		engine.typeset([element]);
		expect(engine.inspect(element)).toMatchObject({ status: 'set', rounds: 0 });
		const apart = [...element.querySelectorAll('.pz-run.pz-apart')];
		expect(apart.map((span) => span.textContent)).toEqual(['“', '”', '’', '“', '”']);
		engine.reset([element]);
		expect(element.innerHTML).toBe(before);
	});
	it('断词补的连字符不进入原文', () => {
		const { engine } = setup({ hyphenate: (word) => (word === 'typography' ? [2, 5, 7] : []) });
		const element = paragraph('a fine typography here', 60);
		engine.typeset([element]);
		expect(element.querySelector('.pz-hyphen')).toBeTruthy();
		expect(element.textContent).toBe('a fine typography here');
		expect(engine.inspect(element)?.error).toBeLessThan(1e-3);
	});
});

describe('按实际版面校正', () => {
	it('原文的换行和末行不必拉满，但实测越界要重排，不能靠没有换行标记蒙混过关', () => {
		for (const suffix of ['', '<br>江面']) {
			const { engine } = setup({}, { drift: (word) => (word === 'office' ? 3 : 0) });
			const element = paragraph(`甲office${suffix}`, 42);
			const original = element.outerHTML;
			engine.typeset([element]);
			const result = engine.inspect(element);
			expect(result).toMatchObject({ status: 'set', rounds: 1 });
			expect(result?.plan?.lines[0]?.break).toBe('wrap');
			expect(lines(element)[0]).toBe('甲');
			engine.reset([element]);
			expect(element.outerHTML).toBe(original);
		}
	});
	it('段尾生成的内容占最后一行的空间，无法量宽的内容交还给浏览器', () => {
		const fake = page(),
			element = paragraph('灯影江面', 40),
			{ style } = fake.layout;
		const engine = controller({}, fake.layout);
		let content = '"尾"';
		fake.layout.style = (node, name) =>
			node === element && name === '::after'
				? ({ ...style(element), display: 'inline', content } as CSSStyleDeclaration)
				: style(node, name);
		engine.typeset([element]);
		expect(engine.inspect(element)?.plan?.lines).toHaveLength(2);
		content = 'counter(note)';
		engine.typeset([element]);
		expect(engine.inspect(element)).toMatchObject({ status: 'skipped', reason: 'mismatch' });
		expect(element.innerHTML).toBe('灯影江面');
	});
	it('末字实测比预计宽时，连同段尾生成的文字一起校正', () => {
		const { engine, layout } = setup({}, { drift: (word) => (word === 'office' ? 3 : 0) }),
			element = paragraph('甲office', 52),
			{ style } = layout;
		layout.style = (node, name) =>
			node === element && name === '::after'
				? ({ ...style(element), display: 'inline', content: '"尾"' } as CSSStyleDeclaration)
				: style(node, name);
		engine.typeset([element]);
		expect(engine.inspect(element)).toMatchObject({ status: 'set', rounds: 1 });
		expect(lines(element)).toEqual(['甲', 'office']);
		engine.reset([element]);
		expect(element.innerHTML).toBe('甲office');
	});
	it('字宽和画布量的不一样时，复核一次就对齐，后面的段落不必再重写', () => {
		const { engine } = setup({}, { drift: (text) => (text === 'office' ? -2 : 0) });
		const [first, second] = [0, 1].map(() =>
			paragraph('去 office 的路上遇到一只橘猫，它跟了我大半条街。', 105),
		);
		if (!first || !second) throw new Error();
		engine.typeset([first]);
		expect(engine.inspect(first)).toMatchObject({ status: 'set', rounds: 1 });
		expect(engine.inspect(first)?.error).toBeLessThan(1e-3);
		engine.typeset([second]);
		expect(engine.inspect(second)).toMatchObject({ rounds: 0 });
	});
	it('段首放大的字照样对齐，量到的宽度不记到别处同一个字的头上', () => {
		const { engine } = setup({}, { drift: (text) => (text === 'office' ? -2 : 0) });
		const first = paragraph('去 office 的路上遇到一只橘猫，它跟了我大半条街。', 105),
			second = paragraph('它一路跟着我，去了邮局，又去了菜场，天黑才回去。', 105);
		first.dataset.firstLetter = '30';
		engine.typeset([first]);
		expect(engine.inspect(first)).toMatchObject({ status: 'set', rounds: 1 });
		expect(engine.inspect(first)?.error).toBeLessThan(1e-3);
		engine.typeset([second]);
		expect(engine.inspect(second)).toMatchObject({ status: 'set', rounds: 0 });
	});
	it('首字母大写的文字拆开来量不准，不拿来校正', () => {
		const fake = page({ drift: (text) => (text === 'office' ? -2 : 0) }),
			element = paragraph('去 office 的路上遇到一只橘猫，它跟了我大半条街。');
		fake.styles.set(element, { textTransform: 'capitalize' });
		fake.layout.textWidths = (spans) => spans.map(() => 1);
		const engine = controller({}, fake.layout);
		engine.typeset([element]);
		expect(engine.inspect(element)?.error).toBeLessThan(0.2);
		expect(lines(element)).toHaveLength(3);
	});
	it('不是字宽造成的误差按行补偿', () => {
		const fake = page();
		const { lineEnd } = fake.layout;
		fake.layout.lineEnd = (marker) => lineEnd(marker) + 0.5;
		const engine = controller({}, fake.layout),
			element = paragraph();
		engine.typeset([element]);
		expect(engine.inspect(element)?.error).toBeLessThan(0.2);
		expect(element.textContent).toBe(story);
	});
	it('写进页面才变宽的字撑得一行放不下时，换个地方断', () => {
		for (let width = 80; width < 200; width += 3) {
			const fake = page();
			const { lineEnd } = fake.layout;
			const element = paragraph(
				'编号（乙），见丙；丁说：“戊己。”庚辛（壬），癸。'.repeat(3),
				width,
			);
			fake.layout.lineEnd = (marker) => {
				const row = [...element.querySelectorAll('.pz-break')].indexOf(marker as HTMLElement);
				return lineEnd(marker) + (lines(element)[row]?.includes('乙') ? 3 : 0);
			};
			const engine = controller({}, fake.layout);
			engine.typeset([element]);
			const { plan, error } = engine.inspect(element) ?? {};
			expect(error, `行宽 ${width}`).toBeLessThan(0.2);
			for (const { overflow, used } of plan?.lines ?? []) {
				expect(overflow, `行宽 ${width}`).toBe(0);
				expect(used).toBeLessThan(width + 0.1);
			}
		}
	});
	it('稍短就保持接管并如实报告，反复越界或差得离谱就还原', () => {
		for (const [step, status] of [
			[-0.12, 'set'],
			[0.12, 'skipped'],
			[7, 'skipped'],
		] as const) {
			const fake = page();
			const { lineEnd } = fake.layout;
			let jitter = 0;
			fake.layout.lineEnd = (marker) => lineEnd(marker) + step * jitter++;
			const engine = controller({}, fake.layout),
				element = paragraph(),
				original = element.outerHTML;
			engine.typeset([element]);
			const result = engine.inspect(element);
			expect(result?.status).toBe(status);
			if (status === 'set') expect(result?.error).toBeGreaterThan(0.2);
			else {
				expect(result?.reason).toBe('mismatch');
				expect(element.outerHTML).toBe(original);
			}
		}
	});
	it.each(['center', 'right'])('text-align: %s 的段落保持原来的对齐，不拉齐两端', (textAlign) => {
		const { engine, styles } = setup(),
			element = paragraph();
		styles.set(element, { textAlign });
		engine.typeset([element]);
		const result = engine.inspect(element);
		expect(result).toMatchObject({ status: 'set', rounds: 0 });
		expect(result?.plan?.lines.some(({ used }) => used < 100)).toBe(true);
	});
});

describe('浮动旁边', () => {
	/** 除末行外，各行从哪里到哪里。 */
	const spans =
		(engine: Typesetter, measure: (element: Element) => Map<unknown, number>) =>
		(element: Element) => {
			const { plan } = engine.inspect(element as HTMLElement) ?? {};
			return [...measure(element).values()]
				.slice(0, -1)
				.map((end, i) => [end - (plan?.lines[i]?.used ?? 0), end].map((x) => Math.round(x) + 0));
		};
	it.each([
		['left', [35, 165]],
		['right', [0, 130]],
	])('段首的浮动靠 %s，旁边的行让开它，下面的行恢复整宽', (side, beside) => {
		const { engine, styles, measure } = setup(),
			element = paragraph(`<b data-width="35" data-lines="2">首</b>${story}`, 165),
			before = element.outerHTML;
		styles.set(element.querySelector('b') as Element, { cssFloat: side });
		engine.typeset([element]);
		expect(engine.inspect(element)).toMatchObject({ status: 'set', rounds: 0 });
		expect(spans(engine, measure)(element)).toEqual([beside, beside, [0, 165]]);
		engine.reset([element]);
		expect(element.outerHTML).toBe(before);
	});
	it('段首由样式生成的编号占着第一行开头，其余各行照旧', () => {
		const { engine, layout, measure } = setup();
		const list = [0, 1, 2].map(() => {
			const element = paragraph(`${story}<a data-after="外">灯</a>${story}`, 165);
			element.dataset.before = '一、';
			return element;
		});
		const { probe } = layout,
			probed: number[] = [];
		layout.probe = (items) => {
			if (items.length) probed.push(items.length);
			return probe(items);
		};
		engine.typeset(list);
		for (const element of list) {
			expect(engine.inspect(element)).toMatchObject({ status: 'set', rounds: 0 });
			const [first, ...rest] = spans(engine, measure)(element);
			expect(first).toEqual([20, 165]);
			expect(rest.every(([start, end]) => start === 0 && end === 165)).toBe(true);
		}
		// 编号互不影响，三段一起量，不必一段一段来。
		expect(probed).toEqual([3, 3]);
	});
	it('某一行更高时，浮动旁边少一行，按实际行高重排', () => {
		const { engine, styles, measure } = setup(),
			element = paragraph(
				`<b data-width="35" data-lines="3">首</b><i data-tall="45">傍</i>${story}${story}`,
				165,
			);
		styles.set(element.querySelector('b') as Element, { cssFloat: 'left' });
		engine.typeset([element]);
		expect(engine.inspect(element)).toMatchObject({ status: 'set', rounds: 1 });
		expect(spans(engine, measure)(element).map(([start]) => start)).toEqual([35, 35, 0, 0, 0]);
	});
	it('前面兄弟里的浮动一样让开', () => {
		const { engine, floats, measure } = setup();
		const list = [story, story.slice(0, 26), story].map((text) => paragraph(text, 165));
		floats.push({ side: 'right', width: 60, top: 0, bottom: 130 });
		engine.typeset(list);
		const [first, second, third] = list.map(spans(engine, measure));
		expect(first?.every(([start, end]) => start === 0 && end === 105)).toBe(true);
		expect(second?.[0]).toEqual([0, 105]);
		expect(third?.every(([, end]) => end === 165)).toBe(true);
		expect(list.every((element) => engine.inspect(element)?.status === 'set')).toBe(true);
	});
	it.each([
		// 整词不拆，比浏览器自己排的多一行，后一段退到浮动下面。
		['变长', Array(4).fill('watercolour').join(' '), [3, 4], [0, 165]],
		// 标点能挤，比浏览器自己排的少一行，后一段挪到浮动旁边。
		['变短', Array(9).fill('水，灯').join('，'), [4, 3], [0, 105]],
	])('段落按先后排，前一段%s，后一段跟着改', (_, text, [native, set], span) => {
		const { engine, floats, layout, measure } = setup();
		const first = paragraph(text, 165),
			second = paragraph(story, 165);
		floats.push({ side: 'right', width: 60, top: 0, bottom: 70 });
		expect(layout.box(first).height).toBe((native ?? 0) * 20);
		engine.typeset([second, first]);
		expect(layout.box(first).height).toBe((set ?? 0) * 20);
		expect(engine.inspect(first)?.status).toBe('set');
		expect(spans(engine, measure)(second)).toEqual([span, [0, 165]]);
	});
	it('前面的段落还没排好时，后面的对不上不算数，轮到它再排', () => {
		const { engine, floats, layout, styles, measure } = setup();
		const first = paragraph(story.slice(0, 26), 165),
			second = paragraph(story, 165);
		engine.typeset([first, second]);
		// 过期时第一段多折一行，看着第二段已经在浮动下面。
		first.dataset.lag = '1';
		floats.push({ side: 'left', width: 60, top: 0, bottom: 70 });
		for (const element of [first, second]) styles.set(element, { width: '175px' });
		engine.typeset([first, second]);
		expect(layout.box(first).height).toBe(60);
		expect(engine.inspect(second)?.status).toBe('set');
		expect(spans(engine, measure)(second)[0]).toEqual([60, 175]);
	});
	it('旁边窄得放不下字，或者怎么排都对不上，就保持浏览器原来的排法', () => {
		const { engine, floats, layout } = setup(),
			element = paragraph(story, 165),
			before = element.outerHTML;
		floats.push({ side: 'left', width: 165, top: 0, bottom: 40 });
		engine.typeset([element]);
		expect(engine.inspect(element)).toEqual({ status: 'skipped', reason: 'float' });
		// 剩下的地方放得下字，放不下这张图。
		floats.splice(0, 1, { side: 'left', width: 120, top: 0, bottom: 40 });
		const wide = paragraph(`<img width="60">${story}`, 165);
		engine.typeset([element, wide]);
		expect(engine.inspect(element)?.status).toBe('set');
		expect(engine.inspect(wide)?.status).toBe('set');
		element.remove();
		engine.typeset([wide]);
		expect(engine.inspect(wide)).toEqual({ status: 'skipped', reason: 'float' });
		wide.replaceWith(element);
		floats.splice(0, 1, { side: 'left', width: 50, top: 0, bottom: 40 });
		const { probe } = layout;
		let shift = 0;
		layout.probe = (items) => {
			shift += 3;
			return probe(items).map((rows) => rows.map((row) => ({ ...row, right: row.right - shift })));
		};
		// 每一行都比空行高一点，就得反复复核。
		layout.tops = (items) => items.map(({ ends }) => [0, ...ends].map((_, i) => i * 21));
		element.innerHTML = `<i data-tall="21">${story}</i>`;
		engine.typeset([element]);
		expect(engine.inspect(element)).toEqual({ status: 'skipped', reason: 'float' });
		element.innerHTML = story;
		expect(element.outerHTML).toBe(before);
	});
});

describe('选区', () => {
	it('暂时交回浏览器时保留正在选择的节点，选区离开才还原', () => {
		const { engine } = setup(),
			item = paragraph();
		const original = item.firstChild,
			html = item.outerHTML;
		engine.typeset([item]);
		const run = item.querySelector('.pz-run');
		select(item);
		engine.suspend([item]);
		expect(engine.inspect(item)?.status).toBe('waiting');
		expect(item.dataset.pz).toBe('stale');
		expect(item.querySelector('.pz-run')).toBe(run);
		select();
		expect(item.outerHTML).toBe(html);
		expect(item.firstChild).toBe(original);
		expect(engine.inspect(item)).toBeUndefined();
	});
	it('选着文字的段落等选区离开再排，中途撤销就不排了', () => {
		const { engine } = setup();
		const [first, second] = [paragraph(), paragraph()];
		// happy-dom 的 containsNode 把选区外的节点也算进来。
		vi.spyOn(Selection.prototype, 'containsNode').mockReturnValue(false);
		select(first);
		engine.typeset([first, second]);
		expect(engine.inspect(first)).toEqual({ status: 'waiting' });
		expect(engine.inspect(second)?.status).toBe('set');
		select();
		expect(engine.inspect(first)?.status).toBe('set');
		select(second);
		engine.typeset([second]);
		engine.reset([second]);
		select();
		expect(engine.inspect(second)).toBeUndefined();
	});
});

/** 替换掉观察器与调度，按需触发。 */
function observers() {
	type Callback = (entries: unknown[]) => void;
	const callbacks: Record<string, Callback> = {};
	const lists = { intersection: new Set<Element>(), resize: new Set<Element>() };
	const stub = (name: keyof typeof lists) =>
		class {
			constructor(callback: Callback) {
				callbacks[name] = callback;
			}
			observe(element: Element) {
				lists[name].add(element);
			}
			unobserve(element: Element) {
				lists[name].delete(element);
			}
			disconnect() {
				lists[name].clear();
			}
		};
	vi.stubGlobal('IntersectionObserver', stub('intersection'));
	vi.stubGlobal('ResizeObserver', stub('resize'));
	const frames: (() => void)[] = [],
		idles: (() => void)[] = [];
	const cancelled = new Set<number>();
	let count = 0;
	vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
		const id = ++count;
		frames.push(() => {
			if (!cancelled.has(id)) run();
		});
		return id;
	});
	vi.stubGlobal('cancelAnimationFrame', (id: number) => cancelled.add(id));
	window.requestIdleCallback = ((run: (deadline: IdleDeadline) => void) =>
		idles.push(() => run({ didTimeout: true, timeRemaining: () => 10 }))) as never;
	window.cancelIdleCallback = () => undefined;
	const fonts = Object.assign(new EventTarget(), {
		faces: [] as { family: string; status: string; unicodeRange: string }[],
		status: 'loaded',
		ready: Promise.resolve(),
		*[Symbol.iterator]() {
			yield* this.faces;
		},
	});
	Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
	const drain = (queue: (() => void)[]) => {
		while (queue.length) queue.shift()?.();
	};
	return {
		get observed() {
			return new Set([...lists.intersection, ...lists.resize]);
		},
		/** 正看着大小的那些。 */
		sized: lists.resize,
		frame: () => drain(frames),
		idle: () => drain(idles),
		show: (target: Element, isIntersecting = true) =>
			callbacks.intersection?.([{ target, isIntersecting }]),
		width: (element: HTMLElement, width: number) => {
			element.dataset.width = String(width);
			callbacks.resize?.([{ target: element, contentRect: { width } }]);
		},
		size: (target: Element, width: number, height: number) =>
			callbacks.resize?.([{ target, contentRect: { width, height } }]),
		/** 几处的大小合在一次通知里报。 */
		sizes: (...list: readonly [element: HTMLElement, width: number, height?: number][]) => {
			for (const [element, width] of list) element.dataset.width = String(width);
			callbacks.resize?.(
				list.map(([target, width, height]) => ({ target, contentRect: { width, height } })),
			);
		},
		/** 到了一个字体，unicodeRange 是它管哪些字。不给字体就只是又通知一遍。 */
		load(family?: string, unicodeRange = 'U+0-10FFFF') {
			if (family) fonts.faces.push({ family, status: 'loaded', unicodeRange });
			fonts.dispatchEvent(new Event('loadingdone'));
		},
		/** 像 Safari 那样，字体到了不发通知，只兑现 ready。先调用一次开始加载，返回的函数让它到齐。 */
		silent(family: string) {
			const face = { family, status: 'loading', unicodeRange: 'U+0-10FFFF' };
			fonts.faces.push(face);
			fonts.status = 'loading';
			let done = () => {};
			fonts.ready = new Promise((resolve) => {
				done = resolve;
			});
			return async () => {
				face.status = fonts.status = 'loaded';
				done();
				await fonts.ready;
			};
		},
	};
}
const mutated = () => new Promise((resolve) => setTimeout(resolve));
const place = (element: Element, top = 100) =>
	vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 105, 60));

describe('页面自己改动内容', () => {
	const other = '远处的货船鸣了一声笛，江面上起了一层薄雾，对岸的山看不清了。';
	/** 两个相邻的文字节点，框架各握着一个。 */
	function mixed(first = story, second = other) {
		const element = paragraph('');
		const [a, b] = [document.createTextNode(first), document.createTextNode(second)];
		element.append(a, b);
		return { element, a, b };
	}
	const clean = (element: Element) =>
		!element.querySelector('.pz-run,.pz-break') && !element.classList.contains('pz-set');

	it('没人动过就逐字节还原，文字节点还是原来那几个', () => {
		const { engine } = setup(),
			{ element, a, b } = mixed();
		engine.typeset([element]);
		expect(element.querySelector('.pz-run')).toBeTruthy();
		expect(a.parentNode).toBe(element);
		expect(b.parentNode).toBe(element);
		engine.reset([element]);
		expect([...element.childNodes]).toEqual([a, b]);
		expect([a.data, b.data]).toEqual([story, other]);
	});
	it.each(['新的一句话，很短。', other.repeat(3), ''])('框架改写一个文字节点：%s', (value) => {
		const { engine } = setup(),
			{ element, a, b } = mixed();
		engine.typeset([element]);
		b.data = value;
		engine.typeset([element]);
		expect(engine.inspect(element)?.status).toBe('set');
		expect(element.textContent).toBe(story + value);
		a.data = value;
		engine.reset([element]);
		expect([...element.childNodes]).toEqual([a, b]);
		expect(element.textContent).toBe(value + value);
	});
	it('框架删掉文字节点、在它前面插入别的，都不抛错，重排以后不留旧字', () => {
		const { engine } = setup(),
			{ element, a, b } = mixed();
		engine.typeset([element]);
		const added = document.createElement('b');
		added.textContent = '新来的';
		element.insertBefore(added, b);
		element.removeChild(a);
		engine.typeset([element]);
		expect(element.textContent).toBe(`新来的${other}`);
		engine.reset([element]);
		expect([...element.childNodes]).toEqual([added, b]);
	});
	it('框架把文字节点挪到别处，整段文字跟着走', () => {
		const { engine } = setup(),
			{ element, a, b } = mixed();
		engine.typeset([element]);
		element.insertBefore(b, a);
		engine.reset([element]);
		expect([...element.childNodes]).toEqual([b, a]);
		expect(element.textContent).toBe(other + story);
	});
	it('整段换成新的内容', () => {
		const { engine } = setup(),
			element = paragraph();
		engine.typeset([element]);
		element.textContent = other;
		engine.typeset([element]);
		expect(element.textContent).toBe(other);
		engine.reset([element]);
		expect(element.innerHTML).toBe(other);
	});
	it('脚本合并过文字节点，文字一个不少', () => {
		const { engine } = setup(),
			{ element } = mixed();
		engine.typeset([element]);
		// 照规范的 normalize()：先去掉空节点，再把相邻的并进前一个。
		const all = document.createTreeWalker(element, NodeFilter.SHOW_TEXT),
			texts: Text[] = [];
		while (all.nextNode()) texts.push(all.currentNode as Text);
		for (const text of texts) if (!text.length) text.remove();
		for (const text of texts) {
			const before = text.previousSibling;
			if (!(before instanceof Text)) continue;
			before.appendData(text.data);
			text.remove();
		}
		engine.reset([element]);
		expect(element.textContent).toBe(story + other);
		expect(clean(element)).toBe(true);
	});
	it('翻译插件换掉的、别的脚本就地改过的都留着', () => {
		const { engine } = setup(),
			{ element } = mixed();
		engine.typeset([element]);
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT),
			pieces: Text[] = [];
		while (walker.nextNode())
			if ((walker.currentNode as Text).data) pieces.push(walker.currentNode as Text);
		expect(pieces.length).toBeGreaterThan(5);
		const wanted = pieces.map((piece, i) => {
			if (i % 3 === 0) return piece.data;
			if (i % 3 === 1) {
				piece.data = `〔${piece.data}〕`;
				return piece.data;
			}
			const font = document.createElement('font');
			font.textContent = `译文${i}`;
			piece.replaceWith(font);
			return font.textContent;
		});
		engine.reset([element]);
		expect(element.textContent).toBe(wanted.join(''));
		expect(clean(element)).toBe(true);
	});
	it('正在编辑的段落等光标离开再排，打的字都在', () => {
		const { engine } = setup(),
			{ element } = mixed();
		engine.typeset([element]);
		Object.defineProperty(element, 'isContentEditable', { value: true });
		const piece = element.querySelector('.pz-run')?.firstChild as Text;
		document.getSelection()?.collapse(piece, 1);
		piece.insertData(1, '新');
		const text = element.textContent;
		engine.typeset([element]);
		expect(engine.inspect(element)?.status).toBe('waiting');
		expect(piece.isConnected).toBe(true);
		select();
		expect(engine.inspect(element)?.status).toBe('set');
		expect(element.textContent).toBe(text);
		// 删到只剩后半截，原节点也一起没了。
		element.firstChild?.remove();
		element.querySelector('.pz-run')?.remove();
		const rest = element.textContent;
		engine.reset([element]);
		expect(element.textContent).toBe(rest);
	});
	it('克隆的、存成 HTML 的先清干净再排，和原来那段一样', () => {
		const { engine } = setup(),
			element = paragraph(`甲<em>${story}</em>乙`),
			before = element.outerHTML;
		engine.typeset([element]);
		const copy = element.cloneNode(true) as HTMLElement;
		const holder = document.createElement('div');
		holder.innerHTML = element.outerHTML;
		const saved = holder.firstElementChild as HTMLElement;
		document.body.append(copy, holder);
		engine.typeset([copy, saved]);
		for (const item of [copy, saved]) {
			expect(lines(item)).toEqual(lines(element));
			engine.reset([item]);
			expect(item.outerHTML).toBe(before);
			expect(item.querySelector('em')?.childNodes).toHaveLength(1);
		}
	});
	it('外层元素也在选择范围里时，不去动里面已经排好的段落', () => {
		const { engine } = setup(),
			item = document.createElement('li'),
			element = paragraph();
		item.dataset.width = '105';
		document.body.append(item);
		item.append(element);
		engine.typeset([element]);
		const count = element.querySelectorAll('.pz-break').length;
		engine.typeset([item]);
		expect(engine.inspect(item)?.reason).toBe('block-child');
		expect(element.querySelectorAll('.pz-break')).toHaveLength(count);
	});
	it('别的排版器接管着的段落不去动', () => {
		const { engine } = setup(),
			second = setup().engine,
			element = paragraph();
		engine.typeset([element]);
		const html = element.innerHTML;
		second.typeset([element]);
		expect(second.inspect(element)?.reason).toBe('taken');
		expect(element.innerHTML).toBe(html);
		engine.reset([element]);
		second.typeset([element]);
		expect(second.inspect(element)?.status).toBe('set');
	});
	it('样式表没有加载时说清楚', () => {
		const { engine, layout } = setup({}, { unstyled: true }),
			element = paragraph();
		const { lineEnd } = layout;
		layout.lineEnd = (marker) => lineEnd(marker) + 30;
		engine.typeset([element]);
		expect(engine.inspect(element)).toMatchObject({ status: 'skipped', reason: 'stylesheet' });
		const short = paragraph('一句。'),
			original = short.outerHTML;
		engine.typeset([short]);
		expect(engine.inspect(short)).toEqual({ status: 'skipped', reason: 'stylesheet' });
		expect(short.outerHTML).toBe(original);
	});
	it('比整栏还宽的图片、不换行的单词都留给浏览器，不写入溢出的行', () => {
		const { engine, styles } = setup({ hyphenate: () => [4] });
		for (const value of ['甲<img width="140">乙', '<span>typography</span>']) {
			const item = paragraph(value, 35),
				original = item.outerHTML;
			const inner = item.querySelector('span');
			if (inner) styles.set(inner, { whiteSpace: 'nowrap' });
			engine.typeset([item]);
			expect(engine.inspect(item)).toEqual({ status: 'skipped', reason: 'narrow' });
			expect(item.outerHTML).toBe(original);
		}
	});
	it('量不到字宽或行尾时不写入失准的断行', () => {
		for (const issue of [{ measurable: false }, { lineEnd: () => Number.NaN }]) {
			const { layout } = page(),
				engine = controller({}, { ...layout, ...issue });
			const item = paragraph(),
				before = item.outerHTML;
			engine.typeset([item]);
			expect(engine.inspect(item)).toEqual({ status: 'skipped', reason: 'mismatch' });
			expect(item.outerHTML).toBe(before);
		}
	});
	it('单个字、首字或行内图片量坏，只跳过当段，不吞掉调用方的错误', () => {
		const { layout } = page();
		const invalid = {
			...layout,
			atomWidth: () => Number.NaN,
			font: (key: Parameters<typeof layout.font>[0]) => {
				const face = layout.font(key);
				return {
					...face,
					measure: (text: string, size: number) =>
						text.includes('坏') ? Number.NaN : face.measure(text, size),
				};
			},
		};
		const engine = controller({}, invalid),
			failing = ['坏字', '好坏', '文字<img width="18">'].map((text) => paragraph(text)),
			before = failing.map((element) => element.outerHTML),
			healthy = paragraph();
		engine.typeset([...failing, healthy]);
		for (const item of failing)
			expect(engine.inspect(item)).toEqual({ status: 'skipped', reason: 'mismatch' });
		expect(failing.map((element) => element.outerHTML)).toEqual(before);
		expect(engine.inspect(healthy)?.status).toBe('set');
		const wrong = controller({ parameters: { line: -1 } }, invalid);
		expect(() => wrong.typeset([paragraph()])).toThrow(RangeError);
	});
	it('页面原来的同名属性和元素保留，撤销时仍是原节点', () => {
		const { engine } = setup();
		const item = paragraph('一<span class="pz-run">处</span>原文');
		item.dataset.pz = 'article';
		const before = item.outerHTML,
			child = item.querySelector('span');
		engine.typeset([item]);
		expect(engine.inspect(item)?.status).toBe('set');
		engine.reset([item]);
		expect(item.querySelector('span')).toBe(child);
		expect(item.outerHTML).toBe(before);
	});
	it('接管页面时也能传入自己的词界，重排同一段不重复分词', () => {
		const segment = vi.fn((value: string) =>
			new Intl.Segmenter('zh', { granularity: 'word' }).segment(value),
		);
		const { engine } = setup({ words: { segment } });
		const item = paragraph();
		engine.typeset([item]);
		item.dataset.width = '125';
		engine.typeset([item]);
		expect(segment).toHaveBeenCalledExactlyOnceWith(story);
	});
	it('临时交回后还原原文与节点，重用分词，改字后重新准备', () => {
		const segment = vi.fn((value: string) =>
			new Intl.Segmenter('zh', { granularity: 'word' }).segment(value),
		);
		const { engine } = setup({ words: { segment } });
		const item = paragraph('河边的<em>一盏灯</em>照亮了晚归的行人。');
		item.dataset.pz = 'original';
		const html = item.outerHTML,
			nodes = [...item.childNodes],
			child = item.querySelector('em')?.firstChild;
		engine.typeset([item]);
		expect(engine.inspect(item)?.status).toBe('set');
		engine.suspend([item, item]);
		expect(item.outerHTML).toBe(html);
		for (const [i, node] of nodes.entries()) expect(item.childNodes[i]).toBe(node);
		expect(item.querySelector('em')?.firstChild).toBe(child);
		expect(engine.inspect(item)).toBeUndefined();
		item.dataset.width = '130';
		engine.typeset([item]);
		expect(segment).toHaveBeenCalledTimes(1);
		engine.suspend([item]);
		item.textContent = story;
		engine.typeset([item]);
		expect(segment).toHaveBeenCalledTimes(2);
		engine.reset([item]);
		expect(item.innerHTML).toBe(story);
	});
	it('页面入口把作者提供的词组交给断行器', () => {
		const { engine } = setup({ terms: ['离线地图'], words: null });
		const item = paragraph('打开文件，新建一个离线地图，再保存。', 95);
		engine.typeset([item]);
		expect(lines(item)[0]).toBe('打开文件，新建一个');
		engine.reset([item]);
	});

	it('跟踪着的段落换了文字，当场重排', async () => {
		const events = observers(),
			{ engine } = setup();
		const { element, b } = mixed('短。', ''),
			empty = paragraph('');
		for (const item of [element, empty]) place(item);
		const stop = engine.watch(document, 'p');
		expect(lines(element)).toHaveLength(1);
		element.textContent = story;
		await mutated();
		expect(lines(element).length).toBeGreaterThan(3);
		empty.append(b);
		b.data = other;
		await mutated();
		expect(engine.inspect(empty)?.status).toBe('set');
		// 同一帧里再改，等下一帧排。
		b.data = '一';
		await mutated();
		expect(empty.innerHTML).toBe('一');
		expect(empty.dataset.pz).toBeUndefined();
		events.frame();
		expect(empty.textContent).toBe('一');
		stop();
		expect(element.innerHTML).toBe(story);
		expect(empty.innerHTML).toBe('一');
	});
	it('别的脚本见到改动就再改，也不会没完没了', async () => {
		observers();
		const { engine } = setup(),
			element = paragraph();
		place(element);
		const stop = engine.watch(document, 'p');
		let count = 0;
		const rival = new MutationObserver((records) => {
			const added = records.flatMap(({ addedNodes }) => [...addedNodes]);
			if (!added.some((node) => node instanceof Element && node.matches('.pz-break'))) return;
			if (count++ < 100) element.append('啊');
		});
		rival.observe(element, { childList: true });
		element.append('开');
		await mutated();
		expect(count).toBeGreaterThan(0);
		expect(count).toBeLessThan(3);
		rival.disconnect();
		stop();
		expect(element.innerHTML).toBe(`${story}开${'啊'.repeat(count)}`);
	});
	it('整块正文移进侧栏就还原，移回来重新接管', async () => {
		observers();
		const { engine } = setup(),
			element = paragraph();
		const main = document.createElement('main'),
			aside = document.createElement('aside'),
			box = document.createElement('section');
		document.body.append(main, aside);
		box.append(element);
		main.append(box);
		place(element);
		const stop = engine.watch(document, 'main p');
		expect(engine.inspect(element)?.status).toBe('set');
		aside.append(box);
		await mutated();
		expect(engine.inspect(element)).toBeUndefined();
		expect(element.innerHTML).toBe(story);
		main.append(box);
		await mutated();
		expect(engine.inspect(element)?.status).toBe('set');
		stop();
		expect(element.innerHTML).toBe(story);
	});
	it('两处跟踪的范围重叠，停掉一处，另一处照旧', () => {
		observers();
		const { engine } = setup(),
			element = paragraph();
		place(element);
		const all = engine.watch(document, 'p'),
			stop = engine.watch(document.body, 'body > p');
		stop();
		expect(engine.inspect(element)?.status).toBe('set');
		all();
		expect(element.innerHTML).toBe(story);
	});
	it('别的窗口的文档当场说清楚，不留下半截的监听', () => {
		const events = observers(),
			{ engine } = setup();
		const foreign = document.implementation.createHTMLDocument();
		foreign.body.innerHTML = `<p>${story}</p>`;
		expect(() => engine.watch(foreign, 'p')).toThrow('当前窗口');
		expect(events.observed.size).toBe(0);
	});
});

describe('跟踪', () => {
	it('首屏附近当场排好，远处的等空闲，停止后全部还原', () => {
		const events = observers(),
			{ engine } = setup();
		const near = paragraph(),
			far = Array.from({ length: 30 }, () => paragraph());
		place(near, 100);
		for (const element of far) place(element, 9000);
		const stop = engine.watch(document, 'p');
		expect(near.dataset.pz).toBeTruthy();
		expect(far.some((element) => element.dataset.pz)).toBe(false);
		for (const element of far) events.show(element, false);
		events.idle();
		expect(far.every((element) => element.dataset.pz)).toBe(true);
		stop();
		expect(near.outerHTML).toBe(`<p data-width="105">${story}</p>`);
		expect(events.observed.size).toBe(0);
		expect(document.head.children).toHaveLength(0);
	});
	it('远处的不干等进入视口的通知，一批排多少看上一批花了多久', () => {
		const events = observers(),
			{ engine } = setup();
		const batches = (cost: number) => {
			const list = Array.from({ length: 200 }, () => paragraph());
			for (const element of list) place(element, 9000);
			let now = 0,
				count = 0;
			vi.spyOn(performance, 'now').mockImplementation(() => (now += cost));
			const wait = window.requestIdleCallback;
			window.requestIdleCallback = (run) => {
				count++;
				return wait(run);
			};
			const stop = engine.watch(document, 'p');
			events.idle();
			expect(list.every(({ dataset }) => dataset.pz === 'set')).toBe(true);
			stop();
			document.body.replaceChildren();
			return count;
		};
		const quick = batches(1),
			slow = batches(100);
		expect(quick).toBeLessThan(15);
		expect(slow).toBeGreaterThan(quick * 4);
	});
	it('动画一直占着每一帧时，远处的等够时限照样排', () => {
		observers();
		const { engine } = setup();
		const far = Array.from({ length: 30 }, () => paragraph());
		for (const element of far) place(element, 9000);
		let now = 1000,
			asked: (() => void) | undefined;
		vi.spyOn(performance, 'now').mockImplementation(() => now);
		// 240 Hz 的屏幕，一帧四毫秒，画完只剩三毫秒。
		window.requestIdleCallback = ((run: IdleRequestCallback, { timeout }: { timeout: number }) => {
			asked = () => run({ didTimeout: timeout <= 4, timeRemaining: () => 3 });
		}) as never;
		const stop = engine.watch(document, 'p');
		while (asked && now < 4000) {
			const run = asked;
			asked = undefined;
			now += 4;
			run();
		}
		expect(far.every(({ dataset }) => dataset.pz === 'set')).toBe(true);
		stop();
	});
	it('后来加进来的段落不等下一帧，当场排好', async () => {
		const events = observers(),
			{ engine } = setup();
		const stop = engine.watch(document, 'p');
		const [late, hidden] = [paragraph(), paragraph()];
		place(late, 100);
		await mutated();
		expect(late.dataset.pz).toBeTruthy();
		// 还没有大小的等看得见再说。
		expect(hidden.dataset.pz).toBeUndefined();
		events.show(hidden);
		events.frame();
		expect(hidden.dataset.pz).toBeTruthy();
		stop();
	});
	it('换宽后先排近处；没轮到的段落先交还给浏览器', () => {
		const events = observers(),
			{ engine } = setup();
		const [near, far] = [paragraph(), paragraph()];
		place(near, 100);
		place(far, 100);
		const stop = engine.watch(document, 'p');
		events.show(near);
		events.show(far, false);
		events.width(near, 105);
		events.frame();
		const marks = () => [near, far].map((element) => element.dataset.pz);
		expect(marks()).toEqual(['set', 'set']);
		events.width(near, 84);
		events.width(far, 84);
		expect(marks()).toEqual([undefined, undefined]);
		expect([near, far].map((e) => e.innerHTML)).toEqual([story, story]);
		expect(engine.inspect(far)).toBeUndefined();
		events.frame();
		expect(marks()).toEqual(['set', undefined]);
		events.idle();
		expect(marks()).toEqual(['set', 'set']);
		expect(engine.inspect(near)?.plan?.lines[0]?.available).toBe(84);
		stop();
	});
	it('宽度带小数时，首次尺寸通知和计算样式差一丝不算换宽', () => {
		const events = observers(),
			{ engine } = setup();
		const element = paragraph(story, 105.312);
		place(element, 100);
		const stop = engine.watch(document, 'p');
		events.width(element, 105.3125);
		expect(element.dataset.pz).toBe('set');
		events.width(element, 105.4);
		expect(element.dataset.pz).toBeUndefined();
		expect(element.innerHTML).toBe(story);
		stop();
	});
	it('收起来再展开不重排；第一次有大小的段落只排它自己', () => {
		const events = observers(),
			{ engine } = setup();
		const [shown, hidden] = [paragraph(), paragraph(story, 0)];
		place(shown, 100);
		const stop = engine.watch(document, 'p');
		events.show(shown);
		events.show(hidden, false);
		events.frame();
		events.idle();
		expect(engine.inspect(hidden)?.reason).toBe('narrow');
		const { plan } = engine.inspect(shown) ?? {};
		events.size(shown, 0, 0);
		events.width(shown, 105);
		events.width(hidden, 105);
		events.frame();
		events.idle();
		expect(engine.inspect(shown)?.plan).toBe(plan);
		expect(hidden.dataset.pz).toBe('set');
		stop();
	});
	it('重排带首字下沉的段落时，先撤掉旧的一版再量首字旁边的行', () => {
		const events = observers(),
			{ engine, styles, layout } = setup(),
			element = paragraph(`<b data-width="35" data-lines="2">首</b>${story}`);
		styles.set(element.querySelector('b') as Element, { cssFloat: 'left' });
		const { probe } = layout,
			dirty: boolean[] = [];
		layout.probe = (items) => {
			if (items.length) dirty.push('bt' in element.dataset);
			return probe(items);
		};
		place(element, 165);
		const stop = engine.watch(document, 'p');
		events.show(element);
		events.frame();
		events.width(element, 145);
		events.frame();
		expect(dirty).toEqual([false, false]);
		expect(engine.inspect(element)?.status).toBe('set');
		stop();
	});
	it('段内的图片、公式换了大小，或者字号变了，当场重排', () => {
		const events = observers(),
			{ engine, styles, layout } = setup();
		const element = paragraph(`${story}<img width="0">${story}`),
			image = element.querySelector('img') as HTMLImageElement;
		place(element, 100);
		const stop = engine.watch(document, 'p');
		const check = (change: () => void) => {
			const before = engine.inspect(element)?.plan;
			change();
			const { plan, error, status } = engine.inspect(element) ?? {};
			expect(status).toBe('set');
			expect(plan).not.toBe(before);
			expect(error).toBeLessThan(0.2);
			return plan;
		};
		const loaded = (type: string) => image.dispatchEvent(new Event(type));
		const { plan } = engine.inspect(element) ?? {};
		loaded('load');
		expect(engine.inspect(element)?.plan).toBe(plan);
		image.width = 40;
		check(() => loaded('load'));
		image.width = 16;
		check(() => loaded('error'));
		image.width = 30;
		check(() => events.load('Formula'));
		// 通知又来一遍，没有新到的字体就不必再量。
		const atomWidth = vi.spyOn(layout, 'atomWidth');
		events.load();
		expect(atomWidth).not.toHaveBeenCalled();
		const count = check(() => {
			styles.set(element, { fontSize: '12px' });
			events.size(element, 105, 500);
		})?.lines.length;
		expect(count).toBeGreaterThan(plan?.lines.length ?? 0);
		stop();
	});
	it('浮动的图片载入、加进来、拿走，或者上面的内容变高，旁边的段落都跟着重排', async () => {
		const events = observers(),
			{ engine, floats, measure, styles } = setup();
		const figure = document.createElement('figure');
		figure.innerHTML = '<img>';
		document.body.append(figure);
		const list = [0, 1, 2].map(() => paragraph(story, 165));
		for (const element of list) place(element, 100);
		const stop = engine.watch(document.body, 'p');
		/** 每一段里让开浮动的行数。 */
		const yielded = () =>
			list.map(
				(element) =>
					engine.inspect(element)?.plan?.lines.filter(({ available }) => available < 110).length,
			);
		/** 除了行尾标点伸出去的一点，没有文字冒出版心。 */
		const tidy = () =>
			list.every((element) => [...measure(element).values()].every((end) => end < 165 + 6));
		const load = () => figure.querySelector('img')?.dispatchEvent(new Event('load'));
		const float = { side: 'left' as const, width: 60, top: 0, bottom: 130 };
		floats.push(float);
		load();
		expect(yielded()).toEqual([0, 0, 0]);
		expect(tidy()).toBe(false);
		styles.set(figure, { cssFloat: 'left' });
		load();
		const rows = engine.inspect(list[0] as HTMLElement)?.plan?.lines.length ?? 0;
		expect(yielded()).toEqual([rows, 7 - rows, 0]);
		expect(tidy()).toBe(true);
		// 上面的图片比浮动晚载入，把浮动和段落的相对位置推开。
		float.bottom = 50;
		events.size(document.body, 165, 900);
		expect(yielded()).toEqual([3, 0, 0]);
		expect(tidy()).toBe(true);
		floats.length = 0;
		figure.remove();
		await mutated();
		expect(yielded()).toEqual([0, 0, 0]);
		floats.push(float);
		document.body.prepend(figure);
		await mutated();
		expect(yielded()).toEqual([3, 0, 0]);
		expect(tidy()).toBe(true);
		stop();
	});
	it('字体晚到，只重排有字要用它画的段落', () => {
		const events = observers(),
			{ engine } = setup();
		const [han, latin] = [paragraph(), paragraph('Lights come on along the river, one by one.')];
		place(han, 100);
		place(latin, 100);
		events.load('Song');
		const stop = engine.watch(document, 'p');
		/** 重排过哪几段。 */
		const redone = (...args: Parameters<typeof events.load>) => {
			const before = [han, latin].map((element) => engine.inspect(element)?.plan);
			events.load(...args);
			expect([han, latin].map((element) => element.dataset.pz)).toEqual(['set', 'set']);
			return [han, latin].map((element, i) => engine.inspect(element)?.plan !== before[i]);
		};
		expect(redone('Icons')).toEqual([false, false]);
		expect(redone('"song"')).toEqual([true, true]);
		expect(redone()).toEqual([false, false]);
		expect(redone('Song', 'U+0-FF, U+131')).toEqual([false, true]);
		expect(redone('Song', 'U+3000-303f, U+98ce')).toEqual([true, false]);
		expect(redone('Song', 'U+7BC7')).toEqual([false, false]);
		stop();
	});
	it('字体到了却不发通知，等它说到齐了照样重排', async () => {
		const events = observers(),
			{ engine } = setup();
		const arrive = events.silent('Song');
		const element = paragraph();
		place(element, 100);
		const stop = engine.watch(document, 'p');
		const { plan } = engine.inspect(element) ?? {};
		expect(plan).toBeDefined();
		await arrive();
		expect(element.dataset.pz).toBe('set');
		expect(engine.inspect(element)?.plan).not.toBe(plan);
		// 停了以后才到，不再动它。
		const late = events.silent('Song');
		events.width(element, 84);
		stop();
		await late();
		events.frame();
		expect(element.dataset.pz).toBeUndefined();
	});
	it('一个排版器跟踪着几处，字体晚到时都重排', () => {
		const events = observers(),
			{ engine } = setup();
		const boxes = [1, 2].map(() => {
			const box = document.createElement('section');
			document.body.append(box);
			const element = paragraph();
			box.append(element);
			place(element, 100);
			return { box, element };
		});
		const stops = boxes.map(({ box }) => engine.watch(box, 'p'));
		const plans = () => boxes.map(({ element }) => engine.inspect(element)?.plan);
		const before = plans();
		events.load('Song');
		plans().forEach((plan, i) => {
			expect(plan).toBeDefined();
			expect(plan).not.toBe(before[i]);
		});
		for (const stop of stops) stop();
	});
	it('没在跟踪的段落量过的字宽，字体到了也作废', () => {
		const events = observers(),
			{ engine, layout } = setup();
		const box = document.createElement('section');
		document.body.append(box);
		const element = paragraph();
		engine.typeset([element]);
		const stop = engine.watch(box, 'p');
		const forget = vi.spyOn(layout, 'forget');
		events.load('Icons');
		expect(forget).not.toHaveBeenCalled();
		events.load('Song');
		expect(forget).toHaveBeenCalledOnce();
		expect(element.dataset.pz).toBe('set');
		stop();
	});
	describe('几处各用一个排版器', () => {
		function apart(options: TypesetterOptions = {}) {
			const events = observers();
			const [title, text] = [paragraph(), paragraph()];
			for (const element of [title, text]) place(element, 100);
			title.className = 'title';
			const first = setup(options).engine,
				second = setup().engine;
			const head = document.createElement('header');
			title.replaceWith(head);
			head.append(title);
			const stops = [first.watch(head, '.title'), second.watch(document.body, 'p:not(.title)')];
			return { events, head, title, text, first, second, stops };
		}
		it('一处动过段落，它和整个范围停到下一帧再接着看，别处的段落不停', () => {
			const { events, head, title, text, second, stops } = apart();
			const all = new Set([head, document.body, title, text]);
			expect(events.sized).toEqual(all);
			events.width(title, 84);
			expect(events.sized).toEqual(new Set([text]));
			events.frame();
			expect(events.sized).toEqual(all);
			// 合在同一次通知里的，先轮到的一处动过，别处也照样处理。
			events.sizes([title, 63], [text, 63]);
			events.frame();
			expect(second.inspect(text)?.plan?.lines[0]?.available).toBe(63);
			for (const stop of stops) stop();
		});
		it('一处停了，另一处照样看着，都停了才撤掉', () => {
			const { events, title, text, second, stops } = apart();
			stops[0]?.();
			expect(events.sized).toEqual(new Set([document.body, text]));
			expect(title.innerHTML).toBe(story);
			events.width(text, 84);
			events.frame();
			expect(second.inspect(text)?.plan?.lines[0]?.available).toBe(84);
			stops[1]?.();
			expect(events.sized.size).toBe(0);
			// 停下以后，等着恢复观察的那一帧不再把它们找回来。
			events.frame();
			expect(events.sized.size).toBe(0);
		});
		it('一处的函数出错照常报出来，不连累另一处', () => {
			let broken = false;
			const { events, title, text, second, stops } = apart({
				mode: () => {
					if (broken) throw new Error('页面自己的函数坏了');
					return 'justify';
				},
			});
			const reported = vi.fn();
			vi.stubGlobal('reportError', reported);
			broken = true;
			events.sizes([title, 105, 999], [text, 84]);
			broken = false;
			events.frame();
			expect(reported.mock.calls.map(([error]) => (error as Error).message)).toEqual([
				'页面自己的函数坏了',
			]);
			expect(second.inspect(text)?.plan?.lines[0]?.available).toBe(84);
			// 出错的那一段交还给浏览器，文字不受影响。
			expect(title.innerHTML).toBe(story);
			for (const stop of stops) stop();
		});
	});
	it('尺寸通知里动过段落就先停下观察，下一帧接着看', () => {
		const events = observers(),
			{ engine } = setup();
		const element = paragraph();
		place(element, 100);
		const stop = engine.watch(document, 'p');
		const all = new Set(events.sized);
		expect(all.has(element)).toBe(true);
		events.width(element, 105);
		expect(events.sized).toEqual(all);
		events.width(element, 84);
		expect(events.sized.size).toBe(0);
		events.frame();
		expect(events.sized).toEqual(all);
		events.width(element, 105);
		stop();
		events.frame();
		expect(events.sized.size).toBe(0);
	});
	it('量出来总和计算样式差一点的段落，只多排一次，不会每帧重来', () => {
		const events = observers(),
			{ engine } = setup();
		const element = paragraph();
		place(element, 100);
		const stop = engine.watch(document, 'p');
		const { height = 0 } = element.getBoundingClientRect();
		// 差一丝的不算。
		events.size(element, 105.04, height);
		expect(element.dataset.pz).toBe('set');
		events.size(element, 106, height);
		expect(element.dataset.pz).toBeUndefined();
		expect(element.innerHTML).toBe(story);
		// 还没轮到它的时候，浏览器自己折行的样子也会报一次；排好以后又变回原来的大小。
		events.size(element, 106, 300);
		events.frame();
		const { plan } = engine.inspect(element) ?? {};
		events.size(element, 106, height);
		expect(element.dataset.pz).toBe('set');
		expect(engine.inspect(element)?.plan).toBe(plan);
		expect(events.sized.has(element)).toBe(true);
		stop();
	});
	it('选着字的时候换宽，等着重排的那一段不会每帧重来', () => {
		const events = observers(),
			{ engine } = setup();
		const element = paragraph();
		place(element, 100);
		const stop = engine.watch(document, 'p');
		select(element);
		events.width(element, 84);
		events.frame();
		expect(element.dataset.pz).toBe('stale');
		// 交还给浏览器以后高矮变了，记下来，下一遍一样就不再停。
		events.size(element, 84, 300);
		expect(events.sized.size).toBe(0);
		events.frame();
		events.size(element, 84, 300);
		expect(events.sized.has(element)).toBe(true);
		select();
		events.frame();
		expect(element.dataset.pz).toBe('set');
		expect(engine.inspect(element)?.plan?.lines[0]?.available).toBe(84);
		stop();
	});
	it('选区离开后按最新的宽度排', () => {
		const events = observers(),
			{ engine } = setup();
		const element = paragraph();
		place(element, 100);
		select(element);
		const stop = engine.watch(document, 'p');
		events.show(element);
		events.width(element, 105);
		events.width(element, 84);
		events.frame();
		expect(element.dataset.pz).toBeUndefined();
		select();
		events.frame();
		expect(engine.inspect(element)?.plan?.lines[0]?.available).toBe(84);
		stop();
	});
	it.each([true, false])('整块替换后清理旧段落、接管新段落，影子树：%s', async (shadow) => {
		const events = observers(),
			{ engine } = setup();
		const host = document.createElement('div');
		document.body.append(host);
		const root = shadow ? host.attachShadow({ mode: 'open' }) : host;
		const section = document.createElement('section'),
			first = paragraph();
		section.append(first);
		root.append(section);
		const stop = engine.watch(root, 'section p');
		events.show(first);
		events.frame();
		expect(first.dataset.pz).toBeTruthy();
		const next = document.createElement('section'),
			second = paragraph();
		next.append(second);
		section.replaceWith(next);
		await mutated();
		expect(first.dataset.pz).toBeUndefined();
		expect(events.observed).toEqual(new Set([host, second]));
		events.show(second);
		events.frame();
		expect(second.dataset.pz).toBeTruthy();
		stop();
	});
});

describe('浏览器量宽', () => {
	it('量宽中途失败也要撤销为量字拆出来的节点', () => {
		const element = paragraph('依次量几段字'),
			node = element.firstChild as Text,
			before = element.outerHTML,
			layout = browserLayout();
		vi.spyOn(Range.prototype, 'getBoundingClientRect').mockImplementation(() => {
			throw new Error('量宽中断');
		});
		expect(() =>
			layout.textWidths([
				{ node, start: 0, end: 2 },
				{ node, start: 3, end: 5 },
			]),
		).toThrow('量宽中断');
		expect(element.outerHTML).toBe(before);
		expect([...element.childNodes]).toEqual([node]);
	});
	const key = {
		font: '16px serif',
		lang: 'ja',
		kerning: 'auto',
		caps: 'normal',
		transform: 'none',
	};
	it('量墨迹占字宽的哪一段', () => {
		const ink: Record<string, [left: number, right: number]> = {
			'。': [1, 6],
			'“': [9, 15],
			'？': [4, 12],
			'，': [7, 9],
		};
		const measureText = (text: string) => {
			const [left, right] = ink[text] ?? [0, 5];
			return { width: 16, actualBoundingBoxLeft: -left, actualBoundingBoxRight: right };
		};
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ measureText } as never);
		const layout = browserLayout();
		expect(layout.ink(key)).toMatchObject({
			'。': [1 / 16, 6 / 16],
			'“': [9 / 16, 15 / 16],
			'，': [7 / 16, 9 / 16],
		});
		ink['，'] = [1, 6];
		expect(layout.ink(key)['，']).toEqual([7 / 16, 9 / 16]);
		// 字体晚到以后重新量。
		layout.forget();
		expect(layout.ink(key)['，']).toEqual([1 / 16, 6 / 16]);
	});
	it('画布把字面取整到整像素时，量出来照样准', () => {
		const context = {
			font: '',
			measureText() {
				const size = Number.parseFloat(this.font);
				return {
					width: size,
					actualBoundingBoxLeft: Math.ceil(-0.571 * size),
					actualBoundingBoxRight: Math.ceil(0.924 * size),
				};
			},
		};
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
		const [start = 0, end = 0] = browserLayout().ink({ ...key, font: '17px serif' })['“'] ?? [];
		expect(start).toBeCloseTo(0.571, 2);
		expect(end).toBeCloseTo(0.924, 2);
	});
	it('画布给的字面总有一个字宽时，画出来数像素', () => {
		const ink: Record<string, [start: number, end: number]> = {
			'？': [4, 12],
			'，': [1, 6],
			'「': [9, 17],
		};
		let factor = 1;
		const drawn: { char: string; pen: number }[] = [];
		const context = {
			measureText: () => ({ width: 16, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 16 }),
			scale: (value: number) => {
				factor = value;
			},
			fillText: (char: string, x: number) => drawn.push({ char, pen: x * factor }),
			getImageData: (_x: number, _y: number, width: number, height: number) => {
				// 淡淡的一层底色不算笔画。
				const data = new Uint8ClampedArray(width * height * 4).fill(20);
				for (const { char, pen } of drawn) {
					const [start, end] = ink[char] ?? [0, 0];
					for (let x = pen + start * factor; x < pen + end * factor; x++)
						data[(width * (height >> 1) + x) * 4 + 3] = 255;
				}
				return { data };
			},
		};
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
		const measured = browserLayout().ink(key);
		expect(Object.keys(measured).sort()).toEqual(['「', '，', '？'].sort());
		for (const [char, [start, end]] of Object.entries(ink)) {
			expect(measured[char]?.[0]).toBeCloseTo(start / 16, 1);
			expect(measured[char]?.[1]).toBeCloseTo(end / 16, 1);
		}
	});
	it('按页面样本挑垫字，换算大小写，认出能换全宽的标点', () => {
		// 画布单独量数字时用了另一种字形，垫一个西文字母才和页面一致。
		const measured: string[] = [];
		const context = {
			measureText(text: string) {
				measured.push(text);
				const latin = text.startsWith('n\u200d');
				return {
					width: [...text].length * (latin || /[A-Z]/u.test(text) ? 5 : 8) - (latin ? 5 : 0),
				};
			},
		};
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
		vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
			this: HTMLElement,
		) {
			const { length } = [...(this.textContent ?? '')];
			const full = this.style.fontVariantEastAsian === 'full-width' && this.textContent !== '’';
			return new DOMRect(0, 0, length * (full ? 16 : 5), 20);
		});
		const layout = browserLayout(),
			upper = { ...key, lang: 'en', transform: 'uppercase' };
		expect(layout.fullWidth(upper)).toBe('—“”‘');
		expect(layout.font(upper).measure('river', 16)).toBe(25);
		expect(measured).toContain('RIVER');
		expect(layout.font(upper).measure('15', 16)).toBe(10);
		expect(measured.at(-2)).toBe('n\u200d15');
		expect(layout.font(upper)).toBe(layout.font({ ...upper }));
	});
	it('首字母大写和浏览器认同样的词头', () => {
		const measured: string[] = [];
		const context = {
			measureText(text: string) {
				measured.push(text);
				return { width: text.length };
			},
		};
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
		const font = browserLayout().font({ ...key, lang: 'en', transform: 'capitalize' });
		for (const [text, shown] of [
			['it’ll', 'It’ll'],
			['’tis', '’Tis'],
			['“well-known”', '“Well-Known”'],
			['spoke—fancy', 'Spoke—Fancy'],
			['3rd', '3rd'],
			['foo_bar', 'Foo_bar'],
			['ab·cd', 'Ab·cd'],
			['e\u0301lan', 'E\u0301lan'],
		] as const) {
			font.measure(text, 16);
			expect(measured.at(-1), text).toContain(shown);
		}
	});
	it.each([
		['给了字距就不再合字', true],
		['给了字距照样合字', false],
	])('认出字体里的连字，改成大写的看大写字母：画布%s', (_, apart) => {
		// 合成的 fi 比两个字母窄 0.5。
		class Canvas {
			letterSpacing = '0px';
			measureText(text: string) {
				const spacing = Number.parseFloat(this.letterSpacing),
					joins = text.includes('fi') && !(apart && spacing) ? 1 : 0;
				return { width: text.length * 7.3 - joins * 0.5 + (text.length - joins) * spacing };
			}
		}
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
			() => new Canvas() as never,
		);
		const layout = browserLayout();
		expect(layout.traits(key)).toEqual({ ligatures: ['ffi', 'fi'], rigid: false });
		expect(layout.traits({ ...key, transform: 'uppercase' }).ligatures).toEqual([]);
	});
	it('字母的宽度全是整像素时，当作不能落在小数位置上', () => {
		let step = 1;
		const context = { measureText: (text: string) => ({ width: text.length * 7 * step }) };
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
		const layout = browserLayout();
		expect(layout.traits(key)).toEqual({ ligatures: [], rigid: true });
		step = 1.05;
		expect(layout.traits(key).rigid).toBe(true);
		layout.forget();
		expect(layout.traits(key).rigid).toBe(false);
	});
});
