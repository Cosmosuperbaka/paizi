export interface FontSource {
	/** 同一标识代表相同的字体栈、字重、语言与塑形特性，量宽结果按它缓存。 */
	id: string;
	/** 量整串在指定字号下的宽度，单位 px。西文按词量，字偶与连字都算在内。 */
	measure(text: string, size: number): number;
}
export interface TextFragment {
	kind: 'text';
	text: string;
	size: number;
	font: FontSource;
	/** BCP 47 语言标签，决定西文按哪种语言断词。 */
	lang?: string;
	/** 页面自带的字距（px），每个字素之后都有一份。 */
	tracking?: number;
	/** 页面自带的词距（px），加在每个空格上。 */
	spacing?: number;
	/** 同一编号的相邻文字之间不断行，对应 `white-space: nowrap` 的行内元素。 */
	nowrap?: number;
	/** 字体能换成全宽字形的弯引号与破折号，中文语境里才启用，例如 `“”‘’—`。 */
	fullWidth?: string;
	/**
	 * 标点的墨迹从字宽的几成处开始、到几成处结束。画在正中的不收空白，繁体字体的点号、日文字体的
	 * `：？` 是这样；行缘上的按墨迹和汉字对齐。没给的当作贴在一侧，也不外凸。
	 */
	ink?: Readonly<Record<string, readonly [start: number, end: number]>>;
	/** 会合成一个字形的几个字母，长的在前，例如 `ffi`、`fi`。字距只加在字形之间。 */
	ligatures?: readonly string[];
	/** 字形只能落在整像素上。零点几像素的字距到了屏幕上时有时无，这样的字不动字距。 */
	rigid?: boolean;
	/**
	 * 西文的词不能拆开：不断词，撇号也不单独收窄。首字母改成大写的文字是这样，一拆开，浏览器把后
	 * 半截的头一个字母也改成大写。
	 */
	whole?: boolean;
	/** 行内代码：不挤标点、不加中西间距、不断词。 */
	code?: boolean;
}
export type Fragment =
	| TextFragment
	/**
	 * 不拆开的整块，例如行内的图片与公式。attachPrevious 表示紧跟着前一个字，中间不断行，例如
	 * 脚注的角标。
	 */
	| { kind: 'atom'; width: number; attachPrevious?: boolean; nowrap?: number }
	/**
	 * 行内元素的开头或结尾，width 是那一侧的内边距、边框与外边距。barrier 表示这里看得见边界：
	 * 两边的标点不合起来收空白，落在行首行尾也不收、不外凸。
	 */
	| { kind: 'edge'; side: 'start' | 'end'; width: number; barrier: boolean }
	/** 可断点，对应 `<wbr>`。 */
	| { kind: 'opportunity' }
	/** 原文里的换行，对应 `<br>`。 */
	| { kind: 'break' };

/** 片段从零计数。文本内偏移用 UTF-16；非文本片段占一个虚拟码元。末端用 (片段数, 0)。 */
export interface Position {
	fragment: number;
	offset: number;
}
export interface Span {
	start: Position;
	end: Position;
}

