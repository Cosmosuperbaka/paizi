import type { FontSource, TextFragment } from '../model.ts';
import { CLOSING, MIDDLE_DOT, OPENING, PAUSE, STOP } from '../punctuation.ts';
import { dress, hold, split } from './split.ts';

/** 量宽所需的全部字体条件。画布不继承页面样式，逐项从计算样式抄过去。 */
export interface FontKey {
	font: string;
	lang: string;
	kerning: string;
	caps: string;
	transform: string;
}

/** 文字节点里的一段。 */
export interface TextSpan {
	node: Text;
	start: number;
	end: number;
}

/** 一行从哪里到哪里，都是视口坐标。 */
export interface Row {
	left: number;
	right: number;
	top: number;
}
export interface Probe {
	element: HTMLElement;
	/** 段首的浮动，空行垫在它后面。 */
	after: Element | undefined;
	/** 各行多高，0 是空行自己的高度。 */
	heights: readonly number[];
	/** 段首有样式生成的内容，例如编号。 */
	prefixed?: boolean;
}

export interface Written extends Pick<Probe, 'element' | 'after'> {
	ends: readonly ChildNode[];
}

type Inks = NonNullable<TextFragment['ink']>;
/** 西文动字距以前要知道的：有哪些连字，字形能不能落在小数位置上。 */
export type Traits = Required<Pick<TextFragment, 'ligatures' | 'rigid'>>;

/** 页面几何的唯一入口，测试里可以整个替换。 */
export interface Layout {
	style(element: Element, pseudo?: '::before' | '::after' | '::first-letter'): CSSStyleDeclaration;
	box(element: Element): Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
	/** 视口附近为真，远处为假，没占位置的不给。 */
	near(element: Element, margin: number): boolean | undefined;
	/** 祖先带缩放时，把视口坐标换回页面里的长度。 */
	scale(element: HTMLElement, width: number): number;
	/** 画布不可用时，整段留给浏览器。 */
	readonly measurable: boolean;
	/** 行内元素可能已经折行，按各段外框相加。 */
	atomWidth(element: Element): number;
	font(key: FontKey): FontSource;
	/** 字体能换成全宽字形的弯引号与破折号。 */
	fullWidth(key: FontKey): string;
	/** 标点的墨迹占字宽的哪一段。 */
	ink(key: FontKey): Inks;
	traits(key: FontKey): Traits;
	/** 写了 text-rendering: optimizeSpeed 就不合字。Firefox 不理会这个值，照样合。 */
	readonly hasty: boolean;
	/** 各段文字在页面里的实际宽度。同一节点里的几段要按先后排列，不能重叠。 */
	textWidths(spans: readonly TextSpan[]): number[];
	/** 浏览器自己排的第一行占到哪里，wrapped 表示后面还有别的行。 */
	firstRow(element: Element): (Pick<Row, 'left' | 'right'> & { wrapped: boolean }) | undefined;
	/** 段首垫几行空行，量出每行从哪里到哪里。旁边有浮动的行会窄一些。 */
	probe(items: readonly Probe[]): Row[][];
	/** 写好以后各行行框的上沿。ends 是除末行外每行行尾的换行。 */
	tops(items: readonly Written[]): number[][];
	/** 换行标记所在行的行尾位置。 */
	lineEnd(marker: Element): number;
	/** 段尾最后一截文字或行内盒的右缘。空行没有可量的右缘。 */
	lastEnd(node: ChildNode): number | undefined;
	/** 页面字体变了，丢掉按旧字体量出来的结论。 */
	forget(): void;
}

/** 有文种的字母。正则只用各家早就认识的写法：旧浏览器读到不认识的，会把整份脚本都停掉。 */
const strong = /(?!\p{Script=Common})\p{L}/u;
/**
 * 数字和破折号自身没有文种，取哪个字形要看上下文，各家画布与页面又各有各的判法。
 * 每种字体先在页面里量一次样本，挑出和页面最接近的垫字，量宽时垫在前面再减掉。
 * 垫字后面跟一个零宽连接符，免得它和被量的字之间产生字偶。
 */
const leads = ['', 'n\u200d', '中\u200d'];
const samples = ['—', '0123456789'];
const convertible = '—“”‘’';
/** 字体默认会合成的字母，长的在前。 */
const ligatures =
	'ffi ffl fft ffb ffh ffk ffj tti ttf ff fi fl ft fb fh fk fj tt ti tf rt ry rx rv rf Th Qu'.split(
		' ',
	);
