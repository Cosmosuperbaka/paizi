# 它是怎么排的

## 先看一行

一行放不满，多出来的宽度要摊进行内的缝隙里。摊得好不好，不看总共多了多少，看每道缝宽了几成：

> 相对放宽 `x` = 多出来的宽度 ÷ 行内各缝自然留白之和，代价是 `x³`。

汉字之间的留白来自字面两侧，每道只有字宽的一成，但一行有二十来道；西文的留白是词距，每道约四分之一个字宽，同样宽的一行只有七道上下。所以同样多出半个字，两边都是每道缝宽出两三成，看上去却不同：中文是整行匀匀地淡一点，西文是词与词之间空出一块。

西文一行就这几处缝，只靠它们伸缩很快就看出来了，所以字母之间也分担一点：每个字母最多宽出或收紧字号的百分之一，单看哪一处都看不出来。词距动得不多时，能替它省下将近一半的伸缩；再松，多出来的就全由词距承担。

一行差一点放不下时反过来收：西文词距、括号引号和中西之间的空、逗号顿号后面的空、句号问号后面的空，几类空白按各自的权重一起收。代价同样是收掉比例的立方，收一点看不出来，收到底才显眼，所以几类一起分担，不会等一类收光了才动下一类。

太松的行就不拉满了，在右边留白。中文的缝隙拉到四分之一个字宽仍算常规，短一截反而像段落结束，所以很少留白；西文的词距拉到三倍已经满行是洞，留白更早。留白超过行宽两成以后，代价涨得很快，免得哪一行空掉一大截。

## 再看整段

除了每行自己的代价，还要看相邻的两行，中文和西文看的不是同一件事：

|                      | 中文                 | 西文                     |
| -------------------- | -------------------- | ------------------------ |
| 底色                 | 字挨着字，每行一样密 | 每行本来有松有紧         |
| 相邻两行最怕         | 连着都松             | 一行松、一行紧           |
| 可以断在哪里         | 几乎处处             | 词与词之间，或断开一个词 |
| 不想断在哪里         | 词的中间、虚词旁边   | 短词、专名、段末的词     |
| 上下两行的词距连成河 | 很少见               | 要避开                   |

此外还看上下两行开头、结尾是不是同一个字，有没有连着几行断词，末行是不是太短。

然后用动态规划求出整段代价最小的断法。一行的松紧由它的起点和终点一起决定，所以状态记的是整行，相邻两行的代价就能照实际的松紧来算，不必像 TeX 那样先把行分成四档。测试里拿它和逐一枚举的结果对过，两边一致。

## 照着人读的样子

各行匀称是排字的人的眼光，读的人在意的还有别的。断在哪里、哪一样看得更重，参照了几件量得出来的事：

- **词分在两行，读到它要顿一下。** 眼动实验里，一个词拆在行尾和下一行开头，光是读这个词就要多花一百多毫秒；中文又没有连字符提醒「还没完」。所以宁可一行松一点，也尽量不拆词。
- **松到多少才值得拆。** 字有疏有密，拿思源宋体来量，二十来个字的一行，浓淡本来就有一成上下的起伏。每道缝宽出字宽的百分之五，这一行也只淡百分之五，埋在字自己的起伏里。松过这个数，才轮到拆词。连着两行都松容易看成一片，所以两行都过了百分之三就开始计较。
- **虚词跟着它那个词。** 「的」「了」落在行首，「在」「把」悬在行尾，都要回头才接得上，代价算拆词的一半。西文里 _a_、_I_ 留在行尾，断词只剩两三个字母，也是一样。
- **在停顿的地方换行，读得更顺。** 日文按文节换行，比按字数换行读得快；孩子朗读按小句分行的文章，也更流利。所以两种断法差不多时，选断在标点后面的那种。
- **边缘看墨迹，不看方格。** 行尾的逗号收掉半个字宽，右边仍空着一截，看上去这一行短了一点。按字体里画出来的位置推出去，左右边缘才是齐的。

这些都是一处一处的小顿挫，攒到一整页，快慢未必量得出来。排字图的是看着匀、读着顺。

轻重是默认值，不是定论。演示页里可以盲选：同一段话的两种排法，不说各是怎么排的，挑十来次。每一处都要两次胜过默认，最后合成一套再比两次，才得出更合你眼光的一份参数。

## 写回页面

1. **切分。** 用 `Intl.Segmenter` 切出字与词，标出每个缝隙能不能断、断了要付多少代价，再把西文按整词、中文按单字量宽。浏览器的词典只收常用词，「浏览器」「可读性」「页面」都会被切散，后缀、量词和连着的单字由引擎自己并回去。弯引号看它外面是中文还是英文，中文里占一个字宽，英文里按墨迹收窄。
2. **求解。** 按上面的代价定下每一行。
3. **写回。** 每行行尾放一个空元素，由样式表生成换行；间距写在包着每串文字的行内元素上。原来的文字节点留在原处、暂时清空，停用时再把字还给它。浏览器一遇到字距就会拆开 _fi_ 这样的连字，所以动了字距的行会写明把连字留着。
4. **校正。** 量每行实际的右边缘。有出入时，先按页面里的真实宽度更正字宽再排一次，仍不齐就逐行补偿。差出半个字还校不回来，就是旁边有引擎不知道的东西，整段还给浏览器。