/** 中文为主与西文为主的段落各用一套：两种文字的参照物不同，代价不能共用。 */
export interface Tone {
	/** 拆开作者给出的术语。术语超过半栏时逐渐减弱，整栏也放不下时不额外加价。 */
	term?: number;
	/** 数值与单位、复合量词中间的断点。未给时沿用 stranded。 */
	quantity?: number;
	/** 中文在停顿两旁只留一个字，英文在行尾留下紧靠后文的短词。设 0 关闭。 */
	stranded?: number;
	/** 放宽超过 noticeable 以后，按超出的比例平方加价。超过三倍界线的部分只算原有的立方项。 */
	loose?: number;
	/** 单行因过松而多付的代价上限。碰到无处可断的窄栏时，超过上限只算原来的立方项。 */
	looseCap?: number;
	/** 补连字符断开一个词。 */
	hyphen: number;
	/** 相邻两行相对放宽之差的平方乘此系数。西文每行本来就有松有紧，读者比较的是相邻两行。 */
	contrast: number;
	/** 相邻两行都松到看得出来时加价。中文的底色是密排，孤立一行稍松不显眼，连成一片才刺眼。 */
	streak: number;
	/** 相邻两行行首、行尾是同一个字或词。 */
	repeatStart: number;
	repeatEnd: number;
	/** 相邻两行词距上下重叠，每 em 重叠宽度的代价。 */
	river: number;
	/** 固定断点后，为错开三行连通的白缝，每个普通空格最多重新分配多少 em。设 0 关闭。 */
	riverShift?: number;
	/** 末行过短。中文只看有没有短过首行缩进，西文看占版心的比例。 */
	shortLast: number;
	/** 两端对齐时，末行孤字相对于公共代价 orphan 的倍率。 */
	orphanScale?: number;
	/** 西文字距最多伸缩多少 em，设 0 完全关闭。词间空格两侧的字距另外抵消。 */
	tracking: number;
	/** 字母靠近时的额外上限，避免为防止词间留白过大，反让词内的笔画挤在一起。 */
	tightTracking?: number;
	/**
	 * 不拉满、在右侧留白的代价：固定一份，加上空余占行宽的比例乘系数，比拉满便宜时才用。空余不到
	 * 行宽的一成时，固定的那份按比例收。
	 * 汉字的缝隙拉到四分之一字宽仍算常规，短一截反而像段落结束；西文词距拉到三倍已经满行是洞，
	 * 不如照参差的排法留着。
	 */
	shortfall: readonly [number, number];
	/**
	 * 留白超过行宽两成的部分，平方乘此系数再加价，不影响这一行拉不拉满。短一点没人在意，空掉半行
	 * 就像段落在那里结束了，宁可前后几行都松一点。
	 */
	hollow: number;
}

/**
 * 代价的尺度：两端对齐时一行的相对放宽 x 定义为「多出来的宽度 ÷ 行内各缝自然留白之和」，
 * 放宽的代价是 x³。x = 1 表示每道缝都宽了一倍，代价恰为 1，其余罚分都照这把尺子定。
 */
export interface TypesetParameters {
	/** 相邻两个汉字之间看得见的自然留白（em），来自字面两侧的空白。各缝按自己的留白分摊余量。 */
	hanGap: number;
	/** 中西之间的间距与下限（按中文一侧的 em）。 */
	mixedGap: number;
	mixedMin: number;
	/** 西文词距最多缩到自然宽度的几成。 */
	wordMin: number;
	/** 开始夹注在行首时收掉左半，包括段落首行。 */
	trimOpening: boolean;
	/** 句末点号参与挤压，包括相邻标点与行尾削半。 */
	shrinkStops: boolean;
	/** 行缘上的标点与连字符外凸多少，0 为关闭。中文标点外凸到墨迹与汉字对齐，西文的按标点各有一份。 */
	protrusion: number;
	/** 可行性判断的像素容差。 */
	tolerance: number;

	/** 每行基价，只用来在其余相同时选行数少的。 */
	line: number;
	/**
	 * 一行放不下时各类空白一起收，权重越小收得越多：西文词距、夹注与中西间距、句内点号、
	 * 句末点号。代价是权重 × 可收宽度（em）× 收掉比例的立方，和放宽同一把尺子：收一点看不出来，
	 * 收到底才显眼。
	 */
	squeeze: readonly [number, number, number, number];
	/** 相对放宽超过这个数才算看得出来，用于单行和连续松行。 */
	noticeable: number;

