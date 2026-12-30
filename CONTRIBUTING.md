# 参与贡献

排得不好看也算问题。不写代码，贴一段文字过来就是很大的帮助。

## 报告排得不好的段落

用[排版问题](https://github.com/Cosmosuperbaka/paizi/issues/new?template=bug_report.yml)这个模板。最有用的几样：

- 那一段文字本身，连标点和空格一起。
- 版心多宽、字号多大、用的什么字体。
- 一张截图，圈出哪里不顺眼。
- 会用控制台的话，附上 `typesetter.inspect(element)` 的结果。

想要新功能，用[功能建议](https://github.com/Cosmosuperbaka/paizi/issues/new?template=feature_request.yml)，说清在什么页面上、现在哪里不方便。

## 动手改

需要 Node 24 以上与 pnpm。

```sh
pnpm install
pnpm demo        # 演示页：换样文、拖版心、直接改字，还能盲选出自己的参数
pnpm demo:offline # 生成单文件演示 demo/dist/paizi.html，双击就能离线对照
pnpm demo:check   # 断网测试单文件演示，核对字体、编辑、断点和窄屏
pnpm build:all    # 生成所有可交付的成品、校验清单与发布说明
pnpm browser:check # 核对跨域加载、重复引入、动态正文、样式和停止还原
pnpm wordpress    # 单独生成带脚本、入口和许可的插件压缩包
pnpm test        # 单元测试
pnpm verify      # 静态检查、类型、测试，再检查打好的包
pnpm browsers    # 在真实浏览器里核对，要先装 Playwright 的 Firefox 与 WebKit
pnpm quality     # 固定字宽，比较拆词、停顿旁孤字、行尾短词和间距
pnpm versus      # 实际量浏览器折行，中文和西文分别比较
pnpm latex       # 装有 TeX Live 时，读出 LuaLaTeX 实际分好的行盒
pnpm ud 语料目录 # 可选，使用 Universal Dependencies 的独立标注
```

目录职责和红线写在 [AGENTS.md](AGENTS.md) 里，排版的取舍写在[它是怎么排的](docs/principles.md)里。

### 检查构建与发布

平时用 `pnpm build` 生成模块、类型、样式和两份独立脚本。`pnpm build:all` 另外打包离线演示和 WordPress 插件，逐个核对 ZIP 内的文件，检查接入文档中的版本号，再将下载文件、`SHA256SUMS.txt` 和发布说明集中到 `release/dist/v<版本号>/`。Windows 使用系统自带的 `tar`，其他系统需要 `zip` 和 `unzip`。npm 包只带运行所需的 `dist`、元数据、首页、更新日志与许可。

推送到 `main` 和提交拉取请求时，GitHub Actions 会运行完整构建，在 Chromium、Firefox 和 WebKit 核对外链脚本和离线演示。可在当次验证的附件中下载 `paizi-downloads`，保留 14 天。

准备发版时，一起更新 `package.json`、`CHANGELOG.md`、`README.md` 和 `docs/web.md`，检查打好的包和接入示例。按[发布步骤](AGENTS.md#发布)等主分支验证通过，再推送对应标签。标签触发同一套验证，通过后分别发布 npm 和网站成品。网站任务取回通过浏览器测试的附件并核对校验值，向 `cdn` 分支追加当前版本的两份脚本和一份样式表，再公开 GitHub Release。若仅某一项中断，修好后在 GitHub 上重跑失败的任务即可，已经公开的文件不会被覆盖。

### 比较断行效果

在改动前运行 `pnpm build`，把 `dist` 复制到工作树外的空目录。改动后用同一份脚本比较新旧实现，别把不同样文或统计口径的数字并在一起。

```sh
pnpm quality --against=../before/dist --detail
pnpm versus chrome firefox webkit --against=../before/dist
```

`--against` 要指向能按 ES 模块加载的成品目录。`--detail` 还会逐个栏宽打印结果。复核单段时用 `explain(plan)` 看断点和代价，再看演示页里的实际字距。和其他开源实现比较的固定版本、命令及测量边界见[研究与对照](docs/advances.md#复现)。

改变词距时，分开看所有词距和两侧均为字母数字的普通词距。改变错缝算法时，和 `riverShift: 0` 的同断点版本比较，既看三行交集的数量，也看总宽、四行和其他方向。把调参已看过的文章与最后才打开的样本分开记录。

### 提交前

1. 改断行的取舍，要写明依据，附上真实文章改前改后的对比。中文和西文分开说，对一种文字好的参数，对另一种往往不好。
2. 修问题时附一条修复前会失败的测试。
3. 动了 `src/dom` 或参数，跑一遍 `pnpm browsers`。
4. 提交信息的格式是 `type(scope): 中文摘要`，scope 见 [AGENTS.md](AGENTS.md#提交规范)。

### 不接受的改动

- 加运行时依赖。
- 替换页面里原有的节点，或者停用以后还原不干净。
- 只为某一个网站的样式开的选项。

参与本项目即表示你同意遵守[行为准则](CODE_OF_CONDUCT.md)，贡献内容按 [MIT](LICENSE) 授权。
