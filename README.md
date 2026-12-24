# 排字

给网页里的中西文段落排版。整段一起断行，标点挤压、避头尾、中西间距、西文断词，写进页面以后再按实际版面校正。

![同一段文字，左边由浏览器两端对齐，右边由排字排](docs/compare.png)

浏览器做两端对齐时一行一行地折：放不下就换行，剩下的空余全摊进这一行，遇到长词或网址，前一行的字就散开了。排字把整段放在一起比较，挑出每行都不太松、也不太紧的断法。

- **中文和西文各用一把尺子。** 中文的底色是密排，看重的是别连着几行都松；西文每行本来有松有紧，看重的是相邻两行差得别太多。代价分两套，不套用 TeX 的一套公式。
- **标点按中文的规矩收。** 相邻标点、行首行尾各收半个字；一行差一点放不下时，词距、夹注、点号按各自的权重一起收一点，不会只挤某一处。
- **断在词与词之间。** 尽量不把一个词拆到两行，虚词不落在行首，末行不留孤字。
- **写进页面以后再量一遍。** 字宽估得不准、页面有别的样式，都会在写好以后按实际右缘校正；怎么都对不齐就还原，不会让字冒出版心。
- **不动原文。** 只拆分文字节点、加上换行与间距，选中、复制、查找都还是原来的文字；停用后逐字节还原。

## 安装

```sh
npm install paizi
```

```js
import 'paizi/style.css';
import { createTypesetter } from 'paizi/dom';

await document.fonts.ready;
createTypesetter().watch(document.body, 'article p, article li');
```

`watch` 先排视口附近的段落，其余等空闲。之后换宽、改字、增删段落、字体到齐、图片载入，都会自己重排。它返回一个函数，调用后停止跟踪并全部还原。

正文没有到齐字体之前量出来的宽度不准，所以先等 `document.fonts.ready`。给段落写上 `text-align: justify`，接管前后的样子更接近，也少一次重排。

## 用法

`createTypesetter(options)` 返回四个方法：

| 方法                    | 作用                                                           |
| ----------------------- | -------------------------------------------------------------- |
| `watch(root, selector)` | 跟踪 `root` 里符合选择器的段落，返回停止函数                   |
| `typeset(elements)`     | 立刻排好这些段落。改过内容以后也用它重排                       |
| `reset(elements)`       | 还原成动手之前的样子                                           |
| `inspect(element)`      | 看这一段排得怎么样：是否接管、没接管的原因、每一行的宽度与代价 |

| 选项         | 作用                                                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`       | `justify` 两端对齐（默认）；`ragged` 只选断点，不拉不挤；`balance` 用最少的行数并让各行一样长，适合标题。可以给一个函数逐段决定，也可以在元素上写 `data-typeset="ragged"` |
| `hyphenate`  | 西文断词，见下。不给时只认原文里的软连字符                                                                                                                                |
| `atoms`      | 当成整块、不拆开的行内元素的选择器，例如公式的外层                                                                                                                        |
| `parameters` | 改动个别代价，全部条目见 `defaults` 的类型说明                                                                                                                            |

### 西文断词

```js
import { createHyphenator } from 'paizi';
import { createTypesetter } from 'paizi/dom';
import { enUS } from 'paizi/hyphens/en-us';

