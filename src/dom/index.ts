import { controller, type Typesetter, type TypesetterOptions } from './controller.ts';
import { browserLayout } from './layout.ts';

export type { Inspection, Typesetter, TypesetterOptions } from './controller.ts';
export type { SkipReason } from './read.ts';

/** 建一个排版器。它在第一次用到时才去碰页面，写在模块最外层，服务端渲染时也不会出错。 */
export function createTypesetter(options: TypesetterOptions = {}): Typesetter {
	let engine: Typesetter | undefined;
	const live = () => {
		engine ??= controller(options, browserLayout());
		return engine;
	};
	return {
		typeset: (elements) => live().typeset(elements),
		suspend: (elements) => live().suspend(elements),
		reset: (elements) => live().reset(elements),
		watch: (root, selector) => live().watch(root, selector),
		inspect: (element) => live().inspect(element),
	};
}
