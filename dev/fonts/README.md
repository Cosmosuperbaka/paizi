# 测试与演示用的字体

思源宋体与 Courier Prime 的子集，按 OFL 授权，不随包发布。

样文里加了新字就重裁一次宋体。字符取自 `dev`、`demo` 里的样文，再加上 ASCII、拉丁一区与常用标点；`fwid`、`halt` 这些特性要全部留住，全宽引号与破折号靠它们：

```sh
cat dev/*.ts demo/*.html demo/*.ts > text.txt
printf '“”‘’—…·、。，；：？！（）《》「」『』【】〔〕〈〉￥¥％‰℃–～−×÷≈≤≥→↗↵①②③' >> text.txt
pyftsubset NotoSerifSC-Regular.otf --text-file=text.txt --unicodes=U+0020-007E,U+00A0-00FF \
  --layout-features='*' --no-hinting --flavor=woff2 --output-file=dev/fonts/song-400.woff2
```

`song-700.woff2` 换成 `NotoSerifSC-Bold.otf` 再来一次。
