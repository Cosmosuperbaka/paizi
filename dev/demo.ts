/** 断网打开构建出的单文件，核对编辑后的换行、总行数、松紧统计和窄屏。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inBrowsers } from './stage.ts';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const url = new URL('../demo/dist/paizi.html', import.meta.url);
await inBrowsers(args.length ? args : ['chrome', 'firefox', 'webkit'], async (tab, name) => {
	const errors: string[] = [];
	tab.on('pageerror', (e) => errors.push(e.message));
	tab.on('request', (r) => {
		if (/^https?:/u.test(r.url())) errors.push(r.url());
	});
	await tab.context().setOffline(true);
	await tab.goto(url.href);
	await tab.waitForSelector('#set [data-pz=set]');
	assert.equal(
		await tab.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length),
		3,
	);
	await tab.locator('#breaks summary').click();
	await tab.waitForSelector('.decisions li');
	await tab.locator('#terms').fill('River API、SQLite');
	await tab.locator('#terms').press('Enter');
	assert.equal(await tab.locator('#terms').inputValue(), 'River API、SQLite');
	await tab.locator('#install summary').click();
	const embed = tab.locator('#embed');
	assert.ok(
		(await embed.inputValue()).includes(
			`https://cdn.jsdelivr.net/gh/Cosmosuperbaka/paizi@cdn/${version}/paizi.min.js`,
		),
	);
	await tab.locator('#source').selectOption('jsdelivr');
	assert.ok(
		(await embed.inputValue()).includes(
			`https://cdn.jsdelivr.net/npm/paizi@${version}/dist/paizi.min.js`,
		),
	);
	const custom = 'article[data-name="专稿"] p';
	await tab.locator('#scope').fill(custom);
	await tab.locator('#source').selectOption('unpkg');
	await tab.locator('#english').check();
	const copied = await embed.evaluate((el) => {
		const body = new DOMParser().parseFromString((el as HTMLTextAreaElement).value, 'text/html');
		const tag = body.querySelector('script');
		return [tag?.defer, tag?.src, tag?.dataset.paizi, tag?.dataset.paiziTerms];
	});
	assert.deepEqual(copied, [
		true,
		`https://unpkg.com/paizi@${version}/dist/paizi.en-us.min.js`,
		custom,
		'River API、SQLite',
	]);
	await tab.locator('#source').selectOption('local');
	assert.ok((await embed.inputValue()).includes('src="/assets/paizi.en-us.min.js"'));
	await tab.locator('#scope').fill('[');
	assert.equal(await embed.inputValue(), '');
	assert.ok(await tab.locator('#copy-script').isDisabled());
	await tab.locator('#scope').fill('');
	assert.ok(await tab.locator('#copy-script').isEnabled());
	assert.ok(
		(await tab.locator('#download-plugin').getAttribute('href'))?.endsWith(`/paizi-${version}.zip`),
	);
	await tab.locator('#install summary').click();
	await tab.locator('#samples label').filter({ hasText: '英文' }).click();
	assert.equal(await tab.locator('#measure').inputValue(), '20');
	await tab.locator('#terms').fill('');
	const points = () => tab.locator('.decisions li span:first-child').allTextContents();
	const before = await points();
	const marked = await tab.locator('#set .river').count();
	await tab.locator('#avoid').uncheck();
	assert.deepEqual(await points(), before, '错缝改变了断点');
	assert.ok((await tab.locator('#set .river').count()) > marked, '样文没有展示错缝的区别');
	assert.ok(await tab.locator('#rivers').isVisible());
	await tab.locator('#trace').uncheck();
	assert.equal(await tab.locator('.river').count(), 0);
	await tab.locator('#trace').check();
	await tab.locator('#avoid').check();
	const trial = async (start: string, pick: string, expected: RegExp) => {
		await tab.locator(start).click();
		const seen = new Set<string>();
		for (let i = 1; i <= 8; i++) {
			assert.equal(await tab.locator('.round .count').textContent(), `英文词距　${i} / 8`);
			await tab.waitForSelector('.option p[lang=en][data-pz=set]');
			const [a, b] = await tab.locator('.option p').allTextContents();
			assert.ok(a && a === b && !seen.has(a));
			seen.add(a);
			await tab.locator(`.round .${pick}`).click();
		}
		assert.match((await tab.locator('.verdict').textContent()) ?? '', expected);
		assert.equal(await tab.locator('.result .apply').isVisible(), false);
	};
	await trial('.intro .spacing', 'first', /8 次有效对照。你选了 4 次错开白缝、4 次行内均分/u);
	await tab.locator('#samples label').filter({ hasText: '中西混排' }).click();
	assert.equal(await tab.locator('#channels').isVisible(), false);
	const input = tab.locator('#native .text');
	const check = async (lines: number) => {
		const summaries = await tab.locator('#compare .summary').allTextContents();
		assert.deepEqual(summaries, Array(2).fill(`${lines} 行`));
		assert.equal(await tab.locator('#compare .mark').count(), 0, '原文换行被计入摊宽');
		assert.equal(await tab.locator('#set .text').textContent(), await input.textContent());
	};
	await input.fill('第一行');
	await input.press('Control+End');
	await input.press('Enter');
	await tab.keyboard.insertText('第二行');
	await check(2);
	for (const form of ['换行符', '单独的节点', '换行元素', '段落']) {
		await input.evaluate((el, kind) => {
			if (kind === '换行符') el.replaceChildren('甲\n乙\n\n丙');
			else if (kind === '单独的节点') el.replaceChildren('甲', '\n', '乙', '\n', '\n', '丙');
			else if (kind === '换行元素') el.innerHTML = '甲<br>乙<br><br>丙';
			else el.innerHTML = '甲<div>乙</div><div><br></div><div>丙</div>';
			el.dispatchEvent(new Event('input', { bubbles: true }));
		}, form);
		await check(4);
	}
	await tab.setViewportSize({ width: 320, height: 700 });
	await tab.locator('#install summary').click();
	assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
	await tab.locator('#install summary').click();
	await trial('.result .spacing', 'neither', /另有 8 次差不多/u);
	await tab.locator('.result .start').click();
	await tab.waitForSelector('.option p[data-pz=set]');
	assert.equal(await tab.locator('.round .count').textContent(), '第 1 次');
	for (let i = 0; i < 8 && (await tab.locator('.round').isVisible()); i++)
		await tab.locator('.round .neither').click();
	assert.equal(await tab.locator('.result').isVisible(), true);
	await tab.locator('#samples label').filter({ hasText: '散文' }).click();
	await tab.locator('#phrasing').uncheck();
	await tab.locator('#phrasing').check();
	assert.ok(await tab.locator('.decisions li').count());
	await input.fill(`访问 https://example.org/${'long'.repeat(26)} 了解详情。`);
	assert.equal(
		await tab.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
		false,
	);
	assert.deepEqual(errors, []);
	console.log(`${name}：离线字体、接入代码、术语、错缝、中英文盲选、编辑换行、窄屏和断点对照通过`);
});
