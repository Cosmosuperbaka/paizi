import { describe, expect, it } from 'vitest';
import { publishStatic } from '../scripts/cdn.ts';

function repository(old?: string) {
	const changes: { path: string; body: object; method: string }[] = [];
	const refs = [{ ref: 'refs/heads/cdn-preview', object: { sha: 'other' } }];
	if (old) refs.push({ ref: 'refs/heads/cdn', object: { sha: 'tip' } });
	const git = async (path: string, body?: object, method = 'POST') => {
		if (body) {
			changes.push({ path, body, method });
			return { sha: path === 'commits' ? 'new' : 'base_tree' in body ? 'root' : 'files' };
		}
		if (path === 'matching-refs/heads/cdn') return refs;
		if (path === 'commits/tip') return { tree: { sha: 'base' } };
		if (path === 'trees/base') return { tree: [{ path: '0.1.0', sha: old }], truncated: false };
		throw new Error(path);
	};
	const publish = (version: string) =>
		publishStatic(version, (name) => `/*! paizi ${version}\n*/\n${name}`, git);
	return { changes, publish };
}

describe('静态文件托管', () => {
	it('首次只写入两个脚本和一份样式，不沿用名字相似的分支', async () => {
		const { changes, publish } = repository();
		await publish('0.1.0');
		const first = changes[0]?.body as { tree: { path: string }[] };
		expect(first.tree.map((e) => e.path)).toEqual([
			'paizi.min.js',
			'paizi.en-us.min.js',
			'style.css',
		]);
		expect(changes[1]?.body).toMatchObject({ tree: [{ path: '0.1.0', sha: 'files' }] });
		expect(changes[2]?.body).toMatchObject({ parents: [] });
		expect(changes[3]).toEqual({
			path: 'refs',
			body: { ref: 'refs/heads/cdn', sha: 'new' },
			method: 'POST',
		});
	});
	it('保留旧目录，分支在发布期间有分叉也不会强推', async () => {
		const { changes, publish } = repository('previous');
		await publish('0.2.0');
		expect(changes[1]?.body).toMatchObject({ base_tree: 'base', tree: [{ path: '0.2.0' }] });
		expect(changes[2]?.body).toMatchObject({ tree: 'root', parents: ['tip'] });
		expect(changes[3]).toEqual({
			path: 'refs/heads/cdn',
			body: { sha: 'new', force: false },
			method: 'PATCH',
		});
	});
	it('相同版本重试时不产生新提交，也不覆盖已经公开的不同内容', async () => {
		const same = repository('files');
		await same.publish('0.1.0');
		expect(same.changes).toHaveLength(1);
		const conflict = repository('different');
		await expect(conflict.publish('0.1.0')).rejects.toThrow('不能覆盖');
		expect(conflict.changes).toHaveLength(1);
	});
	it('拒绝异常路径、空文件和其他版本的脚本', async () => {
		await expect(repository().publish('../main')).rejects.toThrow('只托管正式版本');
		const git = async () => [];
		await expect(publishStatic('0.1.0', () => '', git)).rejects.toThrow('为空');
		await expect(publishStatic('0.1.0', () => '错误的脚本', git)).rejects.toThrow('版本不符');
	});
});
