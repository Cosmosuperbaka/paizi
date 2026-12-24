const simple =
	/^[\x20-\x7e\t\n\f\u2000-\u200b\u2010-\u2027\u2060\u3000-\u3029\u3041-\u3096\u30a1-\u30fa\u3400-\u9fff\uff01-\uff60]*$/u;
/** 没有 Intl.Segmenter 时的近似切分：组合符、旗帜、肤色与 ZWJ 表情不拆开。 */
const cluster =
	/\r\n|\p{RI}{2}|\p{Extended_Pictographic}[\p{EMod}\p{M}]*(?:\u200d\p{Extended_Pictographic}[\p{EMod}\p{M}]*)*|\P{M}[\p{M}\u200d]*|\p{M}+/gsu;
let native: Intl.Segmenter | undefined;

/** 常用正文直接遍历，其余交给原生或调用方注入的字素切分器。 */
export function visitGraphemes(
	text: string,
	segmenter: Pick<Intl.Segmenter, 'segment'> | undefined,
	visit: (value: string, offset: number) => void,
) {
	if (!segmenter && simple.test(text)) {
		for (let i = 0; i < text.length; i++) visit(text.charAt(i), i);
		return;
	}
	if (!segmenter && typeof Intl.Segmenter === 'function')
		segmenter = native ??= new Intl.Segmenter('zh', { granularity: 'grapheme' });
	if (segmenter) {
		for (const { segment, index } of segmenter.segment(text)) visit(segment, index);
		return;
	}
	for (const match of text.matchAll(cluster)) visit(match[0], match.index);
}
