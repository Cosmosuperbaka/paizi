# 把排字用在网站上

能改网页模板或全站页头，就可以直接放一行脚本。用 WordPress 的站点也可以[上传插件](#wordpress-插件)。在组件里管理 DOM 时，见[单页应用](#单页应用)或直接用 [npm 模块](guide.md)。

## 先让一段文字排起来

把下面的代码保存为 `index.html`，联网打开，拖窄窗口看看换行。现有网站只需要复制其中的 `<script>`，放到全站模板的 `</head>` 之前。支持插入自定义 HTML 的建站工具，也可以把它放在全站页脚。

```html
<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>河岸</title>
<script defer src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@cdn/0.2.0/paizi.min.js"></script>
<article style="max-width: 26em; margin: 3em auto; font: 18px/1.8 serif">
  <p>傍晚的风从江面吹来，带着一点凉意。我们沿着河堤慢慢走回去，桥上已经亮起了第一盏灯。</p>
  <p data-paizi-ignore>摄影、题注和其他想保持原样的文字可以跳过。</p>
</article>
</html>
```

脚本内置排版样式，字体、字号和行高沿用网站的设置。加载后不再请求其他文件，不收集正文。如果站点只允许填写「外部 JavaScript 地址」，复制 `src` 引号里的地址，选择延迟执行，使用默认范围即可。

| 选择                          | 适合的正文                             | 下载后自托管                                                                                              |
| ----------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 常规版，约 37 KiB（gzip）     | 中文和中西混排。识别原文已有的软连字符 | [paizi.min.js](https://github.com/Cosmosuperbaka/paizi/releases/download/v0.2.0/paizi.min.js)             |
| 英文断词版，约 55 KiB（gzip） | 同样支持中文，另带美式英语断词表       | [paizi.en-us.min.js](https://github.com/Cosmosuperbaka/paizi/releases/download/v0.2.0/paizi.en-us.min.js) |

两版选一个。需要自动断开英文长词时，用这一行替换常规版。

```html
<script defer src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@cdn/0.2.0/paizi.en-us.min.js"></script>
```

也可以下载[单文件演示](https://github.com/Cosmosuperbaka/paizi/releases/download/v0.2.0/paizi.html)，在本地打开，展开「把排字用在你的网站」。选好脚本来源、正文范围和是否需要英文断词，就能复制接入代码。离线演示本身无需联网。

## 只排正文

默认识别下表中容器内的 `p`，也识别直接写了 `class="paizi-content"` 的段落。由页面最终生成的 HTML 决定范围，同一个主题在不同站点也可能使用不同标记。

| 页面                    | 默认识别的容器                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------ |
| 普通网页、静态站、博客  | `article`、`main`、`.paizi-content`、`.post-content`、`.post-body`、`.page__content` |
| WordPress、Ghost 等主题 | `.entry-content`、`.wp-block-post-content`、`.gh-content`                            |
| Markdown、文档站        | `.markdown-body`、`.vp-doc`、`.theme-doc-markdown`、`.md-content__inner`             |
| 富文本和文章样式        | `.prose`、`.w-richtext`                                                              |

菜单、页眉、页脚、侧栏、`.not-prose` 里的段落默认跳过。简单的个人主页可以给包住正文的 `div` 加 `class="paizi-content"`。想精确指定范围时，在脚本上写 `data-paizi`，值是匹配**段落本身**的 CSS 选择器。它会替换默认范围。

```html
<script defer
  src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@cdn/0.2.0/paizi.min.js"
  data-paizi=".story p, .notes p"
  data-paizi-terms="离线地图、River API、SQLite"></script>
```

比如在 Hugo 或 Hexo 的公共模板中加入这段脚本，把 `.story p, .notes p` 改成主题的正文选择器。Markdown 文件照旧写。避免同时选择包含关系的外层容器和内层段落。

| 写在哪里         | 设置                                          | 作用                                                    |
| ---------------- | --------------------------------------------- | ------------------------------------------------------- |
| 脚本上           | `data-paizi-mode="ragged"`                    | 自然行宽。默认 `justify` 两端对齐，短标题可选 `balance` |
| 脚本上           | `data-paizi-terms="离线地图、River API"`      | 尽量让这些词留在同一行。可用顿号、中文或英文逗号分隔    |
| 段落上           | `data-typeset="ragged"`                       | 单独指定这一段的排法                                    |
| 段落或外层容器上 | `data-paizi-ignore` 或 `class="paizi-ignore"` | 跳过整个区域，也适用于自定义选择器                      |

脚本会避开编辑区、输入框、表单、按钮、预格式化文本和代码块。选择器指向一个含有行内代码的普通段落时，仍会按[页面接管规则](guide.md#哪些段落不接管)检查整段。先在模板里标好范围；如果运行中只改了容器的类名或属性，调用 `Paizi.start()` 重新扫描。通过 API 指定的选项和目标要再次传入。

## 自托管和备用 CDN

把下载的文件放进网站的 `/assets/` 目录，使用对应文件名即可。网站部署在子路径时按实际地址调整。

```html
<script defer src="/assets/paizi.min.js"></script>
```

上面的链接由 jsDelivr 读取仓库的 `cdn` 分支，每个版本有独立目录。脚本和样式按版本保存，不依赖 npm。还可以直接引用同目录的 [style.css](https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@cdn/0.2.0/style.css)。

如果在 [npm 的版本列表](https://www.npmjs.com/package/paizi?activeTab=versions)中已能看到对应版本，也可改用 npm 分发的 jsDelivr 或 UNPKG 地址。只选一个来源，避免引入两次。升级时先在自己的版心和字体下核对效果，再一起更新脚本和外置样式的版本。

```html
<script defer src="https://cdn.jsdelivr.net/npm/paizi@0.2.0/dist/paizi.min.js"></script>
```

```html
<script defer src="https://unpkg.com/paizi@0.2.0/dist/paizi.min.js"></script>
```

站点有内容安全策略时，自动插入的样式会沿用脚本的 `nonce`。如果只能加载外部样式，就把[同版样式表](https://github.com/Cosmosuperbaka/paizi/releases/download/v0.2.0/style.css)和脚本放在一起，并关闭自动插入。

```html
<link rel="stylesheet" href="/assets/style.css">
<script defer src="/assets/paizi.min.js" data-paizi-css="external"></script>
```

## 单页应用

在使用 npm、pnpm 或其他包管理器的项目中，推荐安装模块，再按[模块手册](guide.md)导入样式和排版器。用这个方式时无需再加载独立脚本。

```sh
npm install paizi
```

也可以先下载[当前版本的模块包](https://github.com/Cosmosuperbaka/paizi/releases/download/v0.2.0/paizi-0.2.0.tgz)，放在项目目录里，运行 `npm install ./paizi-0.2.0.tgz`。遇到 `EALLOWREMOTE` 时也可使用这种方法，无需修改 npm 的安全设置。

普通的动态文章和无限滚动可以直接用默认设置。脚本跟踪新增、移除和修改的段落，移到跟踪范围外的正文会还原。框架要水合或反复重建同一棵 DOM 时，先用手动模式。

```html
<script defer src="/assets/paizi.en-us.min.js" data-paizi-manual></script>
```

等脚本执行、框架挂载完成后，在客户端调用。可以把第二个参数换成[排版选项](guide.md#选项)。

```js
window.Paizi.start('#reader p', { terms: ['River API'], atoms: '.katex' });
```

框架接管并重写正文之前，调用 `window.Paizi.stop()` 停止跟踪、恢复原节点。新内容挂载后再启动。避免把普通的内联调用紧跟在 `defer` 脚本后面，内联代码可能先执行。

全局只保留一个排版器。先加载的脚本生效，重复加载不叠加。每次成功指定新范围都会替换之前的跟踪。想同时管理多个互不影响的组件、处理影子树或使用自定义断词表，见 [npm 与组件接入](guide.md#和-reactvue-一起用)。

## WordPress 插件

1. 站点需支持安装插件，使用 WordPress 6.3 或更高版本、PHP 7.4 或更高版本。下载[排字 0.2.0 插件 ZIP](https://github.com/Cosmosuperbaka/paizi/releases/download/v0.2.0/paizi-0.2.0.zip)，保留压缩包。
2. 在后台「插件 → 安装插件 → 上传插件」选择 ZIP，安装并启用。若已在主题里加过排字脚本，保留一种接法即可。
3. 打开一篇文章，清除站点的整页缓存后检查正文。插件在单篇文章、独立页面等单篇视图加载本站的英文断词版，使用上面的默认范围。文章列表、订阅源和后台编辑器不加载插件脚本。

区块编辑器可以在「高级 → 额外的 CSS 类」中填 `paizi-content` 或 `paizi-ignore` 指定正文或跳过区域。需要改默认排法、词组或选择器时，可停用插件，改用带属性的通用脚本。

## 看看是否生效

在控制台用 `window.Paizi?.version` 查看版本。接管成功的段落会有 `data-pz="set"`。选中一段正文，代入实际选择器查看结果。

```js
const paragraph = document.querySelector('article p');
if (paragraph) console.log(window.Paizi?.inspect(paragraph));
```

如果没有结果，先确认外链加载成功、脚本仍保留 `data-` 属性、选择器能命中正文，并把段落滚到视口附近。遇到不支持的布局、缺少样式或放不下的整块内容，会交回浏览器。可用 `Paizi.stop()` 与原生排法对照，再用 `Paizi.start()` 恢复脚本上的设置。
