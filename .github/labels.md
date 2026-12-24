# 标签规范

清单以 [labels.yml](labels.yml) 为准，名称与提交信息的 `type`、`scope` 用同一套词。

| 分组 | 怎么用                                                                                          |
| ---- | ----------------------------------------------------------------------------------------------- |
| 类型 | 每个 Issue 至少一个。模板自动带上 `bug` 或 `enhancement`，其余多半只出现在 PR 上                |
| 范围 | `scope/*`，按主要影响的部分选一个                                                               |
| 文字 | `lang/*`，断法与间距的问题标明是中文还是西文，两种文字的取舍是分开定的                          |
| 流程 | `status/needs-info` 等报告者补充，`status/confirmed` 已确认等排期。由维护者添加，不用报告者操心 |
| 社区 | GitHub 的默认标签，只把说明换成中文                                                             |

处理完就关闭 Issue，不另设“已完成”之类的标签。

改了清单以后同步到仓库：

```sh
npx github-label-sync --labels .github/labels.yml --allow-added-labels Cosmosuperbaka/paizi
```
