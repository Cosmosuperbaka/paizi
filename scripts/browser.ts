/** 经典脚本专用。npm 的两个模块入口不引用这里，也不会主动访问页面。 */
import { createTypesetter, type Typesetter, type TypesetterOptions } from '../src/dom/index.ts';

// 优先用页面已有的正文标记。不要对所有 p 动手，菜单、侧栏和编辑器都有自己的排法。
const containers = [
	'article',
	'main',
	'.paizi-content',
	'.entry-content',
	'.wp-block-post-content',
	'.post-content',
	'.post-body',
	'.gh-content',
	'.markdown-body',
	'.vp-doc',
	'.theme-doc-markdown',
	'.md-content__inner',
	'.page__content',
	'.prose',
	'.w-richtext',
];
const automatic = `:is(${containers.join(',')}) p, p.paizi-content`;
const excluded =
	'[data-paizi-ignore], .paizi-ignore, [contenteditable], [role="textbox"], form, button, pre, code';
const furniture =
	'nav, header, footer, aside, [role="navigation"], [role="contentinfo"], .not-prose';

export function install(version: string, css: string, hyphenate?: TypesetterOptions['hyphenate']) {
	if (typeof document === 'undefined' || 'Paizi' in window) return;
	// 延迟执行时 currentScript 已为空，所有属性都要在脚本装入时取出。
	const script = document.currentScript as HTMLScriptElement | null;
	const selector = script?.dataset.paizi?.trim() || automatic;
	const external = script?.dataset.paiziCss === 'external';
	const nonce = script?.nonce;
	const mode = script?.dataset.paiziMode;
	const terms = script?.dataset.paiziTerms
		?.split(/[、，,]/u)
		.map((x) => x.trim())
		.filter(Boolean);
	const defaults: TypesetterOptions = {
		...((mode === 'balance' || mode === 'ragged' || mode === 'justify') && { mode }),
		...(terms?.length && { terms }),
		...(hyphenate && { hyphenate }),
	};
	let engine: Typesetter | undefined;
	let cancel: (() => void) | undefined;
	let style: HTMLStyleElement | undefined;

	function stop() {
		cancel?.();
		cancel = undefined;
		engine = undefined;
		style?.remove();
		style = undefined;
	}

	function start(target = selector, options: TypesetterOptions = {}) {
		// :is 会静默丢弃无效分支，先完整验证，不能因一处笔误就接管剩下的段落。
		document.querySelector(target);
		const skip = target === automatic ? `${excluded}, ${furniture}` : excluded;
		const scope = `:is(${target}):not(${skip}, :is(${skip}) *)`;
		document.querySelector(scope);
		stop();
		const run = () => {
			try {
				if (!external) {
					style = document.createElement('style');
					style.dataset.paiziStyle = version;
					if (nonce) style.nonce = nonce;
					style.textContent = css;
					document.head.append(style);
				}
				engine = createTypesetter({ ...defaults, ...options });
				cancel = engine.watch(document, scope);
			} catch (error) {
				stop();
				console.warn('排字未能启动，已交回浏览器。', error);
			}
		};
		if (document.readyState === 'loading') {
			document.addEventListener('DOMContentLoaded', run, { once: true });
			cancel = () => document.removeEventListener('DOMContentLoaded', run);
		} else run();
	}

	const api = Object.freeze({
		version,
		start,
		stop,
		inspect: (element: HTMLElement) => engine?.inspect(element),
	});
	Object.assign(window, { Paizi: api });
	if (!script?.hasAttribute('data-paizi-manual')) {
		try {
			start();
		} catch (error) {
			console.warn('排字没有接管段落，请检查 data-paizi 选择器。', error);
		}
	}
	return api;
}
