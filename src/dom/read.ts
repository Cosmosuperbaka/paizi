import type { Fragment, Mode, TextFragment } from '../model.ts';
import type { FontKey, Layout, Traits } from './layout.ts';

export interface Source {
	fragments: Fragment[];
	/** 与片段一一对应的节点。 */
	nodes: ChildNode[];
	/** 与片段一一对应：动了西文字距以后，要写明哪些字体特性才留得住连字。 */
	features: string[];
	/** 段首的浮动，例如首字下沉、靠边的图片。 */
	floats: HTMLElement[];
	/** 自成一块、里面可以自己折行的元素：行内块、浮动、绝对定位的浮层。 */
	boxes: HTMLElement[];
	/** 段首的字由 ::first-letter 单独改过样子。 */
	initial: boolean;
	/** 段尾 ::after 占的宽度。量最后一个原节点的外框时不包含这一截。 */
	suffix?: number;
}
/** 引擎排不了的结构。这些段落保持浏览器原来的排法。 */
export type SkipReason =
	/** 没有要排的内容。 */
	| 'empty'
	/** 不是普通的块，例如行内元素、弹性容器。 */
	| 'display'
	/** 竖排，或者从右往左。 */
	| 'direction'
	/** 段落里写了保留空白。 */
	| 'white-space'
	/** 里面还有块级元素。 */
	| 'block-child'
	/** 浮动夹在段落中间，或者旁边窄得放不下一个词，或者 ::first-letter 写了浮动。 */
	| 'float'
	/** 没有宽度，或者放不下首行缩进或不能断开的内容。 */
	| 'narrow'
	/** 写回后怎么都对不齐，多半是旁边有引擎不知道的东西，已经还原。 */
	| 'mismatch'
	/** 样式表没有加载。Shadow DOM 里要另外放一份。 */
	| 'stylesheet'
	/** 已经由另一个排版器接管。 */
	| 'taken';

export const pixels = (value: string) => Number.parseFloat(value) || 0;
export const startEdge = (style: CSSStyleDeclaration) =>
	pixels(style.paddingLeft) + pixels(style.borderLeftWidth);
export const endEdge = (style: CSSStyleDeclaration) =>
	pixels(style.paddingRight) + pixels(style.borderRightWidth);

/** 内容盒宽度。取计算样式而不是外框，祖先的缩放动画不会影响结果。 */
export function contentWidth(style: CSSStyleDeclaration) {
	const width = pixels(style.width);
	return style.boxSizing === 'border-box' ? width - startEdge(style) - endEdge(style) : width;
}
/** 内容盒高度。表格单元格有多高由整行决定，不算。 */
export function contentHeight(style: CSSStyleDeclaration) {
	if (style.display === 'table-cell') return;
	const height = pixels(style.height);
	if (style.boxSizing !== 'border-box') return height;
	const { paddingTop, paddingBottom, borderTopWidth, borderBottomWidth } = style;
	return [paddingTop, paddingBottom, borderTopWidth, borderBottomWidth].reduce(
		(rest, value) => rest - pixels(value),
		height,
	);
}

/** 样式有没有在这里生成占位置的内容。 */
export const generates = ({ content, display, position, cssFloat }: CSSStyleDeclaration) =>
	!/^(?:none|normal)?$/u.test(content ?? '') &&
	display !== 'none' &&
	!/^(?:absolute|fixed)$/u.test(position) &&
	cssFloat === 'none';

/** 自成一个排版环境：外面的浮动进不来，里面的浮动也出不去。 */
export const isolated = ({ display, overflowX }: CSSStyleDeclaration) =>
	!/^(?:block|list-item)$/u.test(display) || !/^(?:visible|clip)?$/u.test(overflowX ?? '');

export interface Frame {
	/** 逐行可用宽度，末值重复。 */
	widths: number[];
	/** 逐行起点离内容盒左缘的距离，末值重复。 */
	starts: number[];
}

/** 一行从哪里到哪里，相对内容盒左缘。 */
export interface Side {
	start: number;
	end: number;
}
export const indentOf = ({ textIndent }: CSSStyleDeclaration, width: number) =>
	pixels(textIndent) * (textIndent.endsWith('%') ? width / 100 : 1);
/** 从这一行往前，旁边有浮动或段首的生成内容；一行都没被挡住时是 -1。 */
export const lastBlocked = (sides: readonly Side[], indent: number, width: number) =>
	sides.reduce(
		(last, { start, end }, line) =>
			start > (line ? 0 : indent) + 0.1 || end < width - 0.1 ? line : last,
		-1,
	);