/** 字面通常只在半边、可以收掉另半边空白的标点。 */
const sided = OPENING + CLOSING + PAUSE + STOP + MIDDLE_DOT;

/** 前面还是同一个词。撇号、间隔点、下划线与软连字符都在词的里面。 */
const inside = /(?:[\p{L}\p{M}\p{N}_]|[\p{L}\p{M}\p{N}]['’·\u00ad])$/u;
function transformed(text: string, transform: string, lang: string) {
	if (transform === 'uppercase') return text.toLocaleUpperCase(lang || undefined);
	if (transform === 'lowercase') return text.toLocaleLowerCase(lang || undefined);
	if (transform === 'capitalize')
		return text.replace(/\p{L}/gu, (letter, at: number) =>
			inside.test(text.slice(Math.max(0, at - 3), at))
				? letter
				: letter.toLocaleUpperCase(lang || undefined),
		);
	return text;
}

/** 网页里有时把地区写成下划线，甚至给了一段任意文字。无效标记不能让大小写转换抛错。 */
function locale(lang: string) {
	if (!lang) return '';
	try {
		return Intl.getCanonicalLocales(lang.replaceAll('_', '-'))[0] ?? '';
	} catch {
		return '';
	}
}

/** 一个标点的字面在字宽里从哪里到哪里。 */
interface Ink {
	char: string;
	width: number;
	start: number;
	end: number;
}
function choose(context: CanvasRenderingContext2D, key: FontKey) {
	context.font = key.font;
	context.fontKerning = key.kerning as CanvasFontKerning;
	context.fontVariantCaps = key.caps as CanvasFontVariantCaps;
	(context as CanvasRenderingContext2D & { lang?: string }).lang = key.lang;
}
/** 画出来数像素。每个标点占两格宽，画在中间，伸出字宽的笔画才不会混进旁边那个。 */
function painted(key: FontKey, inks: readonly Ink[]): Ink[] {
	const cell = 64,
		board = document.createElement('canvas');
	board.width = cell * 2 * inks.length;
	board.height = cell * 2;
	const context = board.getContext('2d', { willReadFrequently: true });
	if (!context) return [];
	choose(context, key);
	const size = Math.max(...inks.map(({ width }) => width)),
		scale = cell / size;
	context.scale(scale, scale);
	for (const [i, { char }] of inks.entries())
		context.fillText(char, (i * 2 + 0.5) * size, size * 1.4);
	let data: ImageData['data'];
	try {
		data = context.getImageData(0, 0, board.width, board.height).data;
	} catch {
		// 浏览器禁止读回像素时，不凭猜测削去标点的空白。
		return [...inks];
	}
	return inks.map((ink, i) => {
		let start = Infinity,
			end = -Infinity;
		for (let y = 0; y < board.height; y++)
			for (let x = 0; x < cell * 2; x++)
				if ((data[(y * board.width + i * cell * 2 + x) * 4 + 3] ?? 0) > 127) {
					start = Math.min(start, x);
					end = Math.max(end, x + 1);
				}
		return { ...ink, start: (start - cell / 2) / scale, end: (end - cell / 2) / scale };
	});
}

function mark(name: string) {
	const span = document.createElement('span');
	span.className = name;
	return span;
}

export function browserLayout(): Layout {
	const canvas = document.createElement('canvas').getContext('2d');
	/** 每个还活着的 Range 都会拖慢之后的每一次改动，所以只用这一个，用完挪回文档开头。 */
	const range = document.createRange();
	const release = () => {
		range.setStart(document, 0);
		range.collapse(true);
	};
	const fonts = new Map<string, FontSource>();
	const shapes = new Map<string, { lead: string; fullWidth: string }>();
	const inks = new Map<string, Inks>();
	const known = new Map<string, Traits>();
	let current: FontKey | undefined;
	function metrics(key: FontKey, text: string) {
		// 改字体条件比量宽本身慢得多，和上次相同就不动。
		if (canvas && key !== current) {
			current = key;
			choose(canvas, key);
		}
		return canvas?.measureText(text);
	}
	const width = (key: FontKey, text: string) => metrics(key, text)?.width ?? NaN;
	function ink(actual: FontKey) {
		// Chrome 给的字面取整到整像素，正文大小的字能差出一个像素。放大了量，各家才一致。
		const key = { ...actual, font: actual.font.replace(/[\d.]+px/u, '1000px') };
		const id = Object.values(key).join(' / ');
		let result = inks.get(id);
		if (result === undefined) {
			const measured = [...sided].flatMap((char): Ink[] => {
				const box = metrics(key, char);
				if (!box) return [];
				const { width, actualBoundingBoxLeft: left, actualBoundingBoxRight: end } = box;
				if (!(width > 0) || !Number.isFinite(width)) return [];
				return [{ char, width, start: -left, end }];
			});
			// WebKit 给的字面从不窄于字宽，看不出空白在哪边。
			const blind = measured.every(({ width, start, end }) => start <= 0 && end >= width);
			result = Object.fromEntries(
				(blind && measured.length ? painted(key, measured) : measured)
					// 什么都没画出来的不算。
					.filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && start < end)
					.map(({ char, width, start, end }) => [char, [start / width, end / width]]),
			);
			inks.set(id, result);
		}
		return result;
	}
	function traits(key: FontKey) {
		const id = Object.values(key).join(' / ');
		let result = known.get(id);
		if (result) return result;
		result = { rigid: false, ligatures: [] };
		known.set(id, result);
		// 另用一块画布：WebKit 的画布碰过字距以后，量宽一直很慢。
		const context = document.createElement('canvas').getContext('2d');
		if (!context) return result;
		choose(context, key);
		// 改成大写的段落，合不合字看的是大写字母。
		const upper = key.transform === 'uppercase',
			measure = (text: string) => context.measureText(upper ? text.toUpperCase() : text).width,
			plain = ligatures.map(measure);
		result.rigid = [...'aeimnorstw'].every((letter) => Number.isInteger(measure(letter)));
		context.letterSpacing = '1px';
		// 给了字距以后，有的浏览器不再合字，宽度跟着变；有的照样合，字距少算一处。
		// 两种都和「每个字母各加一份」对不上。
		result.ligatures = ligatures.filter((text, i) => {
			const extra = measure(text) - (plain[i] ?? 0);
			return extra && Math.abs(extra - text.length) > 0.01;
		});
		return result;
	}
	const padded = (key: FontKey, lead: string, text: string) =>
		width(key, lead + text) - (lead ? width(key, lead) : 0);
	function shape(key: FontKey) {
		const id = Object.values(key).join(' / ');
		let result = shapes.get(id);
		if (result) return result;
		const box = document.createElement('div');
		box.lang = key.lang;
		box.style.cssText = 'all:initial;position:absolute;visibility:hidden;white-space:pre';
		box.style.font = key.font;
		const add = (text: string) => {
			const span = document.createElement('span');
			span.textContent = text;
			box.append(span);
			return span;
		};
		const plain = samples.map(add);
		const full = [...convertible].map((char) => {
			// 破折号总是成对包起来，按对检查。
			const span = add(char === '—' ? '——' : char);
			span.style.fontVariantEastAsian = 'full-width';
			return span;
		});
		document.body.append(box);
		const measured = (span: Element) => span.getBoundingClientRect().width;
		const actual = plain.map(measured),
			size = Number.parseFloat(getComputedStyle(box).fontSize);
		let best = Infinity,
			lead = '';
		for (const candidate of leads) {
			const error = samples.reduce(
				(sum, text, i) => sum + Math.abs(padded(key, candidate, text) - (actual[i] ?? 0)),
				0,
			);
			if (error < best - 0.05) {
				best = error;
				lead = candidate;
			}
		}
		result = {
			lead,
			fullWidth: [...convertible]
				.filter((char, i) => {
					const expected = char === '—' ? size * 2 : size;
					return Math.abs(measured(full[i] as Element) - expected) <= size * 0.02;
				})
				.join(''),
		};
		box.remove();
		shapes.set(id, result);
		return result;
	}
	function font(key: FontKey): FontSource {
		const id = Object.values(key).join(' / ');
		let source = fonts.get(id);
		if (source) return source;
		const lang = key.transform === 'none' ? '' : locale(key.lang);
		source = {
			id,
			measure(value) {
				const text = transformed(value, key.transform, lang);
				return strong.test(text)
					? width(key, text)
					: Math.max(0, padded(key, shape(key).lead, text));
			},
		};
		fonts.set(id, source);
		return source;
	}
	return {
		style: (element, pseudo) => getComputedStyle(element, pseudo),
		box: (element) => element.getBoundingClientRect(),
		measurable: !!canvas,
		near(element, margin) {
			const box = element.getBoundingClientRect();
			if (box.width && box.height)
				return box.bottom >= -margin && box.top <= window.innerHeight + margin;
		},
		scale(element, width) {
			const base = element.offsetWidth;
			const scale = base && width ? width / base : 1;
			return Math.abs(scale - 1) < 0.01 ? 1 : scale;
		},
		atomWidth: (element) =>
			[...element.getClientRects()].reduce((sum, rect) => sum + rect.width, 0),
		font,
		fullWidth: (key) => shape(key).fullWidth,
		ink,
		traits,
		hasty: !CSS.supports('-moz-appearance', 'none'),
		textWidths(spans) {
			// WebKit 只对完整的文字节点给出带小数的外框，节点里的一段会取整到整像素。
			// 所以先逐段拆开，一起量完再接回去。
			const undo: (() => void)[] = [];
			try {
				const nodes = [...spans]
					.reverse()
					.map(({ node, start, end }) => {
						if (end < node.length) split(node, end, undo);
						return start ? split(node, start, undo) : node;
					})
					.reverse();
				return nodes.map((node) => {
					range.selectNodeContents(node);
					return range.getBoundingClientRect().width;
				});
			} finally {
				release();
				for (const restore of undo.reverse()) restore();
			}
		},
		firstRow(element) {
			const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
			let row: { left: number; right: number; bottom: number } | undefined,
				wrapped = false;
			while (!wrapped && walker.nextNode()) {
				const node = walker.currentNode as Text;
				// 只要第一行，长段落不必把每一行都量出来。
				for (let from = 0; !wrapped && from < node.length; from += 200) {
					range.setStart(node, from);
					range.setEnd(node, Math.min(from + 200, node.length));
					for (const { left, right, top, bottom, width } of range.getClientRects()) {
						if (!width) continue;
						wrapped = !!row && left < row.right - 1 && (top + bottom) / 2 > row.bottom;
						if (wrapped) break;
						row = {
							left: row?.left ?? left,
							right: Math.max(row?.right ?? right, right),
							bottom: Math.max(row?.bottom ?? bottom, bottom),
						};
					}
				}
			}
			release();
			return row && { ...row, wrapped };
		},
		probe(items) {
			const undo: (() => void)[] = [];
			const heights = items.map(({ element }) => getComputedStyle(element).height);
			const pins = items.map(({ element, after, heights: rows }, i) => {
				const box = mark('pz-rows');
				const pairs = rows.map((height) => {
					const [start, end] = [mark('pz-pin'), mark('pz-pin')] as const;
					if (height) start.style.blockSize = `${height}px`;
					box.append(start, ' ', end, mark('pz-break'));
					return [start, end] as const;
				});
				// 高度按住不动，免得垫了空行把下面的段落推离浮动。
				undo.push(dress(element, 'pz-set', 'pz-probe'), hold(element, heights[i] ?? ''), () =>
					box.remove(),
				);
				if (after) after.after(box);
				else element.prepend(box);
				return pairs;
			});
			const result = pins.map((rows) =>
				rows.map(([start, end]) => {
					const { left, top } = start.getBoundingClientRect();
					return { left, top, right: end.getBoundingClientRect().left };
				}),
			);
			// 两端对齐会把段首生成的字也撑开，这样的第一行改成靠左再量一次起点。
			const prefixed = items.flatMap((item, i) => (item.prefixed ? [i] : []));
			for (const i of prefixed) items[i]?.element.classList.remove('pz-probe');
			for (const i of prefixed) {
				const [row] = result[i] ?? [],
					pin = pins[i]?.[0]?.[0];
				if (row && pin) row.left = pin.getBoundingClientRect().left;
			}
			for (const restore of undo) restore();
			return result;
		},
		tops(items) {
			const pins = items.map(({ element, after, ends }) =>
				[after, ...ends].map((node) => {
					const pin = mark('pz-pin');
					if (node) node.after(pin);
					else element.prepend(pin);
					return pin;
				}),
			);
			const result = pins.map((rows) => rows.map((pin) => pin.getBoundingClientRect().top));
			for (const pin of pins.flat()) pin.remove();
			return result;
		},
		// 换行之后的内容属于下一行，只看第一段。
		lineEnd: (marker) => marker.getClientRects()[0]?.right ?? NaN,
		lastEnd(node) {
			if (node instanceof Text) range.selectNodeContents(node);
			const rects = node instanceof Element ? node.getClientRects() : range.getClientRects();
			const end = rects[rects.length - 1]?.right;
			release();
			return end;
		},
		forget() {
			shapes.clear();
			inks.clear();
			known.clear();
		},
	};
}
