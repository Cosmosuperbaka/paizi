import { cacheKey, type MeasureCache, MeasurementError } from '../metrics.ts';
import type { Mode, ParameterOverrides, Plan, PrepareOptions } from '../model.ts';
import {
	measuredUnits,
	type PreparedParagraph,
	planParagraph,
	prepareParagraph,
} from '../planner.ts';
import type { Layout, TextSpan } from './layout.ts';
import {
	type Align,
	alignOf,
	contentHeight,
	contentWidth,
	type Frame,
	frame,
	generates,
	indentOf,
	isolated,
	lastBlocked,
	modeOf,
	pixels,
	readSource,
	type Side,
	type SkipReason,
	type Source,
	same,
	startEdge,
} from './read.ts';
import { dress } from './split.ts';
import { watch } from './watch.ts';
import { type Owned, owner, scrub, write } from './write.ts';

export interface TypesetterOptions {
	/**
	 * 段落没有用 data-typeset 指定时的排法，默认两端对齐。可以按元素分别决定。居中、靠右的段落
	 * 不拉满，justify 自动换成 ragged。
	 */
	mode?: Mode | ((element: HTMLElement) => Mode);
	parameters?: ParameterOverrides;
	/** 西文断词，返回词内可断处的下标。省略时只认软连字符。 */
	hyphenate?: PrepareOptions['hyphenate'];
	/** 自选分词器。传 null 关闭分词和虚词偏好，行为与纯算法入口一致。 */
	words?: PrepareOptions['words'];
	/** 尽量排在一起的术语或专名，过长时仍可折行。 */
	terms?: PrepareOptions['terms'];
	/** 当成整块、不拆开的行内元素，例如公式的外层。图片、注音、表单控件与行内块不必列出。 */
	atoms?: string;
}
export interface Inspection {
	/** set 已接管；skipped 结构不适用，原因见 reason；waiting 选区还在段内，等选区离开。 */
	status: 'set' | 'skipped' | 'waiting';
	reason?: SkipReason;
	plan?: Plan;
	/** 写回后实测各行右缘与规划相差最多的像素。 */
	error?: number;
	/** 为消除误差重写了几次。 */
	rounds?: number;
}
export interface Typesetter {
	/** 立刻排好这些段落。已经排过的先还原再重读，内容改过也用它。 */
	typeset(elements: Iterable<HTMLElement>): void;
	/** 临时交回浏览器，保留准备结果。下次 typeset 或跟踪到变化时再排。选区离开后才拆节点。 */
	suspend(elements: Iterable<HTMLElement>): void;
	/** 还原成引擎动手之前的样子。正在跟踪的段落从此不动它，再调一次 typeset 才接着跟踪。 */
	reset(elements: Iterable<HTMLElement>): void;
	/**
	 * 跟踪范围内符合选择器的段落：先排视口附近，换宽、改字、增删、字体到齐、图片载入后自动重排。
	 * 只能跟踪当前窗口的文档。返回的函数停止跟踪并还原。
	 */
	watch(root: Document | ShadowRoot | HTMLElement, selector: string): () => void;
	/** 这一段排得怎么样。没有交给它、或者还没轮到的段落返回 undefined。 */
	inspect(element: HTMLElement): Inspection | undefined;
}

interface State {
	width: number;
	/** 排好时的内容盒高度，与各个整块的宽度。后来变了，就是内容自己变了。 */
	height?: number;
	atoms?: number[];
	/** 宽度、字体或内容变过，要重排。 */
	stale?: boolean;
	reason?: SkipReason;
	source?: Source;
	frame?: Frame;
	/** 旁边有浮动。 */
	beside?: boolean;
	align?: Align;
	mode?: Mode;
	prepared?: PreparedParagraph;
	/** 没有接管的段落当时的文字，内容变过才值得再试。 */
	text?: string;
	/** 准备时的字体批次，字体变过以后要重新准备。 */
	epoch?: number;
	plan?: Plan;
	corrections?: number[];
	/** 本轮已有哪几行实测放不下，重断时不能再走回先前的断法。 */
	reserved?: number[];
	written?: ReturnType<typeof write>;
	error?: number;
	rounds: number;
}
interface Draft {
	element: HTMLElement;
	style: CSSStyleDeclaration;
	width: number;
	/** 首行缩进。写的途中再去读计算样式，每读一次都要重算。 */
	indent: number;
	/** 段首有样式生成的内容，第一行从它后面开始。 */
	prefixed?: boolean;
}
interface Item extends Omit<Draft, 'width'> {
	state: State;
}