/**
 * 首行缩进与浮动占掉的宽度。sides 是浮动旁边逐行实测的两头（首行含缩进）；量到最后一行还
 * 没恢复整行宽，往下就一直照它排。
 */
export function frame(
	indent: number,
	width: number,
	sides: readonly Side[] = [],
): Frame | undefined {
	const full = { start: 0, end: width };
	const last = lastBlocked(sides, indent, width);
	const lines =
		last < 0
			? [...(indent ? [{ start: indent, end: width }] : []), full]
			: last < sides.length - 1
				? [...sides.slice(0, last + 1), full]
				: sides;
	const starts = lines.map(({ start }) => start);
	// 浮动旁边的行只要超宽一丝，就可能被整行推到浮动下方，所以留出取整误差。
	const widths = lines.map(({ start, end }, line) => end - start - (line <= last ? 0.25 : 0));
	return widths.every((value) => value > 0 && Number.isFinite(value))
		? { widths, starts }
		: undefined;
}

const fontKey = (style: CSSStyleDeclaration, lang: string): FontKey => ({
	font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
	lang,
	kerning: style.fontKerning || 'auto',
	caps: style.fontVariantCaps || 'normal',
	transform: style.textTransform || 'none',
});

/** 行内的盒左右各边合计多宽。 */
const sides = (style: CSSStyleDeclaration) =>
	pixels(style.marginLeft) + startEdge(style) + endEdge(style) + pixels(style.marginRight);