	/** 在汉语词内部断开。 */
	insideWord: number;
	/** 助词、语气词、方位词落在行首，和前面的词分开。 */
	enclitic: number;
	/** 单字的介词、否定词、副词等留在行尾，和后面的词分开。 */
	proclitic: number;
	/** 断在没有标点停顿的地方。 */
	unpaused: number;
	/** 数字与后面的汉字分行。 */
	digitHan: number;
	/** 成对破折号或省略号落在行首。 */
	dashStart: number;
	/** 网址、连字符词的分隔符之后；行内代码的分隔符之后；代码里大小写交界处。 */
	separator: number;
	codeSeparator: number;
	codeHump: number;
	/** 断开首字母大写的词另加；与上一行连续断词另加；断开段落最后一个词另加；一头只剩两三个字母另加。 */
	hyphenCapital: number;
	hyphenLadder: number;
	hyphenLast: number;
	hyphenShort: number;
	/** 单个字母的词留在行尾，例如英文的 a 与 I、捷克文的 v 与 k。 */
	loneLetter: number;
	/** 放不进一行的长词逐字素拆开。 */
	emergency: number;
	/** 每一处超宽，另按超出的 em 数加价。 */
	overflow: number;
	/** 末行只剩一个字。 */
	orphan: number;

	/** 均衡模式：各行余白偏离目标一个 em 的平方代价、不在标点后断开、断在词内。 */
	balance: number;
	balanceBreak: number;
	balanceWord: number;

	han: Tone;
	latin: Tone;
}
export type ParameterOverrides = Partial<Omit<TypesetParameters, 'han' | 'latin'>> & {
	han?: Partial<Tone>;
	latin?: Partial<Tone>;
};
/** 里面的数组与两套代价也一起锁上：默认值被谁改掉，所有没有另给参数的段落都会跟着变。 */
function lock<T extends object>(value: T): T {
	for (const inner of Object.values(value)) if (typeof inner === 'object') lock(inner);
	return Object.freeze(value);
}
/** 全部参数的默认值，只读。要改哪一项，从 `parameters` 传进去。 */
export const defaults: {
	readonly [K in keyof TypesetParameters]: Readonly<TypesetParameters[K]>;
} = lock({
	hanGap: 0.1,
	mixedGap: 0.2,
	mixedMin: 0.125,
	// 扣除空格两边的字距以后，空格还要留够这一份。
	wordMin: 0.775,
	trimOpening: true,
	shrinkStops: true,
	protrusion: 1,
	tolerance: 0.02,
	line: 0.004,
	squeeze: [0.25, 0.04, 0.08, 0.28],
	noticeable: 0.4,
	insideWord: 0.36,
	enclitic: 0.12,
	proclitic: 0.12,
	unpaused: 0.01,
	digitHan: 0.03,
	dashStart: 0.05,
	separator: 0.08,
	codeSeparator: 0.15,
	codeHump: 0.4,
	hyphenCapital: 0.3,
	hyphenLadder: 0.12,
	hyphenLast: 0.3,
	hyphenShort: 0.16,
	loneLetter: 0.05,
	emergency: 30,
	overflow: 10000,
	orphan: 1,
	// 两行标题的上下两行都要计价，各占原先只算首行时的一半，保留在标点处换行的取舍。
	balance: 0.25,
	balanceBreak: 1.5,
	balanceWord: 6,
	han: {
		term: 1.2,
		quantity: 1.15,
		stranded: 0.18,
		loose: 22,
		looseCap: 0.8,
		hyphen: 0.3,
		contrast: 0,
		streak: 3,
		repeatStart: 0.008,
		repeatEnd: 0.008,
		river: 0.04,
		shortLast: 0.1,
		// 窄栏里为末行留一个字，上一行常要付出一份过松附加费。避免用孤字换掉这笔费用。
		orphanScale: 1.8,
		tracking: 0,
		shortfall: [12, 30],
		hollow: 900,
	},
	latin: {
		term: 0.65,
		quantity: 0.36,
		stranded: 0.18,
		loose: 0,
		hyphen: 0.32,
		contrast: 0.7,
		streak: 0,
		repeatStart: 0.1,
		repeatEnd: 0.05,
		river: 0.075,
		riverShift: 0.032,
		shortLast: 0.5,
		orphanScale: 1,
		tracking: 0.022,
		tightTracking: 0.018,
		shortfall: [2, 30],
		hollow: 500,
	},
});

