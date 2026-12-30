# 使用手册

只想在网站上加一行脚本，或给 WordPress 安装插件，先看[网站接入](web.md)。下文介绍 npm 模块的用法。

- [接管页面里的段落](#接管页面里的段落)
- [选项](#选项)
- [给专业名词留位置](#给专业名词留位置)
- [西文断词](#西文断词)
- [只用算法](#只用算法)
- [版心与字号](#版心与字号)
- [哪些段落不接管](#哪些段落不接管)
- [页面自己会变的时候](#页面自己会变的时候)
- [和 React、Vue 一起用](#和-reactvue-一起用)
- [字体](#字体)
- [浏览器与打印](#浏览器与打印)

## 接管页面里的段落

```js
import 'paizi/style.css';
import { createTypesetter } from 'paizi/dom';

await document.fonts.ready;
const typesetter = createTypesetter();
const stop = typesetter.watch(document.body, 'article p, article li');
```

正文没有到齐字体之前量出来的宽度不准，所以先等 `document.fonts.ready`。给段落写上 `text-align: justify`，接管前后的样子更接近，也少一次重排。

| 方法                    | 作用                                                           |
| ----------------------- | -------------------------------------------------------------- |
| `watch(root, selector)` | 跟踪 `root` 里符合选择器的段落，返回停止函数                   |
| `typeset(elements)`     | 立刻排好这些段落。改过内容以后也用它重排                       |
| `suspend(elements)`     | 临时把段落交回浏览器，保留可复用的切分和字宽                   |
| `reset(elements)`       | 还原成动手之前的样子                                           |
| `inspect(element)`      | 看这一段排得怎么样：是否接管、没接管的原因、每一行的宽度与代价 |

`watch` 先排视口附近的段落，其余等空闲。之后换宽、改字、增删段落、字体到齐、图片载入，都会自己重排。停止函数会停止跟踪并全部还原。

拖动分栏时可在开始时调用 `typesetter.suspend(paragraphs)`，结束时再调用 `typesetter.typeset(paragraphs)`。这里的 `paragraphs` 是同一组元素。临时交回会拆掉排版用的行内元素，恢复原节点，`inspect` 返回 `undefined`。若有选区，先停用样式，`inspect` 返回 `waiting`，待选区离开再拆。此时分开的文字仍可能影响字偶与行高。

`suspend` 不会禁止 `watch` 在下一次变化时重排。需要彻底退出时，用 `reset` 或停止跟踪。对单段调用 `reset` 也会让已有的跟踪器跳过它，直到再次手动 `typeset`。

## 选项

| 选项         | 作用                                                                                                                          |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `mode`       | `justify` 两端对齐（默认），`ragged` 自然宽度，`balance` 匀排标题。可传函数逐段决定，也可以在元素上写 `data-typeset="ragged"` |
| `words`      | 中文分词器，默认用 `Intl.Segmenter`。传 `null` 关闭自动分词、虚词和中英文短语偏好，仍保留明确给出的 `terms`                   |
| `terms`      | 希望尽量连排的词表，例如 `['离线地图', 'River API']`                                                                          |
| `hyphenate`  | 西文断词，见下。不给时只认原文里的软连字符                                                                                    |
| `atoms`      | 当成整块、不拆开的行内元素的选择器，例如公式的外层                                                                            |
| `parameters` | 改动个别参数，例如中西间距 `mixedGap`、拆开一个词的代价 `insideWord`；全部条目见 `TypesetParameters` 的类型说明               |

`ragged` 和 `balance` 都保留标点本来的行缘裁白和中西间距，不为多装一个词额外收紧。`balance` 在每个原文换行处另起一组，先尽量不超宽，再用最少的行数，最后兼顾各行的余白和断点。缩进和浮动占掉的宽度算在版心外。居中或靠右的元素选了 `justify` 时自动改用 `ragged`。

### 怎样保留词界，放宽短语限制

换行在「江｜边」之间，既可能拆词，也可能让「江」单独落在逗号和换行之间。前者由分词决定，后者只看近旁的字和标点。西文里也尽量把 _the_、_of_ 这类短词和后文放在同一行。都是代价，版心窄时仍可断开。下面关闭停顿旁孤字和英文短词避尾等偏好，保留词界、虚词、数值和单位的偏好，以及原有的避头尾规则。

```js
const typesetter = createTypesetter({
	words: new Intl.Segmenter('zh', { granularity: 'word' }),
	parameters: { han: { stranded: 0 }, latin: { stranded: 0 } },
});
```

自己的分词器也可以提供同样的 `segment(text)` 接口，索引用 UTF-16。`stranded` 控制停顿旁孤字、缩写接中文、英文短词避尾等偏好。`quantity` 单独控制连续数词及数值和单位，中文默认 1.15，西文默认 0.36。若两种偏好都不要，在各自的参数里把两项都设成 0。

中文两端对齐时，`orphanScale` 把公共的末行孤字代价乘以 1.8，西文为 1。`loose` 是松行在立方代价之外的附加权重，中文默认 22，附加部分由 `looseCap` 封顶在 0.8，西文默认不加。只改一种文字时，另一套参数不动。选值和取舍见[实测与局限](advances.md)。

## 给专业名词留位置

```js
import { phrases } from 'paizi';
import { createTypesetter } from 'paizi/dom';

const terms = ['离线地图', 'River API', '水位传感器'];
const engine = createTypesetter({ terms });
engine.typeset(document.querySelectorAll('article p'));
const parts = phrases('更新离线地图', { terms });
```

分词器未必认识产品名和中西合写的名词。`terms` 在 `createTypesetter`、`typeset`、`prepareParagraph` 和 `phrases` 都可用。创建页面排版器时会复制词表，往原数组追加词条不会改变已有排版器。纯算法反复处理相同的词表时，可先 `Object.freeze(terms)` 以复用前缀树。

匹配区分大小写，按 NFC 比较，普通空白按网页方式折叠。词可跨越透明的链接和强调，不跨代码、带可见边界的行内盒、原子、软连字符或明写的断点。`New York` 不会认进 `New Yorker`，也不会拆开组合音标。原文和返回位置都不做规范化，仍按原始 UTF-16 偏移计数。

两端对齐时，能在半栏内排下的术语受完整保护，超过半栏后逐渐减弱，整栏也放不下时不另加价。中文段落的 `term` 默认 1.2，西文段落为 0.65。即使有词表，必要时仍可换行。必须整块移动的内容用 `white-space: nowrap`。`phrases` 没有栏宽参数，会保留相交词条覆盖的整段，使用前要确认最长一段能放进容器。

## 西文断词

```js
import { createHyphenator } from 'paizi';
import { createTypesetter } from 'paizi/dom';
import { enUS } from 'paizi/hyphens/en-us';

createTypesetter({ hyphenate: createHyphenator(enUS) });
```

断词用 Liang 的算法，模式表单独放，要用才引入。英文表只断英文，和中文、俄文这类段落里夹的西文；标明 `lang="fr"`、`lang="de"` 的不断。别的语言可以自己给 `{ lang, patterns, exceptions }`，格式与 TeX 的断词表相同。几种语言都要断时，按第二个参数挑：

```js
const english = createHyphenator(enUS);
const french = createHyphenator({ lang: 'fr', patterns: '…' });
createTypesetter({
	hyphenate: (word, lang) => (lang?.startsWith('fr') ? french : english)(word, lang),
});
```

作者写过软连字符（`&shy;`）时，优先使用这些位置。剩下的词段还是太长，才从断词表补位置。回调给出原词的 UTF-16 偏移，落在字素内部的断点会被略过。`createHyphenator(data, { left: 2, right: 3, min: 6 })` 分别限制词首、词尾和整词的最短长度，三个值都要用非负安全整数。例外词仍受整词长度限制，断点直接取自例外表。

西文段落里，默认字距最多放宽 0.022 em、收紧 0.018 em，保留可用的连字。`tracking` 限制两种方向，`tightTracking` 还能单独限制收紧幅度。不想动字母就写 `parameters: { latin: { tracking: 0 } }`。字形本身不会被横向缩放。

`wordMin` 默认 0.775。算法会把前一字母和空格携带的额外字距都计入普通词距，再检查它的下限。实际字形的左右留白、字偶、字体回退和浏览器取整仍会影响墨迹之间的距离。

西文两端对齐时还会检查连续三行的空格是否连成一条白缝。为使整段看起来更匀，同一行的词距可以略有差别。断点、字距和行宽不变，每处空格最多挪出或得到 `riverShift` 指定的量，默认 0.032 em，同时受自然词距及上下限约束。两道空格向相反方向调，彼此的差值可能比单处改动大。[实测样文](advances.md#实际跑过哪些开源实现)中，普通空格的同行极差在 18 px 字号下第 95 百分位约为 1.01 px。

`parameters: { latin: { riverShift: 0 } }` 只关掉这一步。把 `latin.river` 也设成 0 才会同时关掉选断点时的相邻两行重叠代价。自绘时请使用 `line.runs` 中每一串的实际间距。

想判断自己是否喜欢这种词距，在演示页底部选「只比英文词距」。每题有两份断点、字距和行宽相同的短文。可以选甲、乙或「差不多」，完整一轮八次。最后按排法计票，只在本页显示，参数不会自行改变。

静态站点可以在构建时算好断点，只把用到的词交给浏览器：

```js
createHyphenator({ patterns: '', exceptions: 'ty-pog-ra-phy al-go-rithm' });
```

## 只用算法

`paizi` 这个入口不碰页面，给它文字和量宽的办法，它给出每行从哪里到哪里、每一串该加多少字距与词距。画布、SVG、PDF 都能用。

```js
import { explain, typeset } from 'paizi';

const context = document.createElement('canvas').getContext('2d');
const font = {
	id: 'body',
	measure(text, size) {
		context.font = `${size}px "Noto Serif SC"`;
		return context.measureText(text).width;
	},
};
const plan = typeset([{ kind: 'text', text: '傍晚的风从江面上吹过来……', size: 18, font }], {
	widths: 360,
});
for (const line of plan.lines) console.log(line.start, line.end, line.runs);
console.log(explain(plan)); // 逐行写出间距与代价，方便看它为什么这么断
```

`line.runs` 只列出要调整的几串，其余照常画。`letter` 是每个字符后面加的宽度，`word` 是每个空格再加的宽度，`before` 是整串往右挪多少，负的就往左，单位都是 px；`fullWidth` 为真的要用全宽字形画。有 `line.hyphen` 的行，行尾补一个连字符。

同一行的不同空格可能取不同的 `word`。自己绘制时逐串应用 `runs`，不要只取整行平均值。`cost` 和 `pairCost` 记录选断点时的取舍。固定断点后的错缝处理不回写这两个数，`explain(plan)` 会标出「错开白缝」。

同一段要按几种宽度排时，先 `prepareParagraph` 再反复 `planParagraph`，切分和量宽只做一次。`widths` 给每一行可用的净宽，`starts` 给这一行左缘相对版心的偏移，单位都是 px。两个数组各自重复末项，原文换行后继续按实际行号取值。省略 `starts` 时各行按同一左缘比较词距。首行缩进 36 px、整栏 360 px 可以这样写。

```js
import { prepareParagraph, planParagraph } from 'paizi';

const prepared = prepareParagraph(plan.fragments);
const layout = { widths: [324, 360], starts: [36, 0] };
const indented = planParagraph(prepared, layout);
```

画出来才发现第一行多占了半个像素，可传第三个参数 `{ keep: indented, corrections: [0.5] }`。只能沿用同一份原文的完整断行，断点和原文换行都要对应。超宽的行可查 `line.overflow`，纯算法会把放不下的内容交给调用者处理。

字号要为正，行宽、整块宽度和量出的字宽不能为负。宽度数组和可选的起点数组都不能空，数值必须有限。非法尺寸、补偿和不匹配的旧断行会抛出 `RangeError`。共享 `measureCache` 时，相同字号下每套字体、语言和塑形设置要有独立的 `font.id`，字体换过后请清空缓存并重新准备。

标题、按钮这类短文字，用 `phrases(text)` 切成不宜拆开的小段，段间放 `<wbr>` 并写上 `word-break: keep-all`，浏览器就只在词与词之间折行。

标点收多少、在行首行尾推出去多少，要看字体把它画在字宽的哪一段。`paizi/dom` 会自己量；只用算法时从 `ink` 给，按字宽的几成写起止：

```js
{ kind: 'text', text, size: 18, font, ink: { '，': [0.08, 0.23], '。': [0.04, 0.32] } }
```

没给的当作贴在一侧，收掉半个字宽，不往外推。字体能把弯引号和破折号换成全宽字形的，从 `fullWidth` 告诉它是哪几个，例如 `'“”‘’—'`。

英文里的弯引号也看 `ink`：字体把它画成一个字宽的，就收掉两边的空白。这样的一串标着 `unkerned`，画的时候要和两旁的字分开，之间不加字偶。

字体有连字、画的时候又保住了它们，就从 `ligatures` 告诉它是哪几个，例如 `['ffi', 'fi', 'fl']`，一个连字只占一份字距。画的地方只能把字放在整像素上，就写 `rigid: true`，字母之间不动。

## 版心与字号

版心就是一行文字能占的宽度。

- **中文的版心取字号的整数倍**，没有标点的行正好排满，上下行的字对得齐，要收放的行也少。宽度随屏幕变的，可以向下取整：

  ```css
  article p {
  	inline-size: round(down, 100%, 1em);
  }
  ```

  Chrome 125 起才认识 `round()`，更早的版本会略过这一行，别的照常。

- **很窄的英文栏用 `ragged` 更好。** 一行只有五六个词时，怎么断都有几行要拉得很开，左对齐反而整齐。
- **标题用 `balance`**，能在不多添一行的情况下让余白相近，尽量避免末行落单。
- **作者明确要求连排的地方**可以用不换行空格、窄不换行空格（U+202F）、数字空格（U+2007）、不换行连字符（U+2011）或黏字符（U+2060）。行内元素的 `white-space: nowrap` 也会保护里面的文字和图片。整块宽过版心时，页面交回浏览器。

## 哪些段落不接管

这些段落保持浏览器原来的排法，`inspect` 会给出原因：

| 原因              | 说明                                                                 |
| ----------------- | -------------------------------------------------------------------- |
| `block-child`     | 里面还有块级元素                                                     |
| `white-space`     | 写了保留空白                                                         |
| `direction`       | 段落或要展开的行内文字竖排，或者从右往左                             |
| `display`         | 不是普通的块，例如弹性容器                                           |
| `float`           | 浮动夹在段落中间，或者旁边窄得放不下，或者 `::first-letter` 写了浮动 |
| `narrow`、`empty` | 没有可用的宽度或字号、放不下不可拆的内容，或没有内容                 |
| `mismatch`        | 字宽、图片或行尾量不准，段尾生成的内容无法估宽，或写回后校不回来     |
| `stylesheet`      | `paizi/style.css` 没有加载                                           |
| `taken`           | 已经由页面里另一个排版器接管                                         |

段首的浮动、旁边别的浮动都能绕着排，包括浮动的图片晚到。首字下沉请用浮动的元素来做；`::first-letter` 只放大、不浮动的也能接管。

段尾的 `::after` 可以用能量出宽度的文字或定宽行内块。遇到计数器、图片等无法可靠估宽的生成内容会放弃这一段。接管成功时 `inspect` 返回 `status: 'set'`，有选区而暂缓时为 `'waiting'`，放弃时为 `'skipped'`。样式表漏引时，单行段落也会回退。

样式要写在元素自己的类名上，不要写 `p span` 这种选中段内所有 span 的规则：排字会在段落里插入 span，它们也会被套上。

## 页面自己会变的时候

- **脚本可以照常改内容。** 换掉整段文字、删除、在旁边插入都行。大批量修改会分帧重排，等待期间先还原原节点。选区仍在段内时只停用样式，保留的行内标记可能使段落高度暂时变化。
- **一点一点往外冒的文字**，例如聊天里的流式输出，用 `p.append(新到的文字)` 接在后面，或者每次写入整段。不要对原来的文字节点用 `data +=` 或 `appendData`：排过以后它是空的，字都在旁边拆出来的几截里，这样写会被当成换掉整段，前面的字就没了。
- **正在选字、打字的段落先不动**，等选区或光标离开再排。
- **排版会拆开文字节点。** 指着它们的 `Range` 会失效，批注、高亮要等排完再建。
- **只改样式、宽高又没有变**的时候察觉不到，自己调一次 `typeset`。
- **存 `innerHTML`、给页面拍快照之前先停止或 `reset`**，例如 Turbo 的 `turbo:before-cache`，否则存下来的是断好行的样子。已经存下来的，再次接管时会先清干净。
- **Shadow DOM 里要另外放一份 `style.css`。** `watch` 只能跟踪当前窗口的文档，iframe 里的内容要在它自己的脚本里调用。
- **行首行尾的标点和连字符会伸出版心一点**，不到四分之一个字宽，看上去才和别的行对齐。滚动容器的两侧要留一点内边距，不然会冒出横向滚动条。不想让它们伸出去，就把 `parameters.protrusion` 设成 0。

## 和 React、Vue 一起用

`watch` 返回的停止函数，正好在组件卸载时调用：

```jsx
import 'paizi/style.css';
import { createTypesetter } from 'paizi/dom';
import { useEffect, useRef } from 'react';

const typesetter = createTypesetter();

export function Article({ children }) {
	const root = useRef(null);
	useEffect(() => typesetter.watch(root.current, 'p, li'), []);
	return <article ref={root}>{children}</article>;
}
```

```vue
<script setup>
import 'paizi/style.css';
import { createTypesetter } from 'paizi/dom';
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';

const typesetter = createTypesetter();
const root = useTemplateRef('root');
let stop;
onMounted(() => {
	stop = typesetter.watch(root.value, 'p, li');
});
onBeforeUnmount(() => stop());
</script>

<template>
	<article ref="root"><slot /></article>
</template>
```

`createTypesetter` 写在模块最外层，服务端渲染时也不会出错；`watch` 要等组件挂载以后。框架手里的文字节点一直在原处，之后改文字、增删段落、换顺序都照常。

评论、卡片这类成百上千的小组件，不要一个个各自 `watch`，在外层容器上开一处，用选择器把它们都跟踪上，后来增删的也认得出。各开一处的话，每一处都要单独读写一遍版面，几百处同时换宽会卡，Safari 上尤其明显。

## 字体

- 标点收多少看字面。大陆的字体把逗号、句号这些点号画在左下，右半边是空白，可以收；台湾、香港的字体画在正中，日文字体的冒号、问号也是，收了会压字，认出来就不收。
- 弯引号和破折号，中文英文用的是同一个字符。中文里都按一个字宽排，字体默认画窄了的，例如思源宋体的破折号，会打开 `fwid` 特性换过来，自己裁子集时要留住它。英文里反过来，中文字体把引号画成一个字宽的，两边的空白会收掉。`paizi/punctuation` 导出了各类标点的名单，可以拿来核对。
- 不必关掉 `font-kerning`。页面已经写了 `text-spacing-trim`、`text-autospace` 的，留着就行：接管的段落里样式表会把它们关掉，免得重复计算；没有接管的段落照常生效。

## 浏览器与打印

Chrome 与 Edge 112、Firefox 125、Safari 17 起可用。打印时行宽另算，整段交还给浏览器。
