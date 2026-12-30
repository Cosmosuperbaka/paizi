import type { Layout } from '../src/dom/layout.ts';
import type { FontSource } from '../src/model.ts';
import { broad, joined, type Random, width } from './paragraph.ts';

type Styles = Partial<Record<keyof CSSStyleDeclaration, string>>;
const px = (value: string | undefined) => Number.parseFloat(value ?? '') || 0;

export interface Float {
	side: 'left' | 'right';
	width: number;
	top: number;
	bottom: number;
}
interface Row {
	/** 行尾的换行，末行没有。 */
	marker: Element | null;
	/** 从首行缩进或行首算起的内容宽度。 */
	width: number;
	height: number;
}
const lineHeight = 20;

/**
 * 没有真实版面时的替身：按写回以后的节点、类名与行内样式，逐字算出每一行的行尾位置，
 * 规则与浏览器一致，不经过引擎内部的数据。段落从上到下紧挨着摞起来，floats 是它们之外的
 * 浮动；段首自己的浮动用 data-width 写宽度、data-lines 写挡几行；data-tall 写这个元素把
 * 所在的行撑到多高；data-before、data-after 是样式在元素前后生成的文字，data-first-letter
 * 写段首的字用多大的字号；data-lag 写过期时比原样多折出几行，真实的浏览器里文字拆成几截以后
 * 偶尔会这样。
 */
