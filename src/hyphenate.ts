export interface HyphenationData {
	/** 断词表是哪种语言的，例如 `en`。写了就不去断标明是别的西文的词。 */
	lang?: string;
	/** 空白分隔的 TeX 断词模式，例如 `.ach4 hy3ph`。 */
	patterns: string;
	/** 空白分隔的例外词，用连字符标出断点；没有连字符的词不断。 */
	exceptions?: string;
}
export interface HyphenatorOptions {
	/** 词首至少留几个字母，默认 2。 */
	left?: number;
	/** 词尾至少留几个字母，默认 3。 */
	right?: number;
	/** 短于这个长度的词不断，默认 6。 */
	min?: number;
}

/** 语言与文种，例如 en 和 Latn。没有写、写错的标记认不出来，返回空。 */
function locale(lang: string | undefined) {
	try {
		return lang ? new Intl.Locale(lang).maximize() : undefined;
	} catch {
		return;
	}
}

/**
 * Liang 的断词算法：词的两端加点，所有匹配的模式在各字母间取最大的数字，奇数处可断。
 * 返回的函数给出可断处的字母下标。中文、俄文段落里夹的西文多半是英语，照样断；法语、德语这些
 * 自己就用拉丁字母的，断法各不相同，交给它们自己的断词表。
 */
export function createHyphenator(
	{ lang: own, patterns, exceptions = '' }: HyphenationData,
	{ left = 2, right = 3, min = 6 }: HyphenatorOptions = {},
) {
	if (![left, right, min].every((n) => Number.isSafeInteger(n) && n >= 0))
		throw new RangeError('断词长度须为非负安全整数');
	const rules = new Map<string, number[]>();
	let longest = 0;
	for (const pattern of patterns.split(/\s+/u)) {
		if (!pattern) continue;
		const letters = pattern.replace(/\d/gu, ''),
			scores = new Array<number>(letters.length + 1).fill(0);
		let at = 0;
		for (const char of pattern) {
			if (char >= '0' && char <= '9') scores[at] = Number(char);
			else at += char.length;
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
	const language = locale(own)?.language;
	const foreign = new Map<string, boolean>();
	function other(lang: string) {
		let result = foreign.get(lang);
		if (result === undefined) {
			const { language: spoken, script } = locale(lang) ?? {};
			result = script === 'Latn' && spoken !== language;
			foreign.set(lang, result);
		}
		return result;
	}
	return (word: string, lang?: string): readonly number[] => {
		const key = word.toLowerCase();
		// 大小写转换有时会增加码元，例如 İ 变成 i 和组合点。这时模式里的下标不能拿来切原词。
		if (key.length !== word.length || key.length < min || (language && lang && other(lang)))
			return [];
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
		for (let k = Math.max(1, left); k <= key.length - Math.max(1, right); k++)
			if ((scores[k + 1] ?? 0) % 2) points.push(k);
		known.set(key, points);
		return points;
	};
}