/** 行内元素前后由样式生成的内容占多宽，例如外链后面的小箭头。文字按它自己的字体量。 */
function generatedWidth(style: CSSStyleDeclaration, layout: Layout, lang: string) {
	if (!generates(style)) return 0;
	const around = sides(style);
	if (style.display !== 'inline') return around + contentWidth(style);
	// 斜杠后面是给读屏的替代文字，不显示。
	const [shown = ''] = style.content.split(/ \/ (?=(?:"[^"]*"\s*)+$)/u);
	const text = [...shown.matchAll(/"((?:[^"\\]|\\.)*)"/gu)]
		.map(([, value = '']) => value.replace(/\\(.)/gu, '$1'))
		.join('');
	if (!text) return around;
	const tracking = pixels(style.letterSpacing) * [...text].length;
	return (
		around + tracking + layout.font(fontKey(style, lang)).measure(text, pixels(style.fontSize))
	);
}

const common = '"liga"';
/**
 * 浏览器遇到字距就不再合字。一段里有的行动了字距、有的没有，fi 就会时合时分，所以把页面开着的
 * 合字特性写明。页面自己给了字距、关了连字的，听页面的。
 */
function joining(style: CSSStyleDeclaration, layout: Layout) {
	const { fontVariantLigatures = 'normal', fontFeatureSettings: own = 'normal' } = style,
		variants = fontVariantLigatures.split(' ');
	if (
		pixels(style.letterSpacing) ||
		fontVariantLigatures === 'none' ||
		(layout.hasty && /optimizespeed/iu.test(style.textRendering))
	)
		return '';
	return [
		!variants.includes('no-common-ligatures') &&
			!/"liga" (?:0|off)/u.test(own) &&
			`${common}, "clig"`,
		!variants.includes('no-contextual') && '"calt"',
		variants.includes('discretionary-ligatures') && '"dlig"',
		variants.includes('historical-ligatures') && '"hlig"',
		// 同一项写了两次，后面的作数。
		own !== 'normal' && own,
	]
		.filter(Boolean)
		.join(', ');
}

function language(element: Element): string {
	const ancestor = element.closest('[lang]');
	if (ancestor) return ancestor.getAttribute('lang') ?? '';
	const root = element.getRootNode();
	return root instanceof ShadowRoot ? language(root.host) : '';
}

const replaced =
	'img,svg,video,canvas,audio,iframe,object,embed,math,ruby,input,select,textarea,button,meter,progress';

export function readSource(
	element: HTMLElement,
	style: CSSStyleDeclaration,
	layout: Layout,
	atoms = '',
): Source | SkipReason {
	const solid = atoms ? `${replaced},${atoms}` : replaced;
	if (!/^(?:block|list-item|flow-root|table-cell|table-caption|inline-block)$/u.test(style.display))
		return 'display';
	if (style.direction !== 'ltr' || style.writingMode !== 'horizontal-tb') return 'direction';
	const source: Source = {
		fragments: [],
		nodes: [],
		features: [],
		floats: [],
		boxes: [],
		initial: false,
	};
	/** 段首的字比照着段落自己的样子排多占多宽。浮动的把几行都挤窄，不算。 */
	function enlarged(letter: string, lang: string) {
		const initial = layout.style(element, '::first-letter');
		if (initial.cssFloat !== 'none') return;
		const [now = 0, plain = 0] = [initial, style].map(
			(from) =>
				layout.font(fontKey(from, lang)).measure(letter, pixels(from.fontSize)) +
				pixels(from.letterSpacing) * [...letter].length,
		);
		return now + sides(initial) - plain;
	}
	let text = '',
		nowrap = 0;
	function add(node: ChildNode, piece: Fragment, features = '') {
		source.nodes.push(node);
		source.fragments.push(piece);
		source.features.push(features);
	}
	function visit(
		parent: Element,
		computed: CSSStyleDeclaration,
		context: { code: boolean; nowrap: number; lang: string },
	): SkipReason | undefined {
		if (computed.direction !== 'ltr' || computed.writingMode !== 'horizontal-tb')
			return 'direction';
		// 引擎自己会给段落加上 nowrap，但读取总在还原之后，所以段落本身不折行就是页面的意思。
		if (computed.whiteSpace === 'nowrap' && parent !== element) context.nowrap ||= ++nowrap;
		else if (computed.whiteSpace !== 'normal') return 'white-space';
		const key = fontKey(computed, context.lang);
		const font = layout.font(key),
			size = pixels(computed.fontSize),
			tracking = pixels(computed.letterSpacing),
			spacing = pixels(computed.wordSpacing),
			features = joining(computed, layout);
		let known: Traits | undefined;
		/** 只有西文段落用得着，问到了才量。逐个字母都要问，量过就记在手边。 */
		function traits() {
			known ??= layout.traits(key);
			return known;
		}
		for (const node of parent.childNodes) {
			if (node instanceof Text) {
				if (!node.length) continue;
				if (!(size > 0)) return 'narrow';
				// 紧挨着的标点也归 ::first-letter 管。
				const letter = !text.trim() && /[^\s\p{P}]/u.test(node.data);
				if (letter) {
					const [lead = ''] = /\p{P}*[^\s\p{P}]\p{P}*/u.exec(node.data) ?? [],
						width = enlarged(lead, context.lang);
					if (width === undefined) return 'float';
					if (!Number.isFinite(width)) return 'mismatch';
					source.initial = Math.abs(width) > 1e-3;
					if (source.initial) add(node, { kind: 'edge', side: 'start', width, barrier: false });
				}
				text += node.data;
				const piece: TextFragment = {
					kind: 'text',
					text: node.data,
					size,
					font,
					lang: context.lang,
					...(context.code && { code: true }),
					...(computed.textTransform === 'capitalize' && { whole: true }),
					...(context.nowrap && { nowrap: context.nowrap }),
					...(tracking && { tracking }),
					...(spacing && { spacing }),
					get fullWidth() {
						return layout.fullWidth(key);
					},
					get ink() {
						return layout.ink(key);
					},
					get ligatures() {
						return features.startsWith(common) ? traits().ligatures : [];
					},
					get rigid() {
						return traits().rigid;
					},
				};
				add(node, piece, features);
				continue;
			}
			if (!(node instanceof Element)) continue;
			const child = layout.style(node);
			if (child.display === 'none') continue;
			const floated = child.cssFloat !== 'none',
				outside = child.position === 'absolute' || child.position === 'fixed',
				solitary = child.display.startsWith('inline-');
			if (
				(floated || outside || solitary) &&
				node instanceof HTMLElement &&
				node.firstChild &&
				child.whiteSpace === 'normal'
			)
				source.boxes.push(node);
			// 脱离文档流的元素不占行宽，用负边距挪到版心外的旁注也不占。
			if (outside) continue;
			const start = pixels(child.marginLeft),
				end = pixels(child.marginRight);
			if (floated) {
				const inner = () => startEdge(child) + contentWidth(child) + endEdge(child);
				if (start + end < 0 && start + inner() + end <= 0) continue;
				// 夹在中间的浮动落在哪一行要看断行，断行又要看它，只管段首的。
				if (
					parent !== element ||
					text.trim() ||
					source.fragments.some(({ kind }) => kind !== 'text')
				)
					return 'float';
				source.floats.push(node as HTMLElement);
				continue;
			}
			if (node.matches('br')) {
				add(node, { kind: 'break' });
				continue;
			}
			if (node.matches('wbr')) {
				add(node, { kind: 'opportunity' });
				continue;
			}
			const attachPrevious =
				node.matches('sup') && !!node.querySelector('a[data-footnote-ref],a[role="doc-noteref"]');
			if (attachPrevious || node.matches(solid) || solitary || child.display.startsWith('ruby')) {
				const width = layout.atomWidth(node) + start + end;
				if (!Number.isFinite(width)) return 'mismatch';
				text += '\ufffc';
				add(node, {
					kind: 'atom',
					width: Math.max(0, width),
					...(context.nowrap && { nowrap: context.nowrap }),
					...(attachPrevious && { attachPrevious }),
				});
				continue;
			}
			const inner = {
				code: context.code || node.matches('code,kbd,samp'),
				nowrap: context.nowrap,
				lang: node.getAttribute('lang') ?? context.lang,
			};
			if (child.display === 'contents') {
				const reason = visit(node, child, inner);
				if (reason) return reason;
				continue;
			}
			if (child.display !== 'inline') return 'block-child';
			const before = generatedWidth(layout.style(node, '::before'), layout, inner.lang),
				after = generatedWidth(layout.style(node, '::after'), layout, inner.lang),
				head = start + startEdge(child) + before,
				tail = end + endEdge(child) + after;
			if (!Number.isFinite(head) || !Number.isFinite(tail)) return 'mismatch';
			const barrier = inner.code || startEdge(child) + endEdge(child) + before + after > 0;
			add(node, { kind: 'edge', side: 'start', width: head, barrier });
			const reason = visit(node, child, inner);
			if (reason) return reason;
			add(node, { kind: 'edge', side: 'end', width: tail, barrier });
		}
	}
	const lang = language(element);
	const reason = visit(element, style, {
		code: element.matches('code,kbd,samp'),
		nowrap: 0,
		lang,
	});
	if (reason || !text.trim()) return reason ?? 'empty';
	// 段首编号由首行探针量出。段尾的生成内容跟着末字走，不能让它越过右缘。
	const suffix = layout.style(element, '::after');
	if (generates(suffix)) {
		// 计数器、图片和未定宽的行内块没有可可靠量出的文字或盒宽。
		if (
			suffix.display === 'inline'
				? suffix.content
						.replace(/"(?:[^"\\]|\\.)*"/gu, '')
						.replaceAll('/', '')
						.trim()
				: !/^inline-/u.test(suffix.display) || !suffix.width.endsWith('px')
		)
			return 'mismatch';
		const width = generatedWidth(suffix, layout, lang);
		if (!Number.isFinite(width)) return 'mismatch';
		if (width) {
			source.suffix = width;
			add(element, { kind: 'edge', side: 'end', width, barrier: true });
		}
	}
	return source;
}