createTypesetter({ hyphenate: createHyphenator(enUS) });
```

断词用 Liang 的算法，模式表单独放，要用才引入。英文表只断英文，和中文、俄文这类段落里夹的西文；标明 `lang="fr"`、`lang="de"` 的不断。别的语言可以自己给 `{ lang, patterns, exceptions }`，格式与 TeX 的断词表相同；几种语言都要断时按第二个参数挑：

```js
const english = createHyphenator(enUS);
const french = createHyphenator({ lang: 'fr', patterns: '…' });
createTypesetter({
	hyphenate: (word, lang) => (lang?.startsWith('fr') ? french : english)(word, lang),
});
```

静态站点可以在构建时算好断点，只把用到的词交给浏览器：

```js
createHyphenator({ patterns: '', exceptions: 'ty-pog-ra-phy al-go-rithm' });
```

### 只用算法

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

同一段要按几种宽度排时，先 `prepareParagraph` 再反复 `planParagraph`，切分和量宽只做一次。`widths` 可以给数组，前几行各有各的宽度。

标题、按钮这类短文字，用 `phrases(text)` 切成不宜拆开的小段，段间放 `<wbr>` 并写上 `word-break: keep-all`，浏览器就只在词与词之间折行。

## 哪些段落不接管

这些段落保持浏览器原来的排法，`inspect` 会给出原因：

| 原因              | 说明                                 |
| ----------------- | ------------------------------------ |
| `block-child`     | 里面还有块级元素                     |
| `white-space`     | 写了保留空白                         |
| `direction`       | 竖排，或者从右往左                   |
| `display`         | 不是普通的块，例如弹性容器           |
| `float`           | 浮动夹在段落中间，或者旁边窄得放不下 |
| `narrow`、`empty` | 没有宽度，或没有内容                 |
| `mismatch`        | 写回以后怎么都对不齐，已经还原       |
| `stylesheet`      | `paizi/style.css` 没有加载           |
| `taken`           | 已经由页面里另一个排版器接管         |

段首的浮动、旁边别的浮动都能绕着排，包括浮动的图片晚到。首字下沉请用浮动的元素来做；用 CSS 的 `::first-letter` 改字号的段落接管不了，`inspect` 会报 `mismatch`。

## 页面自己会变的时候

- **React、Vue 之类的框架可以照常改内容。** 等组件挂载、水合完成以后再调用 `watch`。框架手里的文字节点一直在原处，改写、删除、在旁边插入都不会出错，改完在画出来之前就重新排好。
- **正在选字、打字的段落先不动**，等选区或光标离开再排。
- **排版会拆开文字节点。** 指着它们的 `Range` 会失效，批注、高亮要等排完再建。
- **只改样式、宽高又没有变**的时候察觉不到，自己调一次 `typeset`。
- **存 `innerHTML`、给页面拍快照之前先停止或 `reset`**，例如 Turbo 的 `turbo:before-cache`，否则存下来的是断好行的样子。已经存下来的，再次接管时会先清干净。
- **影子树里要另外放一份 `style.css`。** `watch` 只能跟踪当前窗口的文档，iframe 里的内容要在它自己的脚本里调用。
- **行尾的西文标点和连字符会伸出版心一点**，不到四分之一个字宽。滚动容器的右侧要留一点内边距，不然会冒出横向滚动条。

## 字体

- 标点收多少看字面：大陆的字体把点号画在左下，右半边是空白，可以收；台湾、香港的字体画在正中，日文字体的冒号、问号也是，收了会压字，认出来就不收。
- 弯引号与破折号在多数中文字体里默认是西文宽度，排字会打开字体的 `fwid` 特性换成全宽字形。自己裁子集时要留住这个特性。`paizi/punctuation` 导出了各类标点的名单，可以拿来核对。
- 不必关掉 `font-kerning`，也不要给段落加 `text-spacing-trim`、`text-autospace` 之类的样式，接管期间它们会被样式表盖掉，免得重复计算。

## 浏览器

Chrome 与 Edge 112、Firefox 125、Safari 17 起可用。打印时整段交还给浏览器。

除英文断词表外没有依赖。压缩并 gzip 以后，`paizi/dom` 约 23 KB，只用算法约 13 KB，英文断词表约 17 KB。一段 150 字的中文，准备与规划合计不到 1 毫秒。

## 它是怎么排的

1. **切分。** 用 `Intl.Segmenter` 切出字素与词，标出每个缝隙能不能断、断了要付多少代价，再把西文按整词、中文按单字量宽。
2. **给一行打分。** 一行多出来的宽度，除以这一行所有缝隙的自然留白，得到相对放宽 `x`，代价是 `x³`。汉字之间的留白来自字面两侧，只有字宽的一成；西文是词距。所以同样多出半个字，中文一行有二十道缝，摊下去几乎看不出；西文只有五六个词距，就显眼得多。放不下时反过来收紧，几类空白按各自的权重一起收，哪一类都不单独收到底。
3. **给整段打分。** 除了每行自己的代价，还看相邻两行：中文看有没有连着松，西文看松紧差多少，再加上行首行尾重复、词距连成河、连续断词。动态规划以「最后一行从哪里开始」为状态，求出整段代价最小的断法，与逐一枚举的结果一致。
4. **写回。** 每行行尾放一个空元素，由样式表生成换行；间距写在包着每串文字的行内元素上。
5. **校正。** 量每行实际的右缘。有出入时先按页面里的真实宽度更正字宽再排一次，仍不齐就逐行补偿。

标点与间距的规则依据 W3C 的[《中文排版需求》](https://www.w3.org/TR/clreq/)与[《日文排版需求》](https://www.w3.org/TR/jlreq/)；整段求最优的思路来自 Knuth 与 Plass 的 _Breaking Paragraphs into Lines_，西文标点外凸的数值取自 pdfTeX 的 microtype。

## 开发

需要 Node 24 以上与 pnpm。

```sh
pnpm install
pnpm verify      # 静态检查、类型、测试，再按使用者的样子检查打好的包
pnpm browsers    # 在真实浏览器里核对，要先装 Playwright 的 Firefox 与 WebKit
pnpm demo        # 演示页：换样文、拖版心、直接改字
```

## 许可

[MIT](LICENSE)。`src/hyphens/en-us.ts` 里的英文断词模式来自 hyph-utf8，沿用它自己的版权声明；测试用的字体是思源宋体与 Courier Prime 的子集，按 OFL 授权，不随包发布。
