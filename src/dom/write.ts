import type { Fragment, Plan, Position, Run } from '../model.ts';
import type { Source } from './read.ts';
import { dress } from './split.ts';

const px = (value: number) => `${Number(value.toFixed(4))}px`;
/** 量版面时临时插进段落的元素。 */
const probes = '.pz-pin,.pz-rows';

function space({ style }: HTMLElement, run: Run, plan: Plan, features = '') {
	const piece = plan.fragments[run.start.fragment];
	const own = piece?.kind === 'text' ? piece : undefined;
	// 行内样式会盖掉继承来的字距与词距，页面自己的那份要加回去。
	if (run.letter) {
		style.letterSpacing = px(run.letter + (own?.tracking ?? 0));
		style.fontFeatureSettings = features;
	}
	if (run.word) style.wordSpacing = px(run.word + (own?.spacing ?? 0));
	if (run.before) style.marginInlineStart = px(run.before);
}

/** 行尾的空格从哪里开始，可能还在前面的行内元素里。 */
function trailing(end: Position, fragments: readonly Fragment[]) {
	let result: Position | undefined;
	for (let fragment = end.fragment; fragment >= 0; fragment--) {
		const item = fragments[fragment] as Fragment,
			own = fragment === end.fragment;
		if (item.kind === 'text') {
			const text = own ? item.text.slice(0, end.offset) : item.text,
				offset = text.replace(/[ \t\r\n\f]+$/u, '').length;
			if (offset < text.length) result = { fragment, offset };
			if (offset) break;
		} else if (!own && item.kind !== 'edge') break;
	}
	return result;
}

/**
 * 拆开的一个文字节点。原节点留在原处、清空，文字挪到后面的替身里再拆：框架还握着原节点，
 * 要靠它改字、删除，或者在它前面插入别的内容。
 */
interface Cut {
	node: Text;
	text: string;
	/** 紧跟着原节点的空节点。normalize() 会把两个一起去掉，框架只会删掉自己的那个。 */
	twin: Text;
	/** 拆成的几段。第一个排在最前面，其余从后往前。 */
	pieces: [Text, ...Text[]];
}

/** 并回去时以页面上现在的内容为准。 */
function join({ node, twin, pieces }: Cut, rewritten: boolean, editable: boolean) {
	const [first, ...rest] = pieces;
	const list = [twin, first, ...rest.reverse()];
	const held = !!node.parentNode;
	// 原节点代表整段原文：别人改写了它，或者单独拿走了它，拆出来的几段就都过时了。
	// 编辑中的段落里没有这层意思，浏览器删改的只是光标所在的那一段。
	if (!editable && (rewritten || node.data || (!held && twin.parentNode))) {
		for (const piece of list) piece.remove();
		return;
	}
	const moved = !editable && held && node.nextSibling !== twin;
	let head = held ? node : undefined;
	for (const piece of list) {
		if (!piece.parentNode) continue;
		// 中间隔着别人放进来的东西，就各留各的位置。
		if (head && (moved || head.nextSibling === piece)) {
			if (piece.length) head.appendData(piece.data);
			piece.remove();
		} else head = piece;
	}
}

/**
 * 把规划写进段落：每串间距包一个 span，每个行尾插一个空的换行标记。只拆分文字节点、插入元素。
 */
