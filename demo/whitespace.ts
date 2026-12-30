/** 演示层在两栏都按浏览器画出的文字找空白。标记放在正文外，不拆文字，也不影响选区。 */
export function markRivers(root: HTMLElement, paragraphs: readonly HTMLElement[], show: boolean) {
	const sheet = root.parentElement;
	if (!sheet) return 0;
	for (const mark of sheet.querySelectorAll('.river')) mark.remove();
	if (!show) return 0;
	const frame = sheet.getBoundingClientRect(),
		range = document.createRange();
	const marks = document.createDocumentFragment();
	for (const p of paragraphs) {
		const style = getComputedStyle(p),
			em = Number.parseFloat(style.fontSize),
			height = Number.parseFloat(style.lineHeight),
			top = p.getBoundingClientRect().top;
		const rows = new Map<number, [number, number][]>();
		const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
		let previous: Text | undefined, pending: { left: number; top: number } | undefined;
		const glyph = (node: Text, i: number) => {
			range.setStart(node, i);
			range.setEnd(node, i + 1);
			return range.getBoundingClientRect();
		};
		// 空格在一串的开头时，前一个字母可能属于另一串。字距属于字形右侧可见的空白。
		while (walker.nextNode()) {
			const node = walker.currentNode as Text;
			if (!node.length) continue;
			for (let i = 0; i < node.length; i++) {
				const ch = node.data.charAt(i);
				if (pending) {
					if (/[\p{L}\p{N}]/u.test(ch)) {
						const right = glyph(node, i);
						// 排到行尾的空格也可能有宽度，必须用后一个字母核实仍在同一行。
						if (Math.abs(pending.top - right.top) < height / 2 && right.left > pending.left) {
							const line = Math.floor(((right.top + right.bottom) / 2 - top) / height);
							const list = rows.get(line) ?? [];
							list.push([pending.left, right.left]);
							rows.set(line, list);
						}
					}
					pending = undefined;
				}
				if (ch !== ' ') continue;
				const before = i ? node : previous;
				if (!before) continue;
				const beforeAt = i ? i - 1 : before.length - 1;
				if (!/[\p{L}\p{N}]/u.test(before.data.charAt(beforeAt))) continue;
				const box = glyph(before, beforeAt);
				if (!box.width) continue;
				const tracking = before.parentElement
					? Number.parseFloat(getComputedStyle(before.parentElement).letterSpacing) || 0
					: 0;
				pending = { left: box.right - tracking, top: box.top };
			}
			previous = node;
		}
		for (const [i, slots] of rows) {
			const above = rows.get(i - 2),
				middle = rows.get(i - 1);
			if (!above || !middle) continue;
			for (const [a, b] of above)
				for (const [c, d] of middle) {
					if (Math.min(b, d) - Math.max(a, c) < 0.1 * em) continue;
					for (const [x, y] of slots) {
						const left = Math.max(a, c, x),
							right = Math.min(b, d, y);
						if (right - left < 0.1 * em) continue;
						const mark = document.createElement('i');
						mark.className = 'river';
						mark.setAttribute('aria-hidden', 'true');
						mark.style.left = `${left - frame.left}px`;
						mark.style.top = `${top - frame.top + (i - 1.82) * height}px`;
						mark.style.width = `${right - left}px`;
						mark.style.height = `${2.64 * height}px`;
						marks.append(mark);
					}
				}
		}
	}
	const count = marks.childElementCount;
	sheet.append(marks);
	return count;
}
