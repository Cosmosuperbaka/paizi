/** 将通过核对的静态成品和发布说明集中到一处。npm 包仍由 dist 单独生成。 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const { version } = JSON.parse(read('package.json'));
const tag = `v${version}`;
const target = join(root, 'release/dist', tag);
const changelog = read('CHANGELOG.md')
	.split(/^## /mu)
	.find((part) => part.startsWith(`${version}（`));
assert.ok(changelog, '更新日志里没有当前版本');
const changes = changelog.slice(changelog.indexOf('\n') + 1).trim();
assert.ok(changes, '当前版本没有发布说明');
const docs = read('docs/web.md');
const readme = read('README.md');
for (const page of [docs, readme]) {
	for (const match of page.matchAll(/(?:paizi@(?:cdn\/)?|releases\/download\/v)([\d.]+)\//gu))
		assert.equal(match[1], version, `网站接入示例仍指向 ${match[1]}`);
}
const files = [
	'dist/paizi.min.js',
	'dist/paizi.en-us.min.js',
	'dist/style.css',
	'demo/dist/paizi.html',
	`wordpress/dist/paizi-${version}.zip`,
	`release/dist/${tag}/paizi-${version}.tgz`,
];
const repo = 'https://github.com/Cosmosuperbaka/paizi';
mkdirSync(target, { recursive: true });
const checksums = files.map((file) => {
	const name = basename(file);
	assert.ok(
		docs.includes(`${repo}/releases/download/${tag}/${name}`),
		`网站接入指南缺少 ${name} 的下载地址`,
	);
	const data = readFileSync(join(root, file));
	assert.ok(data.length, `${name} 为空`);
	if (join(target, name) !== join(root, file)) writeFileSync(join(target, name), data);
	return `${createHash('sha256').update(data).digest('hex')}  ${name}\n`;
});
writeFileSync(join(target, 'SHA256SUMS.txt'), checksums.join(''));
const notes = [
	`[网站接入](${repo}/blob/${tag}/docs/web.md) · [npm 版本](https://www.npmjs.com/package/paizi) · [使用手册](${repo}/blob/${tag}/docs/guide.md)`,
	'把下面这一行放进网站模板，就能给文章、博客和文档正文排版。',
	`~~~html\n<script defer src="https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@cdn/${version}/paizi.min.js"></script>\n~~~`,
	`下载 \`paizi.html\` 可离线试排并生成接入代码。WordPress 用户请上传插件压缩包 \`paizi-${version}.zip\`。两个 JS 文件分别是常规版和内置美式英语断词表的版本，均自带样式，选一个即可。`,
	'组件项目可以从 npm 注册表安装对应版本。',
	`~~~sh\nnpm install paizi@${version}\n~~~`,
	`离线安装时，先下载 [paizi-${version}.tgz](${repo}/releases/download/${tag}/paizi-${version}.tgz) 到项目目录，再运行 \`npm install ./paizi-${version}.tgz\`。`,
	'## 这个版本的变化',
	changes,
];
writeFileSync(join(target, 'release.md'), `${notes.join('\n\n')}\n`);
console.log(`下载文件、校验清单和发布说明已生成：${target}`);
