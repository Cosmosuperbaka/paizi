import { expect, it } from 'vitest';
import { set } from '../fixtures/font.ts';
import { enUS } from './hyphens/en-us.ts';
import { createHyphenator, explain, type Fragment, type LayoutOptions, typeset } from './index.ts';

const lay = (
	fragments: Fragment[],
	options: LayoutOptions,
	hyphenate?: (word: string) => readonly number[],
) => explain(typeset(fragments, { ...options, ...(hyphenate && { hyphenate }) }));

/** 断行与间距的整体样子。改动规则或参数后逐条看差异，确认是想要的变化再更新快照。 */
it('对话、书名、夹注与数字单位', () => {
	const dialogue = set(
		'她合上《桥上的小灯》，问：“今天还记水位吗？”我翻到记录簿（封皮上写着 River Notes），添上 23℃ 和 68%，又给桥栏的刻线描了一笔。',
	);
	expect(lay([dialogue], { widths: [216, 252] })).toMatchSnapshot();
	expect(lay([dialogue], { widths: [540, 576] })).toMatchSnapshot();
	const bold = set(
		'“雨停了。”阿禾·林把纸船放回积水。她在船尾写下 Lake Map，又在旁边画了三座小桥……桥下各留一扇窗。',
		'bold',
	);
	expect(lay([bold], { widths: 222 })).toMatchSnapshot();
});
it('代码、内边距、长网址、强制换行与脚注', () => {
	const fragments: Fragment[] = [
		set('把观测稿放进'),
		{ kind: 'edge', side: 'start', width: 3, barrier: true },
		set('notes/river_bank.v2-初稿', 'mono'),
		{ kind: 'edge', side: 'end', width: 3, barrier: true },
		set('，再抄下这一站的地址：'),
		set('https://example.com/observatory/riverbank/winter-notebook'),
		{ kind: 'break' },
		set('桥脚的白线'),
		{ kind: 'atom', width: 8, attachPrevious: true },
		set('要等到退潮再量。'),
	];
	expect(lay(fragments, { widths: 189 })).toMatchSnapshot();
});
it('英文段落按西文的规矩断行、断词', () => {
	const english = set(
		'The river had been rising since early Tuesday, and by evening the lanterns along the embankment were reflected twice: once in the water and once in the wet concatenation of paving stones.',
	);
	const hyphenate = createHyphenator(enUS);
	expect(lay([english], { widths: 300 }, hyphenate)).toMatchSnapshot();
	expect(lay([english], { widths: 300 })).toMatchSnapshot();
});
it('标题均衡、说明文字左齐', () => {
	const title = set('从零开始写一个排版引擎：断行、挤压与留白', 'bold');
	expect(lay([title], { widths: 300, mode: 'balance' })).toMatchSnapshot();
	const caption = set('图一：傍晚的江面，远处是 1957 年建成的大桥，近处的灯还没有亮。');
	expect(lay([caption], { widths: 240, mode: 'ragged' })).toMatchSnapshot();
});