export function write(
	element: HTMLElement,
	plan: Plan,
	{ nodes, features, boxes, fragments }: Source,
) {
	const undress = [dress(element, 'pz-set'), ...boxes.map((box) => dress(box, 'pz-atom'))];
	const document = element.ownerDocument;
	const breaks: { line: number; marker: HTMLElement }[] = [];
	const spans: HTMLElement[] = [];
	const cuts = new Map<number, Cut>();
	const previous = element.getAttribute('data-pz');
	element.dataset.pz = 'set';
	/** 这个片段还没有拆走的前半段。 */
	const head = (index: number) => cuts.get(index)?.pieces[0] ?? (nodes[index] as Text);
	/** 从 offset 处拆开，返回后一半；从头开始就是余下的整段。 */
	function cut(index: number, offset: number) {
		let entry = cuts.get(index);
		if (!entry) {
			const node = nodes[index] as Text,
				{ text } = fragments[index] as { text: string };
			const [twin, body] = [document.createTextNode(''), document.createTextNode(text)];
			node.after(twin, body);
			node.data = '';
			entry = { node, text, twin, pieces: [body] };
			cuts.set(index, entry);
		}
		if (!offset) return entry.pieces[0];
		const tail = entry.pieces[0].splitText(offset);
		entry.pieces.push(tail);
		return tail;
	}
	function wrap(text: Text, name: string) {
		const span = document.createElement('span');
		span.className = name;
		text.before(span);
		span.append(text);
		spans.push(span);
		return span;
	}
	// 从后往前写，前面的偏移才不会因为拆分而失效。
	for (let row = plan.lines.length - 1; row >= 0; row--) {
		const line = plan.lines[row] as Plan['lines'][number];
		if (line.break === 'wrap') {
			const { fragment, offset } = line.end;
			const node = nodes[fragment];
			const marker = document.createElement('span');
			marker.className = line.hyphen ? 'pz-break pz-hyphen' : 'pz-break';
			if (offset && node instanceof Text) {
				if (offset < head(fragment).length) cut(fragment, offset);
				head(fragment).after(marker);
			} else node?.before(marker);
			breaks.push({ line: row, marker });
			const gap = trailing(line.end, fragments);
			if (gap) wrap(cut(gap.fragment, gap.offset), 'pz-run pz-gap');
		}
		for (const run of [...line.runs].reverse()) {
			const { fragment, offset } = run.start;
			if (!(nodes[fragment] instanceof Text)) continue;
			if (run.end.offset < head(fragment).length) cut(fragment, run.end.offset);
			const names = ['pz-run', run.fullWidth && 'pz-full', run.unkerned && 'pz-apart'];
			const span = wrap(cut(fragment, offset), names.filter(Boolean).join(' '));
			space(span, run, plan, line.tracking ? features[fragment] : '');
		}
	}
	/** 写好以后别人又动过这一段。 */
	let changed = false;
	const rewritten = new Set<Node>();
	const note = (records: readonly MutationRecord[]) => {
		for (const { type, target, addedNodes, removedNodes } of records) {
			if (type === 'characterData') rewritten.add(target);
			else if (
				[...addedNodes, ...removedNodes].every(
					(node) => node instanceof Element && node.matches(probes),
				)
			)
				continue;
			changed = true;
		}
	};
	const guard = new MutationObserver(note);
	guard.observe(element, { subtree: true, childList: true, characterData: true });
	function touched() {
		note(guard.takeRecords());
		return changed;
	}
	/** 末行没有换行标记，取最后画出来的那截。倒序拆字时第一刀留下的正是末尾。 */
	function last() {
		for (let i = fragments.length - 1; i >= 0; i--) {
			const part = fragments[i],
				node = nodes[i];
			if (part?.kind === 'break') return;
			if (part?.kind === 'text' && part.text.trim()) {
				const pieces = cuts.get(i)?.pieces;
				return pieces?.[1] ?? pieces?.[0] ?? node;
			}
			if (
				part?.kind === 'atom' ||
				(part?.kind === 'edge' && part.side === 'end' && part.width && node !== element)
			)
				return node;
		}
	}
	return {
		breaks,
		last,
		touched,
		/** 去掉写进去的东西。没有别人动过时逐字节还原，动过就留下现在的内容。 */
		undo() {
			touched();
			guard.disconnect();
			for (const { marker } of breaks) marker.remove();
			for (const span of spans) span.replaceWith(...span.childNodes);
			for (const entry of cuts.values()) {
				if (changed) {
					join(entry, rewritten.has(entry.node), element.isContentEditable);
					continue;
				}
				for (const piece of [entry.twin, ...entry.pieces]) piece.remove();
				entry.node.data = entry.text;
			}
			for (const restore of undress) restore();
			if (previous === null) delete element.dataset.pz;
			else element.setAttribute('data-pz', previous);
		},
	};
}

/** 哪个排版器接管着这一段，记在元素上，页面里有几份脚本也认得出。克隆出来的元素没有这一项。 */
export const owner = Symbol.for('paizi');
export type Owned = HTMLElement & { [owner]?: object };

/** 克隆或存成 HTML 的段落还带着排版的痕迹，却没有人记得原样，只能清成普通的段落。 */
export function scrub(element: HTMLElement) {
	// 页面自己也可能用了同名类或属性。只清理明确带着整段排版标记的副本。
	if (!element.matches('.pz-set:is([data-pz="set"],[data-pz="stale"])')) return;
	const left = [...element.querySelectorAll(`.pz-run,.pz-break,${probes}`)].filter((node) => {
		const host = node.closest<Owned>('[data-pz]');
		return host === element && !host[owner];
	});
	const parents = new Set<Node>([element]);
	for (const node of left) {
		if (node.parentNode) parents.add(node.parentNode);
		node.replaceWith(...(node.matches('.pz-run') ? node.childNodes : []));
	}
	for (const parent of parents) {
		for (const child of [...parent.childNodes]) {
			const before = child.previousSibling;
			if (!(child instanceof Text) || !(before instanceof Text)) continue;
			before.appendData(child.data);
			child.remove();
		}
	}
	for (const node of [element, ...element.querySelectorAll('.pz-atom')]) {
		node.classList.remove('pz-set', 'pz-atom');
		if (!node.classList.length) node.removeAttribute('class');
	}
	delete element.dataset.pz;
}
