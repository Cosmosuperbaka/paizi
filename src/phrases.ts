/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分给出。 */
import type { PrepareOptions } from './model.ts';
import { readParagraph } from './prepare.ts';

const font = { id: '', measure: (text: string) => text.length };

/**
 * 把一句短文字切成不宜拆开的小段，连起来就是原文。标题、按钮这类不经引擎排的文字，在段间放
 * `<wbr>` 并设 `word-break: keep-all`，浏览器就只在词与词之间折行。
 */
export function phrases(
	text: string,
	options: Pick<PrepareOptions, 'words' | 'segmenter' | 'terms'> = {},
): string[] {
	const { sections } = readParagraph([{ kind: 'text', text, size: 1, font }], options);
	const result: string[] = [];
	let from = 0;
	for (const a of sections) {
		const inside = a.terms && new Uint8Array(a.text.length);
		if (a.terms) for (const term of a.terms) inside!.fill(1, term.from, term.end);
		for (let i = 1; i < a.text.length; i++) {
			if (a.rule[i] !== '' || a.inner[i] || inside?.[i] || a.stranded[i] === '数值与单位') continue;
			result.push(text.slice(from, a.cut[i]!));
			from = a.cut[i]!;
		}
	}
	if (from < text.length) result.push(text.slice(from));
	return result;
}
