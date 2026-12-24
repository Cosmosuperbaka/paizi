import type { FontSource, TextFragment } from '../src/model.ts';
import bold from './tables/bold.json' with { type: 'json' };
import mono from './tables/mono.json' with { type: 'json' };
import serif from './tables/serif.json' with { type: 'json' };

interface Table {
	unitsPerEm: number;
	/** 起始码位、连续个数、共同的前进宽。 */
	advances: number[][];
}
/** 按真实字体的前进宽逐字相加，前一张表里没有的字到下一张里找。 */
function source(id: string, ...tables: Table[]): FontSource {
	const widths = new Map<number, number>();
	for (const { unitsPerEm, advances } of tables.toReversed()) {
		for (const [start = 0, count = 0, width = 0] of advances)
			for (let cp = start; cp < start + count; cp++) widths.set(cp, width / unitsPerEm);
	}
	return {
		id,
		measure(text, size) {
			let sum = 0;
			for (const char of text) {
				const width = widths.get(char.codePointAt(0) ?? 0);
				if (width === undefined) throw new Error(`字宽表里没有“${char}”`);
				sum += width;
			}
			return sum * size;
		},
	};
}
const fonts = {
	serif: source('serif', serif, bold),
	bold: source('bold', bold, serif),
	mono: source('mono', mono, serif),
};

/** 思源宋体正文 18px，代码用 Courier Prime 15px。 */
export const set = (text: string, face: keyof typeof fonts = 'serif'): TextFragment => ({
	kind: 'text',
	text,
	font: fonts[face],
	...(face === 'mono' ? { size: 15, code: true } : { size: 18, fullWidth: '“”‘’—' }),
});