export function page(
	options: {
		size?: number;
		drift?: (text: string) => number;
		/** 样式表没有加载，加上类名也不管用。 */
		unstyled?: boolean;
		/** 字体里合成一个字形的字母。动了字距的，写明合字特性才还合着。 */
		ligatures?: readonly string[];
		/** 弯引号画成一个字宽的字体。 */
		broad?: boolean;
	} = {},
) {
	const face = options.broad
		? { measure: broad.font.measure, fullWidth: broad.fullWidth, ink: broad.ink }
		: { measure: width, fullWidth: '“”‘’—', ink: {} };
	const floats: Float[] = [];
	const styles = new Map<Element, Styles>();
	const size = options.size ?? 10,
		ligatures = options.ligatures ?? [];
	/** 一串字母有几份字距。 */
	const glyphs = (piece: string, joins: readonly string[]) => {
		let count = 0;
		for (let i = 0; i < piece.length; i += joined(piece, i, joins)) count++;
		return count;
	};
	/** 页面里实际的字宽，可以故意和量宽接口给的不一样。 */
	const advance = (text: string, fontSize: number) =>
		face.measure(text, fontSize) + (options.drift?.(text) ?? 0);
	const own = (element: Element): Styles => ({
		display: element.matches('p,div,section,li') ? 'block' : 'inline',
		fontSize: element.parentElement?.closest('p')
			? style(element.parentElement).fontSize
			: `${size}px`,
		...(element.hasAttribute('data-width') && { width: `${element.getAttribute('data-width')}px` }),
		...styles.get(element),
	});
	const style = (element: Element) =>
		({
			position: 'static',
			cssFloat: 'none',
			boxSizing: 'content-box',
			lineHeight: '20px',
			fontFamily: '"Song", serif',
			fontStyle: 'normal',
			fontWeight: '400',
			fontKerning: 'auto',
			fontVariantCaps: 'normal',
			textTransform: 'none',
			whiteSpace:
				element.matches('.pz-set:not([data-pz="stale"])') && !options.unstyled
					? 'nowrap'
					: 'normal',
			direction: 'ltr',
			writingMode: 'horizontal-tb',
			textIndent: '0px',
			wordSpacing: '0px',
			letterSpacing: 'normal',
			marginLeft: '0px',
			marginRight: '0px',
			marginTop: '0px',
			marginBottom: '0px',
			paddingLeft: '0px',
			paddingRight: '0px',
			borderLeftWidth: '0px',
			borderRightWidth: '0px',
			get height() {
				return element.matches('p')
					? `${rows(element).reduce((sum, { height }) => sum + height, 0)}px`
					: 'auto';
			},
			...own(element),
		}) as unknown as CSSStyleDeclaration;
	const indent = (paragraph: Element) => px(style(paragraph).textIndent);
	const pseudo = (element: Element, name: '::before' | '::after' | '::first-letter') => {
		const given = element.getAttribute(`data-${name.slice(2)}`),
			{ fontSize, letterSpacing } = style(element),
			plain = { ...style(document.body), fontSize, letterSpacing };
		if (name === '::first-letter') return { ...plain, ...(given && { fontSize: `${given}px` }) };
		return { ...plain, content: given ? `"${given}"` : 'none' };
	};
	/** 段首的字单独改过字号以后多占多宽。 */
	const enlarged = (paragraph: Element) => {
		const [letter = ''] = /[^\s\p{P}]/u.exec(paragraph.textContent) ?? [],
			now = face.measure(letter, px(pseudo(paragraph, '::first-letter').fontSize));
		return now - face.measure(letter, px(style(paragraph).fontSize));
	};
	const generated = (element: Element, name: 'before' | 'after') =>
		width(element.getAttribute(`data-${name}`) ?? '', px(style(element).fontSize));

	const stale = (paragraph: Element) => paragraph.getAttribute('data-pz') === 'stale';
	/** 走一遍段落，逐行给出内容有多宽、多高。 */
	function content(paragraph: Element): Row[] {
		const result: Row[] = [];
		const float = paragraph.querySelector('[data-lines]');
		let total = enlarged(paragraph),
			height = lineHeight,
			pending: number | undefined,
			started = false;
		const flush = () => {
			total += pending ?? 0;
			pending = undefined;
		};
		const close = (marker: Element | null) => {
			result.push({ marker, width: total, height });
			total = 0;
			height = lineHeight;
			pending = undefined;
			started = false;
		};
		function walk(node: Node, context: { fontSize: number; run?: HTMLElement }) {
			if (node instanceof Text) {
				const { run, fontSize } = context,
					letter = px(run?.style.letterSpacing),
					word = px(run?.style.wordSpacing),
					// 同一项写了几次，最后一次作数。
					liga = letter && run?.style.fontFeatureSettings?.match(/"liga"(?: \w+)?/gu)?.at(-1),
					joins = liga === '"liga"' ? ligatures : [],
					full = run?.classList.contains('pz-full');
				const words = node.data.match(/[\x21-\x7e]+|\s+|./gu) ?? [];
				for (const piece of words) {
					if (/^\s/u.test(piece)) {
						if (started) pending ??= width(' ', fontSize) + word + letter;
					} else if (!/[\u00ad\u200b]/u.test(piece)) {
						flush();
						started = true;
						total += full ? fontSize : advance(piece, fontSize);
						total += letter * glyphs(piece, joins);
					}
				}
				return;
			}
			if (!(node instanceof HTMLElement)) return;
			if (node.matches('.pz-break')) {
				if (stale(paragraph)) return;
				if (node.classList.contains('pz-hyphen')) total += width('-', context.fontSize);
				close(node);
				return;
			}
			if (node.matches('br')) {
				close(node);
				return;
			}
			const computed = style(node);
			if (computed.display === 'none' || node === float) return;
			height = Math.max(height, px(node.dataset.tall));
			if (node.matches('img')) {
				flush();
				started = true;
				total += px(node.getAttribute('width') ?? '');
				return;
			}
			// 行内盒的边缘不会被折叠，前面待定的空格要先落下来。
			const run = node.matches('.pz-run') && !stale(paragraph) ? node : undefined;
			const before =
				px(run?.style.marginInlineStart) + px(computed.paddingLeft) + generated(node, 'before');
			if (before && started) flush();
			total += before;
			for (const child of node.childNodes)
				walk(child, {
					fontSize: px(computed.fontSize),
					...(run ? { run } : context.run && { run: context.run }),
				});
			total += px(computed.paddingRight) + generated(node, 'after');
		}
		for (const child of paragraph.childNodes)
			walk(child, { fontSize: px(style(paragraph).fontSize) });
		close(null);
		return result;
	}
	/** 从 top 开始、高 height 的一行，两头被浮动挡到哪里。 */
	function edges(paragraph: Element, start: number, top: number, height: number) {
		const own = paragraph.querySelector('[data-lines]');
		const all = [...floats];
		if (own)
			all.push({
				side: style(own).cssFloat === 'right' ? 'right' : 'left',
				width: px(own.getAttribute('data-width') ?? ''),
				top: start,
				bottom: start + px(own.getAttribute('data-lines') ?? '') * lineHeight,
			});
		const widths = (side: Float['side']) =>
			all
				.filter((float) => float.side === side && float.top < top + height && float.bottom > top)
				.map(({ width }) => width);
		return {
			left: Math.max(0, ...widths('left')),
			right: px(style(paragraph).width) - Math.max(0, ...widths('right')),
		};
	}
	/** 还没写回的段落由浏览器自己折行：一行排满再换下一行。 */
	function fill(paragraph: Element, start: number, rows: readonly Row[]) {
		const result: Row[] = [];
		let top = start;
		for (const { marker, width, height } of rows) {
			let rest = width + (result.length ? 0 : indent(paragraph) + generated(paragraph, 'before'));
			do {
				const { left, right } = edges(paragraph, start, top, height);
				const room = Math.max(1, right - left);
				result.push({ marker: rest > room ? null : marker, width: Math.min(rest, room), height });
				rest -= room;
				top += height;
			} while (rest > 0 && result.length < 500);
		}
		return result;
	}
	function rows(paragraph: Element, start = top(paragraph)) {
		const own = content(paragraph);
		if (paragraph.querySelector('.pz-break') && !stale(paragraph)) return own;
		const lag = stale(paragraph) ? px(paragraph.getAttribute('data-lag') ?? '') : 0,
			empty = { marker: null, width: 0, height: lineHeight };
		return [...fill(paragraph, start, own), ...Array<Row>(lag).fill(empty)];
	}
	function top(paragraph: Element) {
		let result = 0;
		if (!floats.length) return result;
		for (const other of document.querySelectorAll('p')) {
			if (other === paragraph) break;
			for (const { height } of rows(other, result)) result += height;
		}
		return result;
	}
	/** 每行从哪里到哪里。heights 里的 0 是空行自己的高度。 */
	function spans(paragraph: Element, heights: readonly number[]) {
		const start = top(paragraph);
		let y = start;
		return heights.map((value, line) => {
			const height = value || lineHeight,
				{ left, right } = edges(paragraph, start, y, height);
			y += height;
			const from = line ? 0 : indent(paragraph) + generated(paragraph, 'before');
			return { left: left + from, right, top: y - height };
		});
	}
	/** 每个换行标记所在行的行尾位置，最后一项是末行。 */
	function measure(paragraph: Element) {
		const lines = content(paragraph);
		const places = spans(
			paragraph,
			lines.map(({ height }) => height),
		);
		return new Map(lines.map(({ marker, width }, i) => [marker, (places[i]?.left ?? 0) + width]));
	}

	const fonts = new Map<string, FontSource>();
	const layout: Layout = {
		style: (element, name) => (name ? pseudo(element, name) : style(element)),
		measurable: true,
		scale: () => 1,
		near(element, margin) {
			const box = element.getBoundingClientRect();
			if (box.width && box.height)
				return box.bottom >= -margin && box.top <= window.innerHeight + margin;
		},
		box: (element) => ({
			left: 0,
			top: 0,
			width: 0,
			height: element.matches('p') ? px(style(element).height) : lineHeight,
		}),
		atomWidth: (element) => px(element.getAttribute('width') ?? ''),
		font({ font }) {
			const known = fonts.get(font) ?? { id: font, measure: face.measure };
			fonts.set(font, known);
			return known;
		},
		fullWidth: () => face.fullWidth,
		ink: () => face.ink,
		traits: () => ({ ligatures, rigid: false }),
		hasty: true,
		textWidths: (spans) =>
			spans.map(({ node, start, end }) => {
				const paragraph = node.parentElement?.closest('p'),
					first = paragraph?.textContent.startsWith(node.data) && !start;
				return (
					advance(node.data.slice(start, end), px(style(node.parentElement as Element).fontSize)) +
					(first ? enlarged(paragraph as Element) : 0)
				);
			}),
		firstRow(paragraph) {
			const [line] = content(paragraph),
				[span] = spans(paragraph, [0]);
			if (!line || !span) return;
			const wrapped = span.left + line.width > span.right;
			return {
				left: span.left,
				right: wrapped ? span.right : span.left + line.width,
				wrapped: wrapped || !!line.marker,
			};
		},
		probe: (items) => items.map(({ element, heights }) => spans(element, heights)),
		tops: (items) =>
			items.map(({ element }) =>
				spans(
					element,
					content(element).map(({ height }) => height),
				).map((span) => span.top),
			),
		lineEnd: (marker) => {
			const paragraph = marker.closest('[data-pz]') as Element,
				end = measure(paragraph).get(marker) ?? Number.NaN,
				{ textAlign, width: full } = style(paragraph);
			const spare = px(full) - end;
			return end + (textAlign === 'center' ? spare / 2 : textAlign === 'right' ? spare : 0);
		},
		lastEnd(node) {
			const host = node instanceof Element ? node : node.parentElement;
			const paragraph = host?.closest('[data-pz]');
			return paragraph ? measure(paragraph).get(null) : undefined;
		},
		forget: () => undefined,
	};
	return { layout, styles, floats, measure };
}

const phrases = [
	'水位',
	'的',
	'一盏灯',
	'河',
	'，',
	'。',
	'“',
	'”',
	'（',
	'）',
	'——',
	' ',
	' word ',
	'river',
	'15',
];
/** 随机段落的 HTML：行内元素随机嵌套，文字节点随机切开。 */
export function markup({ next, int, pick }: Random, depth = 0): string {
	let html = '';
	for (let i = 0; i < 3 + int(8); i++) {
		const kind = next();
		if (kind < 0.7 || depth > 2) html += pick(phrases);
		else if (kind < 0.75) html += '<img width="12">';
		else if (kind < 0.78) html += '<br>';
		else {
			const tag = pick(['em', 'strong', 'a', 'span']);
			html += `<${tag}>${markup({ next, int, pick }, depth + 1)}</${tag}>`;
		}
	}
	return html;
}