export interface PrepareOptions {
	parameters?: ParameterOverrides;
	/** 把文字切成一个个看得见的字，默认使用 Intl.Segmenter；浏览器没有它时用近似的切法。 */
	segmenter?: Pick<Intl.Segmenter, 'segment'>;
	/** 汉语分词器，按 UTF-16 起点返回原词。默认用 Intl.Segmenter，传 null 关闭自动词界和短语偏好。 */
	words?: { segment(text: string): Iterable<{ index: number; segment: string }> } | null;
	/** 尽量放在同一行的术语或专名，区分大小写。即使关闭自动分词也生效。 */
	terms?: readonly string[];
	/** 返回词内可断处的字母下标；省略时只认原文里的软连字符。 */
	hyphenate?: (word: string, lang: string | undefined) => readonly number[];
	/** 可跨段共享；字体加载或更换后丢弃。 */
	measureCache?: Map<string, Map<string, number>>;
	/** 代价换算用的参考字号，默认取首个文字片段字号，无文字时取 16。 */
	em?: number;
}
/** justify 两端对齐；ragged 只选断点、不拉不挤；balance 用最少的行数并让各行一样长。 */
export type Mode = 'justify' | 'ragged' | 'balance';
export interface LayoutOptions {
	/** 前几行可变，末值重复；遇到原有换行仍按物理行号取宽。 */
	widths: number | readonly number[];
	/** 每行左缘相对于版心的偏移，单位 px，末值重复。用来判断上下行词距是否对齐，默认全是 0。 */
	starts?: readonly number[];
	mode?: Mode;
}

/** 同一文字片段里连续的一串，间距相同。渲染端把它包成一个盒，不必理解任何排版规则。 */
export interface Run extends Span {
	/** 每个字符之后加的字距；负值用来收掉标点右侧的空白。 */
	letter: number;
	/** 每个空格另加的词距。 */
	word: number;
	/** 整串之前的外边距；负值用来收掉标点左侧的空白，或把西文标点推出版心。 */
	before: number;
	fullWidth: boolean;
	/** 单独塑形，和两旁的字之间不加字偶。西文里收窄的弯引号是这样。 */
	unkerned: boolean;
}
export interface Line extends Span {
	/** wrap 为引擎折的行，source 为原有换行，end 为段末。 */
	break: 'wrap' | 'source' | 'end';
	/** 行尾需要补一个不进入原文的连字符，outdent 是它伸出版心的宽度。 */
	hyphen?: { outdent: number };
	/** 不拉不挤的宽度，已含默认收掉的标点空白与中西间距。 */
	natural: number;
	available: number;
	/** 排完后的宽度，两端对齐的行等于 available。 */
	used: number;
	/** 行尾标点伸出 used 之外的宽度。 */
	outdent: number;
	/** 相对放宽，负值表示缩紧。 */
	looseness: number;
	/** 西文字母之间加宽了多少 em，收紧为负。 */
	tracking: number;
	/** 各类空白收掉的宽度：西文词距、夹注与中西间距、句内点号、句末点号。 */
	compression: [number, number, number, number];
	/** 容差内记 0。 */
	overflow: number;
	orphan: boolean;
	/** 本行自身的代价，和与上一行相邻的代价。 */
	cost: number;
	pairCost: number;
	/** 这一行碰上了哪些规则，写给人看的，用词随时会变，不要拿来判断。 */
	rules: string[];
	runs: Run[];
}
export interface Plan {
	fragments: readonly Fragment[];
	lines: Line[];
	cost: number;
}
