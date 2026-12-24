/**
 * 回退率测量用的样文。`curated` 逐类覆盖正文里真实会出现的写法，
 * `fuzz` 用固定种子随机拼接同一批素材，专找没人想到的组合。
 */

export interface Sample {
	id: string;
	html: string;
	lang?: string;
}

const math =
	'<span class="math" style="display:inline-block;width:5.2em;height:1.3em;vertical-align:middle"></span>';
const image =
	'<img alt="" width="24" height="24" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">';

export const curated: Sample[] = [
	{
		id: 'plain',
		html: '傍晚的风从江面上吹过来，带着一点潮湿的气味。岸边的灯一盏一盏亮起，远处的货船鸣了一声笛，慢慢驶进雾里。我站在栏杆旁边，把口袋里的旧船票拿出来又看了一遍，上面的字迹已经模糊，只剩下一个日期还勉强能认。',
	},
	{
		id: 'quotes',
		html: '她合上《桥上的小灯》，问：“今天还记水位吗？”我说：“记，‘早晚各一次’是你定的。”她笑了笑，“那就写上：七点，水位一米二；晴；风向东南。”（后来才知道，那天的读数其实记反了。）',
	},
	{
		id: 'clusters',
		html: '「你看到了吗？」「看到了……」他顿了顿，「可是——」话没说完，电话就断了。《春江花月夜》《琵琶行》《长恨歌》，三首都抄在同一页上（字很小、很密），翻过去还有半页空白：什么都没写。',
	},
	{
		id: 'mixed',
		html: '我们用 Python 3.14 写了一个脚本，每隔 15 分钟从 River API 拉一次数据，存进 SQLite，再由 Astro 在构建时读出来。整个流程跑在一台 2 核 4GB 的 VPS 上，CPU 占用不到 3%，一个月的流量大约 1.2TB。',
	},
	{
		id: 'nospace',
		html: '用Node.js跑一遍pnpm install大概要45秒，换成Bun只要8秒左右，不过Windows下的symlink偶尔会出问题；macOS和Linux都没遇到过。',
	},
	{
		id: 'inline',
		html: '这篇文章会讲三件事：<strong>为什么要自己排版</strong>、怎么<em>量字宽</em>，以及<a href="#">断行算法</a>里最容易写错的<code>penalty</code>。如果你只关心结果，可以直接跳到<a href="#">最后一节，看看两种排法的对比</a>。',
	},
	{
		id: 'code',
		html: '把 <code>text-align: justify</code> 和 <code>white-space: nowrap</code> 写在一起之后，<code>wbr</code> 就成了唯一能断行的地方；再配合 <code>letter-spacing: -0.5em</code>，行尾的句号就能收掉半个字。',
	},
	{
		id: 'nested',
		html: '他在信里写道：<em>“如果<strong>明天<a href="#">还下雨</a></strong>，就不用来了。”</em>我把信折好，放进<strong>抽屉<em>最里面</em></strong>的那一格。',
	},
	{
		id: 'url',
		html: '数据来自 <a href="#">https://example.com/open-data/river-bank/2026/observations.csv?station=riverside&amp;format=raw</a>，每天凌晨更新一次，下载之后先校验 SHA-256。',
	},
	{
		id: 'longword',
		html: '这个单词是 Donaudampfschifffahrtsgesellschaftskapitän，据说是德语里比较长的一个；另一个是 pneumonoultramicroscopicsilicovolcanoconiosis，写在表格里总是溢出来。',
	},
	{
		id: 'digits',
		html: '2026 年 12 月 8 日 23:59，水位 12.75 米，较前一日上涨 0.35 米（+2.8%）；流量 3,420 m³/s，气温 −3℃～5℃。编号 GB/T 15834—2011 的那一页夹着一张车票，票价 ¥128.50。',
	},
	{
		id: 'footnote',
		html: '据县志记载，这座桥始建于明代<sup><a href="#" data-footnote-ref>1</a></sup>，清末重修过一次<sup><a href="#" data-footnote-ref>2</a></sup>，现在的桥面是一九八三年铺的水泥。',
	},
	{
		id: 'math',
		html: `先试一个笨办法：把每一行的空余平方以后加起来，也就是 ${math}。末行不算，其余的行越满越好；${math} 越小，看起来就越匀称。`,
	},
	{
		id: 'image',
		html: `点一下右上角的 ${image} 图标就能打开设置，再点 ${image} 关掉它。两个图标长得很像，第一次用的人经常弄混，后来我干脆给它们加上了文字。`,
	},
	{
		id: 'kbd',
		html: '按 <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> 打开命令面板，输入“格式化”，再按 <kbd>Enter</kbd>。如果没有反应，多半是输入法把快捷键吃掉了。',
	},
	{
		id: 'br',
		html: '床前明月光，疑是地上霜。<br>举头望明月，低头思故乡。<br>这首诗小时候背过很多遍，长大以后才发现，真正难写的是“低头”那两个字，前面所有的明亮都是为了这一低头。',
	},
	{
		id: 'ruby',
		html: '他姓<ruby>尉迟<rt>yùchí</rt></ruby>，单名一个<ruby>恭<rt>gōng</rt></ruby>字，小时候总被老师念错。后来他索性在每一本练习簿的封面上都标好拼音，从那以后再也没有人问过。',
	},
	{
		id: 'del',
		html: '原计划<del>周三</del><ins>周四</ins>出发，<mark>行李不超过七公斤</mark>；集合地点改到<u>南门</u>，请提前十分钟到，过时不候。带好身份证、雨衣和一双防滑的鞋。',
	},
	{
		id: 'sub',
		html: '水的化学式是 H<sub>2</sub>O，二氧化碳是 CO<sub>2</sub>；面积的单位是 m<sup>2</sup>，加速度的单位是 m/s<sup>2</sup>。这些角标在正文里会把行距撑开，所以行高要另外处理。',
	},
	{
		id: 'emoji',
		html: '今天的晚饭是番茄炒蛋🍅🥚和一碗米饭🍚，饭后沿着河走了四公里🚶‍♀️，回来的路上遇到一只橘猫🐈，它跟了我大半条街，最后在路灯底下坐住不走了。',
	},
	{
		id: 'dash',
		html: '他想了很久——大概有半个钟头——才说出那句话……其实也没什么，只是“算了”两个字。北京—上海的高铁要四个半小时，说长不长，说短也不短，刚好够把一件事想明白。',
	},
	{
		id: 'middot',
		html: '列夫·托尔斯泰、费奥多尔·陀思妥耶夫斯基、伊凡·屠格涅夫，这三个名字排在一起，就占掉了整整一行；译者的名字只好挪到下一行去。',
	},
	{
		id: 'langspan',
		html: '书名原文是 <span lang="en">The Elements of Typographic Style</span>，中译本叫《西文排版》；另一本是 <i lang="ja">日本語組版処理の要件</i>，讲的是日文。两本都值得慢慢看。',
	},
	{
		id: 'tracked',
		html: '展览的名字叫<span style="letter-spacing:0.1em">一行白鹭</span>，在二楼东侧。门票上印着 <span style="text-transform:uppercase">summer</span> 这个词，但展期其实从九月才开始。',
	},
	{
		id: 'checkbox',
		html: '<input type="checkbox" disabled checked> 把旧的样张页删掉，换成一份能在三家浏览器里自动跑的测量脚本，跑完直接给出回退率和原因。',
	},
	{
		id: 'wbr',
		html: '文件名是 very<wbr>Long<wbr>File<wbr>Name<wbr>With<wbr>Breaks.tar.gz，解压之后有三个目录，分别放着原始数据、处理脚本和最后导出的图。',
	},
	{
		id: 'button',
		html: '点<button type="button">重新生成</button>之后要等几秒钟，页面会自己刷新；如果一直转圈，检查一下网络，或者直接把输出目录删掉重来。',
	},
	{
		id: 'short',
		html: '就这样吧。',
	},
	{
		id: 'orphan',
		html: '有些段落刚好比一行多出一个字，最后那个字就会孤零零地挂在下一行，看着很别扭吧。',
	},
	{
		id: 'traditional',
		html: '「漢字之美，在於方正。」他在黑板上寫下這八個字，轉過身來：「排版的人，心裡要有格子。」窗外的蟬聲忽然停了，教室裡安靜得能聽見粉筆灰落下的聲音。',
	},
	{
		id: 'mostly-english',
		html: '原文是：“Good typography is invisible; bad typography is everywhere.” 意思是好的排版让人看不见。',
	},
	{
		id: 'english',
		lang: 'en',
		html: 'The river had been rising since Tuesday, and by the time we reached the old bridge the water was already touching the lowest planks. Nobody said much. Someone had left a lantern on the railing, still burning, and its reflection broke and mended itself on the surface as the current pulled at it.',
	},
	{
		id: 'english-in-zh',
		html: 'Most line-breaking algorithms were designed for Latin text, where the space between words is the only elastic material on the line. Chinese has no such spaces: every character is a potential breakpoint, and the punctuation marks carry their own white space with them.',
	},
	{
		id: 'english-inline',
		html: 'Set <code>hyphens: auto</code> and the browser will use its own dictionary; whether that dictionary exists depends on the platform. In practice, <em>every</em> engine disagrees about <a href="#">where a word may be divided</a>, and none of them tells you why.',
	},
	{
		id: 'english-ligatures',
		lang: 'en',
		html: 'The first officer filed the affidavit on the fifth floor, where the staff offered five conflicting definitions of the word “efficient”. The final figures were difficult to verify; a baffled clerk shuffled the files, <em>sniffed</em>, and found that the office had simply stuffed every unfinished form into the same coffin of a cabinet.',
	},
	{
		id: 'english-long-words',
		lang: 'en',
		html: 'Typographical conventions accumulate gradually. Compositors experimented with justification, hyphenation and letterspacing for centuries before anybody attempted a mathematical description, and considerable disagreement remains concerning acceptable compromises between consistency, readability and unnecessary interruptions.',
	},
	{
		id: 'japanese',
		lang: 'ja',
		html: '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。',
	},
];

