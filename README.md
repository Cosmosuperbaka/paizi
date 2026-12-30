<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/banner-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/banner-light.svg" alt="排字 paizi：给网页里的中西文段落排版" width="100%"></picture>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/paizi"><img src="https://img.shields.io/npm/v/paizi?style=flat-square&label=npm&color=b03018&labelColor=1b1a17" alt="npm 上的版本"></a>
  <a href="https://github.com/Cosmosuperbaka/paizi/actions/workflows/verify.yml"><img src="https://img.shields.io/github/actions/workflow/status/Cosmosuperbaka/paizi/verify.yml?branch=main&style=flat-square&label=%E9%AA%8C%E8%AF%81&labelColor=1b1a17" alt="自动验证"></a>
  <img src="https://img.shields.io/badge/%E8%BF%90%E8%A1%8C%E6%97%B6%E4%BE%9D%E8%B5%96-0-b03018?style=flat-square&labelColor=1b1a17" alt="没有运行时依赖">
  <img src="https://img.shields.io/badge/gzip-35_KiB-b03018?style=flat-square&labelColor=1b1a17" alt="页面入口压缩后约 35 KiB">
  <a href="https://github.com/Cosmosuperbaka/paizi/blob/main/LICENSE"><img src="https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF-MIT-b03018?style=flat-square&labelColor=1b1a17" alt="MIT 许可"></a>
</p>

<p align="center">
  <a href="https://github.com/Cosmosuperbaka/paizi/blob/main/docs/web.md">网站接入</a> ·
  <a href="https://github.com/Cosmosuperbaka/paizi/blob/main/docs/guide.md">使用手册</a> ·
  <a href="https://github.com/Cosmosuperbaka/paizi/blob/main/docs/principles.md">它是怎么排的</a> ·
  <a href="https://github.com/Cosmosuperbaka/paizi/blob/main/docs/advances.md">研究与对照</a> ·
  <a href="https://github.com/Cosmosuperbaka/paizi/blob/main/CHANGELOG.md">更新日志</a> ·
  <a href="https://github.com/Cosmosuperbaka/paizi/blob/main/CONTRIBUTING.md">参与贡献</a> ·
  <a href="#english">English</a>
</p>

## 一行接入

把这一行放进网站模板的 `<head>`，就能给文章、博客和文档的正文排版。脚本自带样式，沿用网站的字体，正文更新或屏幕转向后会自动重排。

```html
<script defer src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@cdn/0.2.0/paizi.min.js"></script>
```

英文较多，希望长单词能按美式英语规则断开，改用下面这行。两版选一个。

```html
<script defer src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@cdn/0.2.0/paizi.en-us.min.js"></script>
```

