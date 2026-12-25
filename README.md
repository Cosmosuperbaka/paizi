<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/banner-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/banner-light.svg" alt="排字 paizi：给网页里的中西文段落排版" width="100%"></picture>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/paizi"><img src="https://img.shields.io/npm/v/paizi?style=flat-square&label=npm&color=b03018&labelColor=1b1a17" alt="npm 上的版本"></a>
  <a href="https://github.com/Cosmosuperbaka/paizi/actions/workflows/verify.yml"><img src="https://img.shields.io/github/actions/workflow/status/Cosmosuperbaka/paizi/verify.yml?branch=main&style=flat-square&label=%E9%AA%8C%E8%AF%81&labelColor=1b1a17" alt="自动验证"></a>
  <img src="https://img.shields.io/badge/%E8%BF%90%E8%A1%8C%E6%97%B6%E4%BE%9D%E8%B5%96-0-b03018?style=flat-square&labelColor=1b1a17" alt="没有运行时依赖">
  <img src="https://img.shields.io/badge/gzip-27_KB-b03018?style=flat-square&labelColor=1b1a17" alt="压缩后 27 KB">
  <a href="LICENSE"><img src="https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF-MIT-b03018?style=flat-square&labelColor=1b1a17" alt="MIT 许可"></a>
</p>

<p align="center">
  <a href="docs/guide.md">使用手册</a> ·
  <a href="docs/principles.md">它是怎么排的</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="CONTRIBUTING.md">参与贡献</a> ·
  <a href="#english">English</a>
</p>

## 同一段文字，两种排法

<picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/compare-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/compare-light.svg" alt="左边由浏览器两端对齐，第四行只有六个字，撑满了一整行；右边由排字排，每行疏密相近，没有拆开一个词" width="100%"></picture>

红线是每一行多摊进去的空，空心的是收紧了一点。浏览器默认一行一行往下折，放不下就换行，剩多少空都摊在这一行里；排字把整段放在一起比较，让每一行都不太松、也不太挤。

拿鲁迅、朱自清的六篇文章和两本英文书的选段，都设成两端对齐，各排一遍：

|                                            | 浏览器默认 | 浏览器自带的优化 | 排字 |
| ------------------------------------------ | ---------- | ---------------- | ---- |
| 中文一行 40 字，行尾把词拆开的行           | 35%        | 36%              | 4%   |
| 中文一行 21 字，行尾把词拆开的行           | 37%        | 36%              | 16%  |
| 中文一行 21 字，末行只剩一个字的段落       | 14%        | 0                | 0    |
| 英文一行十来个词，词距比平常宽一半以上的行 | 49%        | 39%              | 4%   |

自带的优化，中文是 Chrome 的 `text-wrap: pretty`，英文是 Firefox 的 `hyphens: auto`。排字另外让字母之间分担了一点，每处不超过字号的百分之一，没有算在词距里；只动词距时是 15%。哪里算一个词，由 jieba 事先标好，不用排字自己的判断。

克隆下来，`pnpm install` 之后运行 `pnpm versus chrome firefox` 就能重跑，Firefox 要先用 `pnpm exec playwright install firefox` 装上。

## 它替你做的事

<table>
  <tr>
    <td width="50%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/marks-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/marks-light.svg" alt="每个标点占一格，与收掉半格之后的对照"></picture>
      <p><b>标点不多占地方</b><br>相邻的标点、行首的括号、行尾的句号，空着的半格都收掉。</p>
    </td>
    <td width="50%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/gap-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/gap-light.svg" alt="中文与西文之间留出五分之一个字宽"></picture>
      <p><b>中文挨着西文会留缝</b><br>原文不用手打空格；已经打了的，换成同样宽的一道缝。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/words-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/words-light.svg" alt="浏览器把出来、回去、橘猫三个词拆在两行，排字一个都没有拆"></picture>
      <p><b>词尽量不拆开</b><br>先挑词与词之间断，也少让「的」「了」落在行首；末行不剩孤零零一个字。</p>
    </td>
    <td width="50%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/latin-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/latin-light.svg" alt="浏览器排的英文词距忽大忽小，排字断开一个长词，词距均匀"></picture>
      <p><b>西文会断词</b><br>长词按音节断开，补上连字符；词距动多少，字母之间也跟着分担一点，不再忽大忽小。</p>
    </td>
  </tr>
</table>

