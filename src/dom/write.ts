import type { Plan, Run } from '../model.ts';
import type { Source } from './read.ts';
import { dress, split } from './split.ts';

const px = (value: number) => `${Number(value.toFixed(4))}px`;

function styled(span: HTMLElement, run: Run, plan: Plan) {
	const piece = plan.fragments[run.start.fragment];
	const own = piece?.kind === 'text' ? piece : undefined;
	span.className = run.fullWidth ? 'pz-run pz-full' : 'pz-run';
	// 行内样式会盖掉继承来的字距与词距，页面自己的那份要加回去。
	if (run.letter) span.style.letterSpacing = px(run.letter + (own?.tracking ?? 0));
	if (run.word) span.style.wordSpacing = px(run.word + (own?.spacing ?? 0));
	if (run.before) span.style.marginInlineStart = px(run.before);
}

/**
 * 把规划写进段落：每串间距包一个 span，每个行尾插一个空的换行标记。只拆分文本节点、
 * 插入元素，不替换原有节点，返回的函数按相反顺序全部还原。
 */
export function write(element: HTMLElement, plan: Plan, { nodes, boxes }: Source) {
	const undo = [dress(element, 'pz-set'), ...boxes.map((box) => dress(box, 'pz-atom'))];
	const document = element.ownerDocument;
	const breaks: { line: number; marker: HTMLElement }[] = [];
	element.dataset.pz = 'set';
	// 从后往前写，前面的偏移才不会因为拆分而失效。
	for (let row = plan.lines.length - 1; row >= 0; row--) {
		const line = plan.lines[row] as Plan['lines'][number];
		if (line.break === 'wrap') {
			const { fragment, offset } = line.end;
			const node = nodes[fragment];
			const marker = document.createElement('span');
			marker.className = line.hyphen ? 'pz-break pz-hyphen' : 'pz-break';
			if (node && offset && node instanceof Text) {
				if (offset < node.length) split(node, offset, undo);
				node.after(marker);
			} else {
				// 下一行的第一串已经包好，标记要放在盒外，不然它的前边距会算到这一行。
				const wrapper = node?.parentElement;
				(wrapper?.classList.contains('pz-run') ? wrapper : node)?.before(marker);
			}
			breaks.push({ line: row, marker });
			undo.push(() => marker.remove());
		}
		for (const run of line.runs.toReversed()) {
			const node = nodes[run.start.fragment];
			if (!(node instanceof Text)) continue;
			if (run.end.offset < node.length) split(node, run.end.offset, undo);
			const text = run.start.offset ? split(node, run.start.offset, undo) : node;
			const span = document.createElement('span');
			styled(span, run, plan);
			text.before(span);
			span.append(text);
			undo.push(() => span.replaceWith(text));
		}
	}
	return {
		breaks,
		undo() {
			for (const restore of undo.reverse()) restore();
			delete element.dataset.pz;
		},
	};
}
