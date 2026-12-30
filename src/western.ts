/** 西文标点与数字符号的名单，只有断行用得到，不对外公开。 */

export const ASCII_POINT = ',.;:!?';
export const ASCII_CLOSING = ')]}%';
export const ASCII_NO_START = ASCII_POINT + ASCII_CLOSING;
export const ASCII_NO_END = '([{$¥';
export const NUMBER_SUFFIX = '%％‰°℃℉';
export const NUMBER_SIGN = '+-−±＋－';
export const NUMBER_SEPARATOR = '.,．，:：';
export const WORD_BREAK_AFTER = '/.-_?&=#@\\';
/** 西文语境里的破折号，后面可以断行。 */
export const WESTERN_DASH = '—–';

/**
 * 西文标点在行缘外凸的比例（占自身宽度）。边缘的小符号墨色轻，收进版心会显得缺一块，
 * 数值取自 pdfTeX microtype 的默认表。中文标点先收掉半个字宽，再按字体里量到的墨迹外凸，不在表里。
 */
export const PROTRUDE_END: Readonly<Record<string, number>> = {
	'.': 0.7,
	',': 0.5,
	':': 0.5,
	';': 0.3,
	'!': 0.1,
	'?': 0.1,
	'-': 0.5,
	'–': 0.2,
	'—': 0.15,
	'’': 0.4,
	'”': 0.3,
	"'": 0.4,
	'"': 0.3,
	')': 0.2,
	'/': 0.2,
};
export const PROTRUDE_START: Readonly<Record<string, number>> = {
	'‘': 0.3,
	'“': 0.3,
	"'": 0.3,
	'"': 0.3,
	'(': 0.1,
	'-': 0.5,
	'–': 0.2,
	'—': 0.15,
};