/** 重读的一遍与上次内容、字体都一样，准备好的结果就能沿用。 */
export function same(a: Source | undefined, b: Source) {
	if (a?.fragments.length !== b.fragments.length) return false;
	return a.fragments.every((piece, i) => {
		const other = b.fragments[i] as Fragment;
		const keys = new Set([...Object.keys(piece), ...Object.keys(other)]) as Set<keyof Fragment>;
		// 这几项由字体和特性决定，不为了比较去量它。
		for (const key of ['fullWidth', 'ink', 'ligatures', 'rigid'])
			keys.delete(key as keyof Fragment);
		return a.features[i] === b.features[i] && [...keys].every((key) => piece[key] === other[key]);
	});
}

/** 每行在行框里靠哪边。两端对齐也算靠左：引擎的每一行都以换行标记收尾，浏览器不会再拉伸它。 */
export type Align = 'start' | 'center' | 'end';
export function alignOf({ textAlign }: CSSStyleDeclaration): Align {
	if (/center$/u.test(textAlign)) return 'center';
	return /right$|^end$/u.test(textAlign) ? 'end' : 'start';
}

/** 段落自己用 data-typeset 指定的排法。 */
export function modeOf(element: HTMLElement): Mode | undefined {
	const value = element.dataset.typeset;
	return value === 'justify' || value === 'ragged' || value === 'balance' ? value : undefined;
}
