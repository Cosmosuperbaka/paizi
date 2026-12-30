/** 只向 cdn 分支追加已验证的静态文件。不改主分支，同一个版本不允许换内容。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Entry = { path: string; sha: string };
type Ref = { ref: string; object: { sha: string } };
type Git = (path: string, body?: object, method?: 'PATCH') => Promise<unknown>;
const files = ['paizi.min.js', 'paizi.en-us.min.js', 'style.css'];

export async function publishStatic(version: string, read: (name: string) => string, git: Git) {
	assert.match(version, /^\d+\.\d+\.\d+$/u, '只托管正式版本');
	const refs = (await git('matching-refs/heads/cdn')) as Ref[];
	const parent = refs.find((ref) => ref.ref === 'refs/heads/cdn')?.object.sha;
	const base = parent
		? ((await git(`commits/${parent}`)) as { tree: { sha: string } }).tree.sha
		: undefined;
	const tree = files.map((path) => {
		const content = read(path);
		assert.ok(content.length > 0, `${path} 为空`);
		if (path.endsWith('.js'))
			assert.ok(content.startsWith(`/*! paizi ${version}\n`), '脚本版本不符');
		return { path, type: 'blob', mode: '100644', content };
	});
	const subtree = (await git('trees', { tree })) as { sha: string };
	if (base) {
		const existing = (await git(`trees/${base}`)) as { tree: Entry[]; truncated: boolean };
		assert.ok(!existing.truncated, '无法读全已发布的版本');
		const found = existing.tree.find((item) => item.path === version);
		if (found) {
			assert.equal(found.sha, subtree.sha, '同一版本已有不同内容，不能覆盖');
			return;
		}
	}
	const result = (await git('trees', {
		...(base && { base_tree: base }),
		tree: [{ path: version, mode: '040000', type: 'tree', sha: subtree.sha }],
	})) as { sha: string };
	const { sha } = (await git('commits', {
		message: `build(Core): 托管 ${version} 的网页脚本和样式`,
		tree: result.sha,
		parents: parent ? [parent] : [],
	})) as { sha: string };
	if (parent) await git('refs/heads/cdn', { sha, force: false }, 'PATCH');
	else await git('refs', { ref: 'refs/heads/cdn', sha });
}

if (import.meta.main) {
	const { GITHUB_REPOSITORY, GITHUB_REF_NAME, GH_TOKEN } = process.env;
	assert.ok(GITHUB_REPOSITORY && GITHUB_REF_NAME && GH_TOKEN);
	assert.ok(GITHUB_REF_NAME.startsWith('v'));
	const folder = join('downloads', GITHUB_REF_NAME);
	await publishStatic(
		GITHUB_REF_NAME.slice(1),
		(name) => readFileSync(join(folder, name), 'utf8'),
		async (path, body, method) => {
			const response = await fetch(
				`https://api.github.com/repos/${GITHUB_REPOSITORY}/git/${path}`,
				{
					method: method ?? (body ? 'POST' : 'GET'),
					headers: { Authorization: `Bearer ${GH_TOKEN}`, 'Content-Type': 'application/json' },
					...(body && { body: JSON.stringify(body) }),
				},
			);
			if (!response.ok) throw new Error(`托管文件时 GitHub 的 ${path} 返回 ${response.status}`);
			return response.json();
		},
	);
}