- **自定义范围**。脚本默认找 `article`、`main` 和常见正文容器里的段落。给脚本加 `data-paizi=".story p"` 就只排指定区域。要跳过某一块，给它加 `data-paizi-ignore`。
- **想先试一试**。下载[离线演示](https://github.com/Cosmosuperbaka/paizi/releases/download/v0.2.0/paizi.html)，打开后可以改文字、拖栏宽、盲选排法。展开「把排字用在你的网站」，就能生成自己的接入代码。
- **使用 WordPress**。下载[插件 ZIP](https://github.com/Cosmosuperbaka/paizi/releases/download/v0.2.0/paizi-0.2.0.zip)，在后台上传并启用。插件自带脚本，免改主题。
- **其他接法**。见[自托管、UNPKG、静态博客、文档站和单页应用](https://github.com/Cosmosuperbaka/paizi/blob/main/docs/web.md)，或直接用 [npm 模块](#npm-与组件项目)。

## 同一段文字，两种排法

<picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/compare-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/compare-light.svg" alt="左边由浏览器两端对齐，第四行只有六个字，撑满了一整行；右边由排字排，每行疏密相近，没有拆开一个词" width="100%"></picture>

红线是每一行多摊进去的空，空心的是收紧了一点。浏览器默认一行一行往下折，放不下就换行，剩多少空都摊在这一行里；排字把整段放在一起比较，让每一行都不太松、也不太挤。

用鲁迅、朱自清六篇文章的 113 段正文和两本英文书的 92 段选文，指定 18 px 的思源宋体子集，缺字时由系统回退。首行缩进两个字，两端对齐。下表是一次实测。

|                                          | 浏览器默认 | 浏览器自带的优化 | 排字  |
| ---------------------------------------- | ---------- | ---------------- | ----- |
| 中文 40 字宽，行尾把词拆开的行           | 34.6%      | 34.9%            | 3.6%  |
| 中文 21 字宽，行尾把词拆开的行           | 36.1%      | 36.5%            | 10.0% |
| 中文 21 字宽，换行与停顿之间落单一字的行 | 32.3%      | 31.0%            | 9.2%  |
| 中文 21 字宽，末行不足两个字的段落       | 10.6%      | 0                | 0     |
| 英文 31 em，行均词距超过平常 1.5 倍的行  | 49.1%      | 39.4%            | 1.6%  |

中文用 Chrome，英文用 Firefox。自带优化同时打开 `text-wrap: pretty`、`hyphens: auto`、中西间距和标点裁白，各浏览器只应用自己支持的部分。中文词界由 jieba 事先标好。英文把空格两侧的字距也算进词距。排字默认允许字距放宽到 0.022 em、收紧到 −0.018 em。关掉字距调整时，上表最后一个数为 17.9%。

同一组英文里，含标点在内仍有 3.1% 的行均词距不足平常的四分之三。只量两侧都是字母或数字的空格，这个比例为 0.0%。断点不动，只打开错缝处理，连续三行重合至少 0.1 em 的空白从 66 处降到 17 处。计数方法、其他开源实现、真实 LuaLaTeX 和未参与调参的中文样本见[研究与对照](https://github.com/Cosmosuperbaka/paizi/blob/main/docs/advances.md)。

克隆下来，`pnpm install` 之后运行 `pnpm versus chrome firefox` 就能重跑，Firefox 要先用 `pnpm exec playwright install firefox` 装上。

## 它替你做的事

<table>
  <tr>
    <td width="50%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/marks-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/marks-light.svg" alt="每个标点占一格，与收掉半格之后的对照"></picture>
      <p><b>标点不多占地方</b><br>相邻的标点、行首的括号、行尾的句号，照着笔画的位置收掉多余的空白。</p>
    </td>
    <td width="50%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/gap-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/gap-light.svg" alt="中文与西文之间留出五分之一个字宽"></picture>
      <p><b>中文挨着西文会留缝</b><br>原文不用手打空格；已经打了的，换成同样宽的一道缝。</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/words-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/words-light.svg" alt="浏览器把出来、回去、橘猫三个词拆在两行，排字一个都没有拆"></picture>
      <p><b>词尽量不拆开</b><br>先挑词与词之间断，也少让「的」「了」落在行首，尽量不在停顿旁或末行留下孤零零一个字。</p>
    </td>
    <td width="50%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/latin-dark.svg"><img src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@main/docs/images/latin-light.svg" alt="浏览器排的英文词距忽大忽小，排字断开一个长词，词距均匀"></picture>
      <p><b>西文会断词</b><br>长词按音节断开，补上连字符；词距动多少，字母之间也跟着分担一点，不再忽大忽小。</p>
    </td>
  </tr>
</table>

- **中文和西文分开对待。** 中文怕连着几行都松，西文怕相邻两行一松一紧，各按各的来。用中文字体排英文，引号两边也不会空出一大块。
- **照着人怎么读来断。** 中文词跨行可能增加读者在这个词上停留的时间。排字愿意把字间略微放宽，尽量在词与词之间、标点之后换行。[为什么这么排](https://github.com/Cosmosuperbaka/paizi/blob/main/docs/principles.md#照着人读的样子)
- **给专名留位置。** 传入 `terms: ['离线地图', 'River API']`，让产品名、地点和术语尽量留在一行。排不下时会让步，不会强撑版心。
- **错开英文里的白缝。** 同一处空白连过三行时，优先照顾整段的疏密，允许同一行里的空格略有宽窄。每处最多调整 0.032 em。断点、行宽和字距都不变。演示页选「英文」，勾选「标出白缝」就能对照。
- **顺不顺眼你说了算。** 演示页里可以盲选。中文和混排会试出一份更合你眼光的参数。英文另有八次对照，只改词距，不提示哪边调过白缝。
- **写进页面以后再量一遍。** 缩放、字体或别的样式让宽度有出入时，按实际的右边缘校正。差得太远、校不回来的段落，原样还给浏览器。
- **不动原文。** 选中、复制、页内查找都还是原来的文字，停用以后页面逐字节还原。
- **跟着页面变。** 换宽、改字、增删段落、字体到齐、图片载入，都会自己重排。

## npm 与组件项目

直接安装本次经过验证的 0.2.0 模块包。

```sh
npm install https://github.com/Cosmosuperbaka/paizi/releases/download/v0.2.0/paizi-0.2.0.tgz
```

也可以从 npm 注册表安装，实际版本以 [npm 版本列表](https://www.npmjs.com/package/paizi?activeTab=versions)为准。两种安装方式选一个。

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

全部选项、和 React 或 Vue 一起用、字体要注意什么、哪些段落不接管，都写在[使用手册](https://github.com/Cosmosuperbaka/paizi/blob/main/docs/guide.md)里。

## 浏览器与体积

| 浏览器       | 从哪个版本起 |
| ------------ | ------------ |
| Chrome、Edge | 112          |
| Firefox      | 125          |
| Safari       | 17           |

| 入口                  | 内容               | gzip 之后 |
| --------------------- | ------------------ | --------- |
| `paizi.min.js`        | 网页脚本，内置样式 | 约 37 KiB |
| `paizi.en-us.min.js`  | 另带美式英语断词表 | 约 55 KiB |
| `paizi/dom`           | 接管页面，含算法   | 约 35 KiB |
| `paizi`               | 只有算法           | 约 23 KiB |
| `paizi/hyphens/en-us` | 英文断词表，可不要 | 约 17 KiB |

在本机 Node 26 用预先量好的字宽表测试，150 字符中文样段在 576 px 栏宽下，预热后准备和规划的中位数合计不到 1 毫秒。页面测量、写回和校正另算。可运行 `node dev/bench.ts` 复测。

## 开发

需要 Node 24 以上与 pnpm。

```sh
pnpm install
pnpm demo        # 演示页：换样文、拖版心、直接改字，还能盲选出合眼光的参数
pnpm demo:offline # 生成 demo/dist/paizi.html，带字体和脚本，可以直接打开
pnpm demo:check   # 断网核对演示页的字体、换行与窄屏显示
pnpm build        # 生成 dist 里的模块、类型、样式和两份单文件脚本
pnpm build:all    # 一次构建全部成品、下载文件校验清单和发布说明
pnpm browser:check # 三家浏览器核对外链脚本、动态正文与停止还原
pnpm wordpress    # 生成可直接上传的 WordPress 插件 ZIP
pnpm verify      # 静态检查、类型、测试，再按使用者的样子检查打好的包
pnpm browsers    # 在真实浏览器里核对，要先装 Playwright 的 Firefox 与 WebKit
pnpm versus      # 和浏览器自带的排法比，看拆开的词和松的行各有多少
pnpm quality     # 固定字宽，分篇看词界、停顿和间距，也看关掉短语偏好的结果
pnpm latex       # 可选，用 LuaLaTeX 和 microtype 实排英文样文，需要 TeX Live
pnpm ud 语料目录 # 可选，用独立的词界和依存标注复核，下载方法见研究与对照
```

推送主分支和提交拉取请求都会自动构建全部成品，通过浏览器测试后可在验证任务的 `paizi-downloads` 下载。版本标签通过验证后，静态脚本与[版本下载页](https://github.com/Cosmosuperbaka/paizi/releases)独立于 npm 发包。上面的网页地址从 `cdn` 分支按版本读取，升级时只需替换版本号。

想动手改，先看[参与贡献](https://github.com/Cosmosuperbaka/paizi/blob/main/CONTRIBUTING.md)。排得不好看也算问题，[贴一段文字过来](https://github.com/Cosmosuperbaka/paizi/issues/new?template=bug_report.yml)就行。

## English

**paizi** (排字, “setting type”) typesets Chinese, Latin and mixed paragraphs on the web. It breaks a whole paragraph at once instead of line by line, trims the blank halves of full-width punctuation, aligns the marks at the line edges by their ink, avoids splitting Chinese words across lines, adds the gap between Han and Latin text, hyphenates, lets letters share a little of the slack with word spaces, and then measures the rendered lines and corrects what is off. Chinese and Latin text are scored by two separate cost models. The original text stays selectable, searchable and fully restorable, there are no runtime dependencies, and the core works without a DOM.

## 许可

[MIT](https://github.com/Cosmosuperbaka/paizi/blob/main/LICENSE)。英文断词模式来自 hyph-utf8，沿用它自己的版权声明。测试与配图用的字体是思源宋体、Fraunces 与 Courier Prime，按 OFL 授权，离线演示内附字体许可，npm 包不带字体。