- **中文和西文分开对待。** 中文怕连着几行都松，西文怕相邻两行一松一紧，各按各的来。用中文字体排英文，引号两边也不会空出一大块。
- **照着人怎么读来断。** 一个词拆在两行，读起来会顿一下，所以宁可让字间略宽一点，也尽量不拆；行尾更愿意落在标点上。[为什么这么排](docs/principles.md#照着人读的样子)
- **顺不顺眼你说了算。** 演示页里可以盲选：同一段话的两种排法，不说各是怎么排的，挑十来次，得出更合你眼光的一份参数。
- **写进页面以后再量一遍。** 缩放、字体或别的样式让宽度有出入时，按实际的右边缘校正。差得太远、校不回来的段落，原样还给浏览器。
- **不动原文。** 选中、复制、页内查找都还是原来的文字，停用以后页面逐字节还原。
- **跟着页面变。** 换宽、改字、增删段落、字体到齐、图片载入，都会自己重排。

## 用起来

```sh
npm install paizi
```

```js
import 'paizi/style.css';
import { createTypesetter } from 'paizi/dom';

await document.fonts.ready;
createTypesetter().watch(document.body, 'article p, article li');
```

`watch` 先排视口附近的段落，其余等空闲再排。它返回一个函数，调用以后停止跟踪并全部还原。

西文断词要另外给一张断词表，把上面的最后一行换成：

```js
import { createHyphenator } from 'paizi';
import { enUS } from 'paizi/hyphens/en-us';

const hyphenate = createHyphenator(enUS);
createTypesetter({ hyphenate }).watch(document.body, 'article p, article li');
```

还有几种常用的写法：

- **左对齐，只挑好断点，不拉也不挤**：`mode: 'ragged'`，或在元素上写 `data-typeset="ragged"`
- **标题的几行差不多长**：`mode: 'balance'`
- **公式之类整块不拆**：`atoms: '.katex'`
- **画到画布、SVG 或 PDF 里，不碰页面**：`import { typeset } from 'paizi'`
- **看一段文字为什么这么断，或为什么没接管**：`typesetter.inspect(element)`

全部选项、和 React 或 Vue 一起用、字体要注意什么、哪些段落不接管，都写在[使用手册](docs/guide.md)里。

## 浏览器与体积

| 浏览器       | 从哪个版本起 |
| ------------ | ------------ |
| Chrome、Edge | 112          |
| Firefox      | 125          |
| Safari       | 17           |

| 入口                  | 内容               | gzip 之后 |
| --------------------- | ------------------ | --------- |
| `paizi/dom`           | 接管页面，含算法   | 约 27 KB  |
| `paizi`               | 只有算法           | 约 16 KB  |
| `paizi/hyphens/en-us` | 英文断词表，可不要 | 约 17 KB  |

一段 150 字的中文，跑热以后从切分到定好每一行不到 1 毫秒，量字宽和写进页面另算。

## 开发

需要 Node 24 以上与 pnpm。

```sh
pnpm install
pnpm demo        # 演示页：换样文、拖版心、直接改字，还能盲选出合眼光的参数
pnpm verify      # 静态检查、类型、测试，再按使用者的样子检查打好的包
pnpm browsers    # 在真实浏览器里核对，要先装 Playwright 的 Firefox 与 WebKit
pnpm versus      # 和浏览器自带的排法比，看拆开的词和松的行各有多少
```

想动手改，先看[参与贡献](CONTRIBUTING.md)。排得不好看也算问题，[贴一段文字过来](https://github.com/Cosmosuperbaka/paizi/issues/new?template=bug_report.yml)就行。

## English

**paizi** (排字, “setting type”) typesets Chinese, Latin and mixed paragraphs on the web. It breaks a whole paragraph at once instead of line by line, trims the blank halves of full-width punctuation, aligns the marks at the line edges by their ink, avoids splitting Chinese words across lines, adds the gap between Han and Latin text, hyphenates, lets letters share a little of the slack with word spaces, and then measures the rendered lines and corrects what is off. Chinese and Latin text are scored by two separate cost models. The original text stays selectable, searchable and fully restorable, there are no runtime dependencies, and the core works without a DOM.

## 许可

[MIT](LICENSE)。英文断词模式来自 hyph-utf8，沿用它自己的版权声明；测试与配图用的字体是思源宋体、Fraunces 与 Courier Prime，按 OFL 授权，不随包发布。
