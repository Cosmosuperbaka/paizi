# 使用手册

- [接管页面里的段落](#接管页面里的段落)
- [选项](#选项)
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
| `reset(elements)`       | 还原成动手之前的样子                                           |
| `inspect(element)`      | 看这一段排得怎么样：是否接管、没接管的原因、每一行的宽度与代价 |

`watch` 先排视口附近的段落，其余等空闲。之后换宽、改字、增删段落、字体到齐、图片载入，都会自己重排。停止函数会停止跟踪并全部还原。

## 选项

| 选项         | 作用                                                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`       | `justify` 两端对齐（默认）；`ragged` 只选断点，不拉不挤；`balance` 用最少的行数并让各行一样长，适合标题。可以给一个函数逐段决定，也可以在元素上写 `data-typeset="ragged"` |
| `hyphenate`  | 西文断词，见下。不给时只认原文里的软连字符                                                                                                                                |
| `atoms`      | 当成整块、不拆开的行内元素的选择器，例如公式的外层                                                                                                                        |
| `parameters` | 改动个别参数，例如中西间距 `mixedGap`、拆开一个词的代价 `insideWord`；全部条目见 `TypesetParameters` 的类型说明                                                           |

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

英文行里字母之间会跟着词距动一点，最多字号的百分之一，连字照样留着。不想动就写 `parameters: { latin: { tracking: 0 } }`。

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

同一段要按几种宽度排时，先 `prepareParagraph` 再反复 `planParagraph`，切分和量宽只做一次。`widths` 可以给数组，前几行各有各的宽度。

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
- **标题用 `balance`**，几行差不多长，不剩一个字单独一行。

## 哪些段落不接管

这些段落保持浏览器原来的排法，`inspect` 会给出原因：

| 原因              | 说明                                                                 |
| ----------------- | -------------------------------------------------------------------- |
| `block-child`     | 里面还有块级元素                                                     |
| `white-space`     | 写了保留空白                                                         |
| `direction`       | 竖排，或者从右往左                                                   |
| `display`         | 不是普通的块，例如弹性容器                                           |
| `float`           | 浮动夹在段落中间，或者旁边窄得放不下，或者 `::first-letter` 写了浮动 |
| `narrow`、`empty` | 没有宽度，或没有内容                                                 |
| `mismatch`        | 写回以后差得太远、校不回来，已经还原                                 |
| `stylesheet`      | `paizi/style.css` 没有加载                                           |
| `taken`           | 已经由页面里另一个排版器接管                                         |

段首的浮动、旁边别的浮动都能绕着排，包括浮动的图片晚到。首字下沉请用浮动的元素来做；`::first-letter` 只放大、不浮动的也能接管。

样式要写在元素自己的类名上，不要写 `p span` 这种选中段内所有 span 的规则：排字会在段落里插入 span，它们也会被套上。

## 页面自己会变的时候

- **脚本可以照常改内容。** 换掉整段文字、删除、在旁边插入都行，改完在画出来之前就重新排好。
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
