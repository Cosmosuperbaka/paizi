import { find } from './find.ts';

declare const PAIZI_VERSION: string;

/** 生成固定版本的经典脚本，用户输入只作为属性值展示，不在演示页运行。 */
export function mountInstall(terms: HTMLInputElement) {
	const root = find<HTMLDetailsElement>('#install');
	if (location.hash === '#install') root.open = true;
	const scope = find<HTMLInputElement>('#scope', root);
	const source = find<HTMLSelectElement>('#source', root);
	const english = find<HTMLInputElement>('#english', root);
	const embed = find<HTMLTextAreaElement>('#embed', root);
	const copy = find<HTMLButtonElement>('#copy-script', root);
	const message = find('#install-status', root);
	const release = `https://github.com/Cosmosuperbaka/paizi/releases/download/v${PAIZI_VERSION}/`;
	find<HTMLAnchorElement>('#download-plugin', root).href = `${release}paizi-${PAIZI_VERSION}.zip`;
	function refresh() {
		const file = english.checked ? 'paizi.en-us.min.js' : 'paizi.min.js';
		find<HTMLAnchorElement>('#download-script', root).href = release + file;
		const local = source.value === 'local';
		const prefix =
			source.value === 'unpkg' ? 'https://unpkg.com/' : 'https://cdn.jsdelivr.net/npm/';
		const tag = document.createElement('script');
		tag.defer = true;
		if (local) tag.src = `/assets/${file}`;
		else if (source.value === 'github')
			tag.src = `https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@cdn/${PAIZI_VERSION}/${file}`;
		else tag.src = `${prefix}paizi@${PAIZI_VERSION}/dist/${file}`;
		const target = scope.value.trim();
		try {
			if (target) {
				document.querySelector(target);
				tag.dataset.paizi = target;
			}
		} catch {
			copy.disabled = true;
			embed.value = '';
			message.textContent = '选择器格式有误。可以填 article p，或者留空。';
			return;
		}
		if (terms.value.trim()) tag.dataset.paiziTerms = terms.value.trim();
		embed.value = tag.outerHTML.replace(' defer=""', ' defer');
		copy.disabled = false;
		message.textContent = local ? `先下载脚本，保存为 /assets/${file}。` : '';
	}
	root.addEventListener('input', refresh);
	terms.addEventListener('input', refresh);
	copy.addEventListener('click', async () => {
		try {
			await navigator.clipboard.writeText(embed.value);
			message.textContent = '代码已复制。';
		} catch {
			embed.focus();
			embed.select();
			message.textContent = '代码已选中，请用系统的复制命令。';
		}
	});
	refresh();
}
