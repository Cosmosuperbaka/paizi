export const find = <T extends HTMLElement>(selector: string, root: ParentNode = document) => {
	const element = root.querySelector<T>(selector);
	if (!element) throw new Error(`页面上没有 ${selector}`);
	return element;
};