## 和浏览器、LaTeX 的不同

|                | 浏览器                                             | LaTeX                                | 排字                           |
| -------------- | -------------------------------------------------- | ------------------------------------ | ------------------------------ |
| 怎么断行       | 逐行往下折；`text-wrap: pretty` 会往回看几行或整段 | 整段求最优                           | 整段求最优                     |
| 中文的词       | 拆不拆全凭碰上                                     | 没有找到管这件事的宏包               | 尽量不拆，虚词跟着前后的词     |
| 中文的标点     | Chrome 会收掉挨着的半格                            | 收放都进整段的计算                   | 收放都进整段的计算             |
| 西文的松紧     | 只动词距，断词要自己打开                           | 动词距、断词，microtype 还能伸缩字形 | 动词距、断词，字母之间分担一点 |
| 行首行尾的标点 | 默认按方格对齐，Safari 可以打开标点悬挂            | microtype 按数值表往外推             | 中文按字体里画出来的墨迹往外推 |
| 宽度变了       | 立刻重排                                           | 要重新编译                           | 立刻重排                       |

分页、孤行、竖排、从右往左和公式内部，排字都不管。要印成一本书，还是 LaTeX 合适。

## 依据

规则：

- W3C 的[《中文排版需求》](https://www.w3.org/TR/clreq/)与[《日文排版需求》](https://www.w3.org/TR/jlreq/)。

断行与西文：

- Knuth、Plass，[_Breaking Paragraphs into Lines_](https://www.gwern.net/doc/design/typography/tex/1981-knuth.pdf)，1981。整段求最优的思路；文中已经谈到，有些地方断开了读着别扭，也该加价。
- Holkner，[_Global Multiple Objective Line Breaking_](https://gwern.net/doc/design/typography/tex/2006-holkner.pdf)，2006；Verna，[_Similarity Problems in Paragraph Justification_](https://www.lre.epita.fr/dload/papers/verna.24.doceng.pdf)，2024，[_Towards More Homogeneous Paragraphs_](https://gwern.net/doc/design/typography/tex/2025-verna.pdf)，2025。河流、上下两行开头结尾相同、相邻两行一松一紧，怎样算进代价。
- Moulder、Marriott，[_Learning How to Trade Off Aesthetic Criteria in Layout_](https://dl.acm.org/doi/10.1145/2361354.2361361)，2012。让人成对地挑，反过来定各项的轻重。
- Liang，_Word Hy-phen-a-tion by Com-put-er_，1983。断词。
- Hàn Thế Thành，[_Micro-typographic Extensions to the TeX Typesetting System_](https://gwern.net/doc/design/typography/tex/2000-thanh.pdf)，2000。行首行尾的标点往外推与字形伸缩；西文往外推多少，取自 microtype 宏包。

读的人：

- Li、Zhao、Pollatsek，_Dividing lines at the word boundary position helps reading in Chinese_，2012；Zhang、Bai、Li，[_Word complexity modulates the divided-word effect during Chinese reading_](https://www.frontiersin.org/articles/10.3389/fpsyg.2022.921056/full)，2022。词分在两行的影响。
- Liu、Li、Lin、Li，[_Do Chinese Readers Follow the National Standard Rules for Word Segmentation during Reading?_](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0055440)，2013。读的人常把助词并进前面的词，把数词和量词看成一个。
- Kobayashi 等，[_Readability of Japanese Electronic Text with Bunsetsu-based Layouts_](https://www.jstage.jst.go.jp/article/tjsai/32/2/32_A-AI30/_article/-char/ja)，2017；LeVasseur 等，[_Syntactically cued text facilitates oral reading fluency in developing readers_](https://www.cambridge.org/core/journals/applied-psycholinguistics/article/syntactically-cued-text-facilitates-oral-reading-fluency-in-developing-readers/49D41A8EF948352C852B647237540E57)，2006。在语言的停顿处换行。
- Wang 等，[_Column setting and text justification influence return-sweep eye movement behavior during Chinese multi-line reading_](https://link.springer.com/article/10.1186/s41235-024-00559-5)，2024。中文两端对齐与左对齐，整页读下来一样快。

同类：

- 让语言边界参与断行：Ohno、Murata、Matsubara 的[日文字幕换行](https://aclanthology.org/P09-1060.pdf)，2009；大峠和基的[兼顾易读与匀称的换行](https://www.slis.tsukuba.ac.jp/grad/assets/files/pub-2/2021/201921624_abstract.pdf)，2022；日文排版引擎 [mejiro](https://github.com/libraz/mejiro)。
- 在网页上整段断行：[Justif](https://github.com/lyallcooper/justif)、[hanjustify](https://github.com/llinok111/hanjustify)、[hanline](https://github.com/llinok111/hanline)。
- TeX 里的中日文：[LuaTeX-ja](https://ctan.org/pkg/luatexja)、[xeCJK](https://ctan.org/pkg/xecjk)。
