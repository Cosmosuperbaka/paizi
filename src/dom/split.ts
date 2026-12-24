/** 在 offset 处拆开文字节点，返回后一半；撤销动作记进 undo，要按相反顺序执行。 */
export function split(node: Text, offset: number, undo: (() => void)[]) {
	const tail = node.splitText(offset);
	undo.push(() => {
		node.appendData(tail.data);
		tail.remove();
	});
	return tail;
}

/** 加上几个类名，返回的函数去掉它们，原来就有的不动。期间页面没有动过 class 时，属性逐字节还原。 */
export function dress(element: Element, ...names: string[]) {
	const before = element.getAttribute('class');
	const added = names.filter((name) => !element.classList.contains(name));
	element.classList.add(...added);
	return () => {
		element.classList.remove(...added);
		const now = element.getAttribute('class');
		if (before === null) {
			if (!now) element.removeAttribute('class');
		} else if (before.trim().split(/\s+/u).join(' ') === now) element.setAttribute('class', before);
	};
}

/** 按住元素的高度，返回的函数恢复原样。只走 CSSOM，内容安全策略不许写 style 属性时也有效。 */
export function hold(element: HTMLElement, height: string) {
	const { style } = element,
		before = element.getAttribute('style'),
		value = style.getPropertyValue('height'),
		priority = style.getPropertyPriority('height');
	style.setProperty('height', height, 'important');
	return () => {
		style.setProperty('height', value, priority);
		// 有的浏览器要先读一次才把改动落到属性上，不读就删不掉，会留下一个空的 style。
		const now = element.getAttribute('style');
		if (before === null) element.removeAttribute('style');
		else if (now !== before) element.setAttribute('style', before);
	};
}
