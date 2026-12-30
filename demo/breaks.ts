import type { Typesetter } from '../src/dom/index.ts';
import type { Plan, Position } from '../src/index.ts';

/** 原文偏移按片段记，行内标签不占文字位置。截取上下文时按字素数，避免截断组合符和表情。 */
function context(plan: Plan) {
	const offsets = [0];
	const source = plan.fragments
		.map((item) => {
			const part = item.kind === 'text' ? item.text : item.kind === 'atom' ? '▣' : '';
			offsets.push((offsets.at(-1) ?? 0) + part.length);
			return part;
		})
		.join('');
	const at = (p: Position) => (offsets[p.fragment] ?? 0) + p.offset;
	const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : undefined;
	const chars = (s: string) =>
		segmenter ? Array.from(segmenter.segment(s), (item) => item.segment) : [...s];
	return (p: Position) => {
		const index = at(p);
		return [
			chars(source.slice(Math.max(0, index - 64), index).trimEnd())
				.slice(-9)
				.join(''),
			chars(source.slice(index, index + 64).trimStart())
				.slice(0, 9)
				.join(''),
		] as const;
	};
}

export function decisions(
	root: HTMLElement,
	engine: Typesetter,
	paragraphs: readonly HTMLElement[],
) {
	root.replaceChildren();
	for (const [i, p] of paragraphs.entries()) {
		const plan = engine.inspect(p)?.plan;
		const title = document.createElement('h3');
		title.textContent = `第 ${i + 1} 段`;
		root.append(title);
		if (!plan || plan.lines.length < 2) {
			title.textContent += plan ? '，一行就放得下' : '，由浏览器排版';
			continue;
		}
		const list = document.createElement('ol'),
			sample = context(plan);
		for (const line of plan.lines) {
			if (line.break === 'end') continue;
			const row = document.createElement('li'),
				words = document.createElement('span'),
				arrow = document.createElement('b'),
				note = document.createElement('span'),
				[left, right] = sample(line.end),
				delta = line.used - line.natural;
			arrow.textContent = line.hyphen ? '‐ ↵ ' : ' ↵ ';
			words.append(left, arrow, right);
			const reason =
				line.break === 'source'
					? '原文换行'
					: line.rules.join('、') ||
						(/[，。！？；：、…—,.!?;:][」』”’）》]*$/u.test(left) ? '标点后' : '普通断点');
			const spacing =
				Math.abs(delta) < 0.05
					? '原宽'
					: `${delta > 0 ? '放宽' : '收紧'} ${Math.abs(delta).toFixed(1)} px`;
			note.textContent = `${reason} · ${spacing}`;
			row.append(words, note);
			list.append(row);
		}
		root.append(list);
	}
}
