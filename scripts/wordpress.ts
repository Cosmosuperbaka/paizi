/** 在 npm 成品目录以外生成能直接上传的插件。只装入白名单里的三个文件。 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const script = 'paizi.en-us.min.js';
const name = `paizi-${version}.zip`;
const target = join(root, 'wordpress/dist');
const home = mkdtempSync(join(tmpdir(), 'paizi-wordpress-'));
try {
	const plugin = join(home, 'paizi');
	mkdirSync(plugin);
	const php = readFileSync(join(root, 'wordpress/paizi.php'), 'utf8').replaceAll(
		'@version@',
		version,
	);
	writeFileSync(join(plugin, 'paizi.php'), php);
	copyFileSync(join(root, 'LICENSE'), join(plugin, 'LICENSE'));
	copyFileSync(join(root, 'dist', script), join(plugin, script));
	// Windows 自带的 bsdtar 会按扩展名选择 ZIP。显式列出文件，避免带入临时文件。
	const paths = ['paizi/paizi.php', `paizi/${script}`, 'paizi/LICENSE'];
	const windows = process.platform === 'win32';
	if (windows) execFileSync('tar', ['-acf', name, ...paths], { cwd: home });
	else execFileSync('zip', ['-q', '-X', name, ...paths], { cwd: home });
	const zip = join(home, name);
	const inspect = (path?: string) =>
		windows
			? execFileSync('tar', path ? ['-xOf', zip, path] : ['-tf', zip])
			: execFileSync('unzip', path ? ['-p', zip, path] : ['-Z1', zip]);
	assert.deepEqual(inspect().toString().trim().split(/\r?\n/u).sort(), [...paths].sort());
	for (const path of paths)
		assert.ok(
			inspect(path).equals(readFileSync(join(home, path))),
			`压缩包里的 ${path} 与成品不符`,
		);
	assert.ok(php.includes(`Version: ${version}\n`) && !php.includes('@version@'), '插件版本不符');
	mkdirSync(target, { recursive: true });
	copyFileSync(zip, join(target, name));
	console.log(`可上传到 WordPress 的插件已生成：${join(target, name)}`);
} finally {
	rmSync(home, { recursive: true, force: true });
}
