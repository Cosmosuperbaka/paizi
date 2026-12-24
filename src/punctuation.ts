/**
 * 横排简体中文的标点分类（大陆式字面：点号靠左下，夹注符号贴着被夹注的内容）。
 * 依据 W3C《中文排版需求》第 6 章。排版引擎按类别决定避头尾与挤压，
 * 字体构建管线按同一份名单核对字体：每个可挤压的标点在被收的一侧要有不少于半个字宽的留白。
 */

/** 开始夹注：字面靠右，可收左侧半个字宽；不能出现在行尾。 */
export const OPENING = '“‘（〔［｛〈《「『【〖';

/** 结束夹注：字面靠左，可收右侧半个字宽；不能出现在行首。 */
export const CLOSING = '”’）〕］｝〉》」』】〗';

/** 句内点号：字面靠左，可收右侧半个字宽；不能出现在行首。 */
export const PAUSE = '、，：；';

/** 句末点号：字面靠左，可收右侧半个字宽；不能出现在行首。有的风格不挤压这一类，所以单列。 */
export const STOP = '。．！？';

/** 间隔号：字面居中，不能出现在行首。宽度取字体原值。 */
export const MIDDLE_DOT = '·・‧';

/** 破折号与省略号：墨迹占满字面，不可挤压；两个连用时不拆行。 */
export const UNBREAKABLE_PAIR = '—…';

/**
 * 字体里默认按比例宽设计、开启 `fwid` 特性后才保证是一个字宽的字符。在中文语境里按全宽处理。
 * 破折号的原宽不足一个字，连用两个还会合成更窄的连字，开启特性后才正好占两个字宽。
 */
export const FULL_WIDTH_BY_FEATURE = '“”‘’—';

/** 大陆横排的连接号、分隔号，宽度取字体原值。 */
export const CONNECTOR = '–～／';
export const ASCII_POINT = ',.;:!?';
export const ASCII_CLOSING = ')]}%';
export const ASCII_NO_START = ASCII_POINT + ASCII_CLOSING;
export const ASCII_NO_END = '([{$¥';
export const NUMBER_SUFFIX = '%％‰°℃℉';
export const NUMBER_SIGN = '+-−±＋－';
export const NUMBER_SEPARATOR = '.,．，';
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