/** 量浮动旁边的行时，比眼下的行数多备几行。 */
const spareRows = 3;
/** 右缘差到这个程度才值得重写；再小肉眼看不出。 */
const visible = 0.2;
/** 差出半个字就不是量宽的误差，是旁边有引擎不知道的东西。宁可还原，也不让文字冒出版心。 */
const broken = 0.5;

/**
 * 读者选着这一段的字，或者正在里面打字。动了节点，选区和光标就乱了。内容被页面改过的例外：
 * 旧的文字还留在里面，不能等。
 */
function occupied(element: HTMLElement, touched: boolean) {
	const root = element.getRootNode() as ShadowRoot & { getSelection?(): Selection | null };
	const selection = root.getSelection?.() ?? element.ownerDocument.getSelection();
	if (!selection?.rangeCount) return false;
	const inside = element.contains(selection.anchorNode) || element.contains(selection.focusNode);
	if (inside && element.isContentEditable) return true;
	return !touched && !selection.isCollapsed && (inside || selection.containsNode(element, true));
}

const byPosition = (a: { element: Element }, b: { element: Element }) =>
	a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;

/**
 * 一个字体管哪些字。中文网页字体常按 unicode-range 拆成上百份，用到哪份才下载哪份，后来的一份
 * 到了，没有字要它画的段落不必跟着重排。
 */
