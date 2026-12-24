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
pnpm test        # 单元测试
pnpm verify      # 静态检查、类型、测试，再检查打好的包
pnpm browsers    # 在真实浏览器里核对，要先装 Playwright 的 Firefox 与 WebKit
```

目录职责和红线写在 [AGENTS.md](AGENTS.md) 里，排版的取舍写在[它是怎么排的](docs/principles.md)里。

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