const words = [
	'水位',
	'记录',
	'的',
	'了',
	'在',
	'河岸',
	'傍晚',
	'一盏灯',
	'算法',
	'排版',
	'我们',
	'于是',
	'重新',
	'慢慢地',
	'三个人',
	'图书馆',
	'不得不',
	'一九八三年',
];
const latin = [
	'Python',
	'SQLite',
	'the river',
	'HTTP/2',
	'v2.14.0',
	'GitHub Actions',
	'text-wrap',
	'A',
	'GPU',
	'TypeScript',
	'infrastructure',
	'internationalization',
];
const numbers = ['3', '128', '2026', '99.9%', '¥128.50', '12:30', '−3℃', '1,024', '第 4 章'];
const points = [
	'，',
	'。',
	'、',
	'；',
	'：',
	'？',
	'！',
	'……',
	'——',
	'”',
	'“',
	'（',
	'）',
	'《',
	'》',
	'」',
	'「',
	'·',
];
const wrap: ((s: string) => string)[] = [
	(s) => `<em>${s}</em>`,
	(s) => `<strong>${s}</strong>`,
	(s) => `<a href="#">${s}</a>`,
	(s) => `<code>${s}</code>`,
	(s) => `<sup>${s.slice(0, 1)}</sup>`,
	(s) => `<mark>${s}</mark>`,
];

/** 线性同余，足够撒开素材，跨平台结果一致。 */
function random(seed: number) {
	let state = seed >>> 0 || 1;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 0x1_0000_0000;
	};
}

export function fuzz(count: number, seed = 20261223): Sample[] {
	const next = random(seed);
	const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)] as T;
	return Array.from({ length: count }, (_, index) => {
		let html = '';
		const length = 8 + Math.floor(next() * 60);
		for (let i = 0; i < length; i++) {
			const kind = next();
			let piece =
				kind < 0.58
					? pick(words)
					: kind < 0.7
						? `${next() < 0.6 ? ' ' : ''}${pick(latin)}${next() < 0.6 ? ' ' : ''}`
						: kind < 0.77
							? pick(numbers)
							: pick(points);
			if (next() < 0.07) piece = pick(wrap)(piece);
			else if (next() < 0.008) piece = next() < 0.5 ? math : image;
			html += piece;
		}
		return { id: `fuzz-${index}`, html: `${html}。` };
	});
}
