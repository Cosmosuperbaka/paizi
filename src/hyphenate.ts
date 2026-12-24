export interface HyphenationData {
	/** 空白分隔的 TeX 断词模式，例如 `.ach4 hy3ph`。 */
	patterns: string;
	/** 空白分隔的例外词，用连字符标出断点；没有连字符的词不断。 */
	exceptions?: string;
}
export interface HyphenatorOptions {
	/** 词首、词尾至少留几个字母。 */
	left?: number;
	right?: number;
	/** 短于这个长度的词不断。 */
	min?: number;
}

/**
 * Liang 的断词算法：词的两端加点，所有匹配的模式在各字母间取最大的数字，奇数处可断。
 * 返回的函数给出可断处的字母下标。
 */
export function createHyphenator(
	{ patterns, exceptions = '' }: HyphenationData,
	{ left = 2, right = 3, min = 6 }: HyphenatorOptions = {},
) {
	const rules = new Map<string, number[]>();
	let longest = 0;
	for (const pattern of patterns.split(/\s+/u)) {
		if (!pattern) continue;
		const letters = pattern.replace(/\d/gu, ''),
			scores = new Array<number>(letters.length + 1).fill(0);
		let at = 0;
		for (const char of pattern) {
			if (char >= '0' && char <= '9') scores[at] = Number(char);
			else at++;
		}
		rules.set(letters, scores);
		longest = Math.max(longest, letters.length);
	}
	const known = new Map<string, number[]>();
	for (const entry of exceptions.split(/\s+/u)) {
		const points: number[] = [];
		let length = 0;
		for (const part of entry.split('-')) {
			if (length) points.push(length);
			length += part.length;
		}
		known.set(entry.replaceAll('-', '').toLowerCase(), points);
	}
	return (word: string): readonly number[] => {
		const key = word.toLowerCase();
		if (key.length < min) return [];
		let points = known.get(key);
		if (points) return points;
		const text = `.${key}.`,
			scores = new Uint8Array(text.length + 1);
		for (let i = 0; i < text.length; i++) {
			for (let length = 1; length <= longest && i + length <= text.length; length++) {
				const rule = rules.get(text.slice(i, i + length));
				rule?.forEach((score, k) => {
					if (score > (scores[i + k] ?? 0)) scores[i + k] = score;
				});
			}
		}
		points = [];
		for (let k = left; k <= key.length - right; k++) if ((scores[k + 1] ?? 0) % 2) points.push(k);
		known.set(key, points);
		return points;
	};
}