function coverage({ family, unicodeRange }: FontFace) {
	const name = family.replace(/^["']|["']$/gu, '').toLowerCase();
	const ranges = [...unicodeRange.matchAll(/U\+([\da-f]+)(?:-([\da-f]+))?/giu)].map(
		([, from, to = from]) => `\\u{${from}}-\\u{${to}}`,
	);
	return {
		used: (id: string) => id.toLowerCase().includes(name),
		chars: new RegExp(`[${ranges.join('')}]`, 'u'),
	};
}

export function controller(options: TypesetterOptions, layout: Layout): Typesetter {
	const terms = options.terms?.length ? Object.freeze([...options.terms]) : undefined;
	let measureCache: MeasureCache = new Map();
	/** 已经按真实版面复核过的字宽。 */
	let verified = new Set<string>();
	let epoch = 0;
	const states = new WeakMap<HTMLElement, State>();
	/** 每一段被几处 watch 跟踪着。 */
	const tracked = new WeakMap<HTMLElement, number>();
	const self = {};
	const waiting = new Map<HTMLElement, ((element: HTMLElement) => void) | undefined>();

	function release() {
		const manual: HTMLElement[] = [];
		for (const [element, retry] of waiting) {
			if (occupied(element, touched(element))) continue;
			cancel(element);
			if (retry) retry(element);
			else manual.push(element);
		}
		if (manual.length) batch(manual);
	}
	function cancel(element: HTMLElement) {
		if (waiting.delete(element) && !waiting.size)
			document.removeEventListener('selectionchange', release);
	}
	function waitForSelection(element: HTMLElement, retry?: (element: HTMLElement) => void) {
		if (!waiting.size) document.addEventListener('selectionchange', release);
		waiting.set(element, retry);
	}
	const touched = (element: HTMLElement) => !!states.get(element)?.written?.touched();
	function restore(element: Owned) {
		const state = states.get(element);
		if (!state?.written) return;
		state.written.undo();
		delete state.written;
		delete element[owner];
	}
	/** 只撤样式仍会留下分开的文字，影响字偶、取整和行内盒边界。没有选区时直接恢复原节点。 */
	function suspend(element: HTMLElement) {
		const state = states.get(element);
		if (!state) return;
		state.stale = true;
		if (!state.written) return;
		if (occupied(element, touched(element))) {
			element.dataset.pz = 'stale';
			waitForSelection(element, suspend);
			return;
		}
		restore(element);
		state.text = element.textContent;
		delete state.plan;
		delete state.frame;
		delete state.corrections;
	}
	function reset(elements: Iterable<HTMLElement>) {
		for (const element of elements) {
			cancel(element);
			restore(element);
			states.delete(element);
		}
	}
	function prepare(state: State) {
		try {
			state.prepared = prepareParagraph(state.source?.fragments ?? [], {
				measureCache,
				...(options.words !== undefined && { words: options.words }),
				...(terms && { terms }),
				...(options.parameters && { parameters: options.parameters }),
				...(options.hyphenate && { hyphenate: options.hyphenate }),
			});
			state.epoch = epoch;
			return true;
		} catch (error) {
			if (!(error instanceof MeasurementError)) throw error;
			delete state.prepared;
			state.reason = 'mismatch';
			return false;
		}
	}
	function plan(state: State, keep?: Plan) {
		const { prepared, frame, mode } = state;
		if (!prepared || !frame || !mode) return;
		state.plan = planParagraph(
			prepared,
			{ ...frame, mode },
			keep && state.corrections ? { keep, corrections: state.corrections } : {},
		);
	}
	/**
	 * 补偿以后压到底也放不下的行，断行时就估窄了：同一个字换了上下文，字形会变。把这一行收窄
	 * 补偿的那么多，重新断过，再按原来的宽度拉满。
	 */
	function rebreak(state: State, before: Plan | undefined) {
		const { plan: now, prepared, frame, mode, corrections } = state;
		if (!now || !prepared || !frame || !mode) return;
		const tight = now.lines.map(
			({ overflow }, line) => !!overflow && !before?.lines[line]?.overflow,
		);
		if (!tight.includes(true)) return;
		// 一处换行会把误差挪到另一行。只顾新的一处，两套断法就会来回交替。
		state.reserved ??= [];
		const reserved = state.reserved;
		const widths = now.lines.map(({ available }, line) => {
			if (tight[line]) reserved[line] = Math.max(reserved[line] ?? 0, corrections?.[line] ?? 0);
			return Math.max(0, available - (reserved[line] ?? 0));
		});
		const keep = planParagraph(prepared, {
			starts: frame.starts,
			widths: [...widths, frame.widths.at(-1) ?? 0],
			mode,
		});
		state.plan = planParagraph(prepared, { ...frame, mode }, { keep });
		delete state.corrections;
	}
	function put({ element, state }: Item) {
		if (!state.plan || !state.source) return false;
		const wide = state.plan.lines.find((line) => line.overflow);
		// 断不开的词、图片或公式比整栏还宽时，也不能用 nowrap 把超宽写死在页面上。
		if (wide) {
			state.reason = wide.available < state.width - 1 && state.beside ? 'float' : 'narrow';
			return false;
		}
		state.written = write(element, state.plan, state.source);
		(element as Owned)[owner] = self;
		return true;
	}

	/** 内容盒左缘与显示比例。祖先正在做缩放动画时，量到的距离要按比例折回。 */
	function origin(element: HTMLElement) {
		const box = layout.box(element);
		const ratio = layout.scale(element, box.width);
		return { left: box.left + startEdge(layout.style(element)) * ratio, ratio };
	}
	const tolerance = (element: HTMLElement) =>
		Number.parseFloat(layout.style(element).fontSize) * broken;
	/** 各行实际右缘减去规划右缘。原文换行和末行可以短，只在越界时校正。 */
	function errors(element: HTMLElement, state: State) {
		const { written, plan, frame, align } = state;
		if (!written || !plan || !frame) return [];
		const result = plan.lines.map(() => 0);
		const { left, ratio } = origin(element);
		for (const { line, marker } of written.breaks) {
			const row = plan.lines[line];
			if (!row) continue;
			const at = Math.min(line, frame.starts.length - 1),
				spare = (frame.widths[at] ?? 0) - row.used,
				start =
					(frame.starts[at] ?? 0) + spare * { start: 0, center: 0.5, end: 1 }[align ?? 'start'];
			const end = (layout.lineEnd(marker) - left) / ratio - start;
			const error = end - row.used - (row.hyphen ? row.hyphen.outdent : row.outdent);
			// 居中、靠右时浏览器自己会摆正每一行，差一点不必管。
			const slight = align !== 'start' && Math.abs(error) <= tolerance(element);
			if (!slight) result[line] = Number.isFinite(error) ? error : Infinity;
		}
		for (const [line, row] of plan.lines.entries()) {
			if (row.break === 'wrap' || !row.used) continue;
			const node =
				row.break === 'source' ? state.source?.nodes[row.end.fragment - 1] : written.last();
			if (!node) continue;
			const point =
				row.break === 'source' && node instanceof Element
					? layout.lineEnd(node)
					: layout.lastEnd(node);
			if (point === undefined) continue;
			const at = Math.min(line, frame.starts.length - 1);
			const suffix = row.break === 'end' ? (state.source?.suffix ?? 0) : 0;
			const end = (point - left) / ratio - (frame.starts[at] ?? 0) - row.outdent + suffix;
			if (!Number.isFinite(end)) result[line] = Infinity;
			else if (end > row.available + visible) result[line] = end - row.used;
		}
		return result;
	}
	const worst = (values: readonly number[]) =>
		values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
	const hopeless = (element: HTMLElement, state: State) => (state.error ?? 0) > tolerance(element);

	/**
	 * 把这些段落里还没复核过的词与字按真实版面量一遍，有出入就改正缓存，返回用到了它们的段落。
	 * 段落此时都已还原。
	 */
	function learn(items: readonly Item[]) {
		const spans: (TextSpan & { key: string; text: string; extra: number; scale: number })[] = [];
		const uses = items.map(({ element, state }) => {
			const ids: string[] = [];
			const scale = layout.scale(element, layout.box(element).width);
			// 段首单独改过样子的字，量到的宽度不能记到别处同一个字的头上；首字母大写的词拆开以后，
			// 有的浏览器认错词头，量到的也不准。
			let initial = !!state.source?.initial;
			for (const { text, style, start } of state.prepared ? measuredUnits(state.prepared) : []) {
				if (initial || style.whole) {
					initial &&= !/[^\p{P}]/u.test(text);
					continue;
				}
				const key = cacheKey(style),
					id = `${key}/${text}`,
					node = state.source?.nodes[start.fragment],
					end = start.offset + text.length;
				ids.push(id);
				if (verified.has(id) || !(node instanceof Text) || end > node.length) continue;
				verified.add(id);
				const extra = (style.tracking ?? 0) * [...text].length;
				spans.push({ node, start: start.offset, end, key, text, extra, scale: scale || 1 });
			}
			return { state, ids };
		});
		const undo = items.map(({ element }) => dress(element, 'pz-set'));
		let widths: number[];
		try {
			widths = layout.textWidths(spans);
		} finally {
			for (const undress of undo) undress();
		}
		const changed = new Set<string>();
		spans.forEach(({ key, text, extra, scale }, i) => {
			const width = (widths[i] ?? 0) / scale - extra,
				known = measureCache.get(key)?.get(text);
			if (
				known === undefined ||
				!Number.isFinite(width) ||
				!(width > 0) ||
				Math.abs(width - known) < 0.02
			)
				return;
			measureCache.get(key)?.set(text, width);
			changed.add(`${key}/${text}`);
		});
		return new Set(
			uses.filter(({ ids }) => ids.some((id) => changed.has(id))).map(({ state }) => state),
		);
	}

	/** 样式表没有生效时，加上类名也照样折行。 */
	function misfit(element: HTMLElement): SkipReason {
		const undress = dress(element, 'pz-set'),
			{ whiteSpace } = layout.style(element);
		undress();
		return whiteSpace === 'nowrap' ? 'mismatch' : 'stylesheet';
	}

	/** 写好以后量右缘，有出入就校正字宽、逐行补偿或者换个地方断，最多重写五次。 */
	function settle(items: readonly Item[]) {
		// 单行段落没有换行标记，不能靠行尾误差发现漏引样式。先一起读完，再一起还原。
		const bare: Item[] = [];
		let wrong = items.filter((item) => {
			if (layout.style(item.element).whiteSpace === 'nowrap') return true;
			bare.push(item);
			return false;
		});
		for (const { element, state } of bare) {
			restore(element);
			state.reason = 'stylesheet';
		}
		for (let round = 0; round < 5 && wrong.length; round++) {
			const failing = wrong.flatMap((item) => {
				const values = errors(item.element, item.state);
				item.state.error = worst(values);
				return item.state.error > visible ? [{ ...item, values }] : [];
			});
			for (const { element, state } of failing) {
				restore(element);
				state.rounds++;
			}
			// 先认为是字宽不准：改对缓存，断行也重新算。仍有出入时只补偿这几行。
			const learned = !round && failing.length ? learn(failing) : undefined;
			for (const { element, state, values } of failing) {
				if (learned?.has(state)) {
					if (prepare(state)) plan(state);
				} else if (hopeless(element, state)) state.reason = misfit(element);
				else {
					const before = state.plan;
					state.corrections = values.map((value, line) => (state.corrections?.[line] ?? 0) + value);
					plan(state, before);
					rebreak(state, before);
				}
			}
			wrong = failing.filter((item) => !item.state.reason && put(item));
		}
		for (const { element, state } of wrong) {
			const remaining = errors(element, state);
			state.error = worst(remaining);
			if (
				remaining.some((error, i) => {
					const line = state.plan?.lines[i];
					return line && error + line.used > line.available + 0.3;
				})
			)
				state.reason = 'mismatch';
		}
		for (const { element, state } of wrong) {
			if (!state.reason && !hopeless(element, state)) continue;
			restore(element);
			state.reason = misfit(element);
		}
	}

	/** 照量到的两头重新规划并写回；旁边窄得放不下字就放弃。 */
	function arrange(item: Item, sides?: readonly Side[]) {
		const { element, state, indent } = item;
		restore(element);
		delete state.corrections;
		delete state.reserved;
		const size = frame(indent, state.width, sides);
		if (!size) {
			state.reason = sides ? 'float' : 'narrow';
			return false;
		}
		state.frame = size;
		state.beside = !!sides && blocked(item, sides);
		if (!state.prepared && !prepare(state)) return false;
		plan(state);
		return put(item);
	}
	/** 在段首垫几行空行，量出各行两头离内容盒左缘多远，以及一行空行有多高。 */
	function survey(items: readonly (Item & { heights: readonly number[] })[]) {
		const rows = layout.probe(
			items.map(({ element, state, heights, prefixed = false }) => ({
				element,
				after: state.source?.floats.at(-1),
				heights,
				prefixed,
			})),
		);
		return items.map(({ element }, i) => {
			const { left, ratio } = origin(element);
			const [first, second] = rows[i] ?? [];
			return {
				sides: (rows[i] ?? []).map((row) => ({
					start: (row.left - left) / ratio,
					end: (row.right - left) / ratio,
				})),
				line: ((second?.top ?? 0) - (first?.top ?? 0)) / ratio,
			};
		});
	}
	/** 排的时候以为的两头，和现在量到的一样。 */
	const agrees = ({ frame, plan }: State, sides: readonly Side[]) =>
		sides.slice(0, plan?.lines.length).every(({ start, end }, line) => {
			const at = Math.min(line, (frame?.starts.length ?? 1) - 1),
				from = frame?.starts[at] ?? 0;
			return Math.abs(start - from) < 0.5 && Math.abs(end - from - (frame?.widths[at] ?? 0)) < 0.5;
		});
	/** 各行实际多高。后面多垫几行空行，重排以后可能多出一两行。 */
	function heights(items: readonly Item[]) {
		const tops = layout.tops(
			items.map(({ element, state: { source, plan, written } }) => {
				const markers = new Map(written?.breaks.map(({ line, marker }) => [line, marker]));
				return {
					element,
					after: source?.floats.at(-1),
					ends: (plan?.lines.slice(0, -1) ?? []).flatMap(({ end }, line) => {
						// 原文自己的换行不插标记，它是下一行开头的前一个片段。
						const node = markers.get(line) ?? source?.nodes[end.fragment - 1];
						return node ? [node] : [];
					}),
				};
			}),
		);
		return tops.map((rows, i) => {
			const { ratio } = origin((items[i] as Item).element);
			return [
				...rows.slice(1).map((top, line) => (top - (rows[line] ?? top)) / ratio),
				...blank(spareRows),
			];
		});
	}
	const blank = (count: number): number[] => Array(count).fill(0);
	/**
	 * 旁边有浮动、彼此互不影响的段落。先当每一行都和空行一样高，量出各行的两头照着排；哪一行
	 * 更高，下面各行离浮动的远近就变了，按实际行高再量，直到排的时候以为的与实际的一样。
	 */
	function around(items: readonly Item[]) {
		let rest = items.map((item) => {
			const { element, style } = item,
				height = layout.box(element).height / origin(element).ratio,
				lineHeight = pixels(style.lineHeight) || pixels(style.fontSize) * 1.2;
			return { ...item, heights: blank(Math.ceil(height / lineHeight) + spareRows) };
		});
		for (let round = 0; round < 5 && rest.length; round++) {
			const measured = survey(rest);
			const now = rest.map((item, i) => ({ ...item, ...(measured[i] as (typeof measured)[0]) }));
			/** 每一行都和空行一样高，量到的就是准的。 */
			const even = ({ state, style, line }: (typeof now)[number]) =>
				Math.abs((contentHeight(style) ?? 0) - (state.plan?.lines.length ?? 0) * line) < 0.5;
			const fits = new Set(now.filter(({ state, sides }) => round && agrees(state, sides)));
			const placed = now.filter((item) => {
				if (fits.has(item)) return true;
				if (round) item.state.rounds++;
				return arrange(item, item.sides);
			});
			const ready = placed.filter((item) => fits.has(item) || even(item)),
				rounds = ready.map(({ state }) => state.rounds);
			settle(ready);
			// 校正字宽时断行也会改，高的那一行可能换了位置。
			const redone = ready.filter(
				(item, i) => !item.state.reason && item.state.rounds !== rounds[i] && !even(item),
			);
			const next = [...placed.filter((item) => !ready.includes(item)), ...redone],
				actual = heights(next);
			rest = next.map((item, i) => ({ ...item, heights: actual[i] ?? [] }));
		}
		for (const { element, state } of rest) {
			restore(element);
			state.reason = 'float';
		}
	}
	/** 浏览器自己排的第一行没有占满，旁边就可能有浮动。 */
	function hindered({ element, style, width, indent }: Draft) {
		const row = layout.firstRow(element);
		if (!row) return false;
		const { left, ratio } = origin(element);
		const before = (row.left - left) / ratio - indent,
			after = width - (row.right - left) / ratio;
		// 有的浏览器把一段文字的外框取整到整像素。
		const slack = 1.5,
			align = alignOf(style);
		if (align === 'center') return Math.abs(before - after) > slack;
		const [near, far] = align === 'end' ? [after, before] : [before, after];
		return near > slack || (row.wrapped && far > slack);
	}

	function batch(elements: Iterable<HTMLElement>, retry?: (element: HTMLElement) => void) {
		const ready: HTMLElement[] = [];
		for (const element of new Set(elements)) {
			if (occupied(element, touched(element))) {
				waitForSelection(element, retry);
				continue;
			}
			cancel(element);
			const state = states.get(element);
			if (retry && state && !state.stale && state.width === contentWidth(layout.style(element)))
				continue;
			const { [owner]: other } = element as Owned;
			if (other && other !== self) {
				const text = element.textContent;
				states.set(element, { width: 0, rounds: 0, reason: 'taken', text });
				continue;
			}
			if (state?.written) restore(element);
			else scrub(element);
			ready.push(element);
		}
		// 先整批撤回成原文，再一起量、读、写。量宽时也不能留下会改变原生折行的盒子。
		const known = new Map<Element, number>();
		const drafts = ready.map((element) => {
			const previous = states.get(element),
				style = layout.style(element),
				width = contentWidth(style);
			previous?.source?.nodes.forEach((node, i) => {
				if (previous.source?.fragments[i]?.kind === 'atom')
					known.set(node as Element, layout.atomWidth(node as Element));
			});
			const draft = { element, style, width, indent: indentOf(style, width) };
			// 第一行没有占满，也可能是段首有样式生成的编号。
			const aside = width > 0 && hindered(draft),
				prefixed = aside && generates(layout.style(element, '::before'));
			return { ...draft, prefixed, previous, aside, alone: isolated(style) };
		});
		const reader: Layout = {
			...layout,
			atomWidth: (element) => known.get(element) ?? layout.atomWidth(element),
		};
		const pending: Item[] = [],
			alone: Item[] = [],
			beside = new Set<Item>(),
			suspects: Item[] = [];
		for (const { element, previous, style, width, indent, prefixed, ...draft } of drafts) {
			const state: State = { width, rounds: 0 };
			states.set(element, state);
			if (!element.isConnected || !(width > 0) || !layout.measurable) {
				state.reason = !layout.measurable ? 'mismatch' : 'narrow';
				continue;
			}
			const source = readSource(element, style, reader, options.atoms);
			if (typeof source === 'string') {
				state.reason = source;
				continue;
			}
			state.source = source;
			if (previous?.prepared && previous.epoch === epoch && same(previous.source, source)) {
				state.prepared = previous.prepared;
				state.epoch = epoch;
			}
			state.align = alignOf(style);
			state.mode =
				modeOf(element) ??
				(typeof options.mode === 'function' ? options.mode(element) : (options.mode ?? 'justify'));
			// 居中、靠右的段落两端对齐没有意义。
			if (state.align !== 'start' && state.mode === 'justify') state.mode = 'ragged';
			const item = { element, state, style, indent, prefixed };
			pending.push(item);
			if (source.floats.length) {
				if (draft.alone) alone.push(item);
				else beside.add(item);
			} else if (draft.aside && (prefixed || !draft.alone)) suspects.push(item);
		}
		glance(suspects).forEach((sides, i) => {
			const item = suspects[i] as Item;
			if (blocked(item, sides)) beside.add(item);
			else if (item.prefixed) alone.push(item);
		});
		settle(pending.filter((item) => !alone.includes(item) && !beside.has(item) && arrange(item)));
		around(alone);
		// 前面挨着浮动的还没排，后面的都不在最后的位置上，这时候对不上不算数，轮到它再排。
		for (const item of beside.size ? pending : []) {
			if (item.state.reason !== 'mismatch' || alone.includes(item)) continue;
			delete item.state.reason;
			beside.add(item);
		}
		// 旁边有浮动的按先后一段一段来：前面的排好了，后面的离浮动多远才定得下来。
		// 后面那段也可能跟着挪到浮动旁边，一直核对到旁边什么都没有为止。
		let next = false;
		for (const item of beside.size ? pending.sort(byPosition) : []) {
			if (alone.includes(item)) continue;
			if (!beside.has(item)) {
				if (!next || item.state.reason) continue;
				next = blocked(item, glance([item])[0] ?? []);
				if (!next) continue;
			}
			around([item]);
			next = true;
		}
		for (const { element } of drafts) {
			const state = states.get(element);
			if (state?.reason) state.text = element.textContent;
		}
		for (const { state, style } of pending) {
			if (state.reason) continue;
			const height = contentHeight(style);
			if (height !== undefined) state.height = height;
			state.atoms = atomWidths(state);
		}
	}
	/** 只看第一行旁边有没有浮动。段首有编号时第一行本来就从后面开始，再看一行才分得清。 */
	const glance = (items: readonly Item[]) =>
		survey(items.map((item) => ({ ...item, heights: blank(item.prefixed ? 2 : 1) }))).map(
			({ sides }) => sides,
		);
	const blocked = ({ state: { width }, indent, prefixed }: Item, sides: readonly Side[]) => {
		const shown = sides.map((side, i) => (prefixed && !i ? { ...side, start: 0 } : side));
		return lastBlocked(shown, indent, width) >= 0;
	};
	const atomWidths = ({ source }: State) =>
		(source?.nodes ?? []).flatMap((node, i) =>
			source?.fragments[i]?.kind === 'atom' ? [layout.atomWidth(node as Element)] : [],
		);

	return {
		typeset: (elements) => batch(elements),
		suspend(elements) {
			for (const element of elements) {
				cancel(element);
				suspend(element);
			}
		},
		reset,
		watch: (root, selector) =>
			watch(root, selector, layout, {
				batch,
				hold: (element) => tracked.set(element, (tracked.get(element) ?? 0) + 1),
				free(elements) {
					for (const element of elements) {
						const left = (tracked.get(element) ?? 1) - 1;
						tracked.set(element, left);
						if (!left) reset([element]);
					}
				},
				changed(element) {
					const state = states.get(element);
					if (!state) return false;
					return state.written ? touched(element) : state.text !== element.textContent;
				},
				size: (element) => states.get(element),
				expire: suspend,
				resized(element) {
					const state = states.get(element);
					if (!state?.written || state.stale) return false;
					const now = atomWidths(state);
					return !!state.atoms?.some((width, i) => Math.abs(width - (now[i] ?? 0)) > 0.05);
				},
				moved(elements, float) {
					const list = [...elements].map((element) => ({ element }));
					if (!float && !list.some(({ element }) => states.get(element)?.beside)) return [];
					list.sort(byPosition);
					const { DOCUMENT_POSITION_FOLLOWING, DOCUMENT_POSITION_CONTAINS } = Node;
					const mask = DOCUMENT_POSITION_FOLLOWING | DOCUMENT_POSITION_CONTAINS;
					const after =
						float && list.find(({ element }) => float.compareDocumentPosition(element) & mask);
					const items = list.flatMap((entry, i) => {
						const { element } = entry,
							state = states.get(element),
							previous = list[i - 1];
						const near =
							entry === after ||
							state?.beside ||
							(previous && states.get(previous.element)?.beside);
						if (!near || !state?.written || state.stale) return [];
						const style = layout.style(element),
							prefixed = generates(layout.style(element, '::before'));
						return [{ element, state, style, prefixed, indent: indentOf(style, state.width) }];
					});
					const actual = heights(items);
					return survey(items.map((item, i) => ({ ...item, heights: actual[i] ?? [0] }))).flatMap(
						({ sides }, i) => {
							const { element, state } = items[i] as Item;
							return agrees(state, sides) ? [] : [element];
						},
					);
				},
				forget(elements, faces) {
					const late = faces.map(coverage);
					// 几处跟踪会各来问一次，丢过的不必再丢。
					if ([...measureCache.keys()].some((id) => late.some(({ used }) => used(id)))) {
						measureCache = new Map();
						verified = new Set();
						layout.forget();
						epoch++;
					}
					return [...elements].filter((element) =>
						states
							.get(element)
							?.source?.fragments.some(
								(item) =>
									item.kind === 'text' &&
									late.some(({ used, chars }) => used(item.font.id) && chars.test(item.text)),
							),
					);
				},
			}),
		inspect(element) {
			if (waiting.has(element)) return { status: 'waiting' };
			const state = states.get(element);
			if (!state || state.stale) return;
			if (state.reason) return { status: 'skipped', reason: state.reason };
			return {
				status: 'set',
				rounds: state.rounds,
				...(state.plan && { plan: state.plan }),
				...(state.error !== undefined && { error: state.error }),
			};
		},
	};
}
