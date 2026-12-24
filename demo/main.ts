import { createTypesetter } from '../src/dom/index.ts';
import { enUS } from '../src/hyphens/en-us.ts';
import { createHyphenator, type ParameterOverrides } from '../src/index.ts';
import { mountChoose } from './choose.ts';
import { find } from './find.ts';

const samples: Record<string, string> = {
	中西混排: `<p>我们用 Python 写了一个脚本，每隔 15 分钟从 River API 拉一次数据，存进 SQLite，再由 Astro 在构建时读出来。整个流程跑在一台 2 核 4GB 的小机器上，CPU 占用不到 3%，一个月的流量大约 1.2TB。</p><p>把 <code>text-align: justify</code> 写上以后，浏览器只会把放不下的词整个挪到下一行，这一行剩多少就摊多少。遇到 <code>internationalization</code> 这样的长词，前一行的字就散开了。</p>`,
	散文: `<p>傍晚的风从江面上吹过来，带着一点潮湿的气味。岸边的灯一盏一盏亮起，远处的货船鸣了一声笛，慢慢驶进雾里。我站在栏杆旁边，把口袋里的旧船票拿出来又看了一遍，上面的字迹已经模糊，只剩下一个日期还勉强能认。</p><p>她合上《桥上的小灯》，问：“今天还记水位吗？”我说：“记，‘早晚各一次’是你定的。”她笑了笑，“那就写上：七点，水位一米二；晴；风向东南。”（后来才知道，那天的读数其实记反了。）</p>`,
	英文: `<p lang="en">The river had been rising since Tuesday, and by the time we reached the old bridge the water was already touching the lowest planks. Nobody said much. Someone had left a lantern on the railing, still burning, and its reflection broke and mended itself on the surface as the current pulled at it.</p><p lang="en">Most line-breaking algorithms were designed for Latin text, where the space between words is the only elastic material on the line. Chinese has no such spaces: every character is a potential breakpoint, and the punctuation marks carry their own white space with them.</p>`,
	绕排: `<figure></figure><p>船在码头停了不到十分钟。搬货的人把木箱一只一只递上岸，箱子上用粉笔写着“小心轻放”，字迹被雨水冲得只剩一半。最后一箱是灯泡，两个人抬着走，谁都没有说话。</p><p>第二天水退了，栏杆上留下一道清清楚楚的线。我们拿卷尺去量，比前一年高了三十五厘米。她把数字记在本子上，又在旁边画了一盏很小的灯。</p>`,
};

const measure = find<HTMLInputElement>('#measure'),
	marks = find<HTMLInputElement>('#marks'),
	native = find('#native .text'),
	set = find('#set .text');
const hyphenate = createHyphenator(enUS);
let typesetter = createTypesetter({ hyphenate });

/** 一行：离版心上沿多远，多出或缺了多少字的宽度。段落的末行不摊，不记。 */
interface Row {
	top: number;
	height: number;
	spare: number;
}
/** 浏览器折的行：先靠左排，右侧剩下的就是两端对齐时要摊掉的。断行不受对齐方式影响。 */
function nativeRows(paragraph: HTMLElement): Row[] {
	const { fontSize, lineHeight } = getComputedStyle(paragraph),
		size = Number.parseFloat(fontSize),
		height = Number.parseFloat(lineHeight),
		frame = paragraph.getBoundingClientRect(),
		origin = native.getBoundingClientRect().top,
		range = document.createRange(),
		walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
	const ends = new Map<number, number>();
	paragraph.style.textAlign = 'left';
	while (walker.nextNode()) {
		range.selectNodeContents(walker.currentNode);
		for (const box of range.getClientRects()) {
			const line = Math.floor(((box.top + box.bottom) / 2 - frame.top) / height);
			ends.set(line, Math.max(ends.get(line) ?? 0, box.right));
		}
	}
	paragraph.style.textAlign = '';
	return [...ends]
		.sort(([a], [b]) => a - b)
		.slice(0, -1)
		.map(([line, right]) => ({
			top: frame.top - origin + line * height,
			height,
			spare: (frame.right - right) / size,
		}));
}
function setRows(paragraph: HTMLElement): Row[] {
	const { fontSize, lineHeight } = getComputedStyle(paragraph),
		height = Number.parseFloat(lineHeight),
		top = paragraph.getBoundingClientRect().top - set.getBoundingClientRect().top;
	return (typesetter.inspect(paragraph)?.plan?.lines ?? []).flatMap((line, i) =>
		line.break === 'wrap'
			? [
					{
						top: top + i * height,
						height,
						spare: (line.available - line.natural) / Number.parseFloat(fontSize),
					},
				]
			: [],
	);
}
function report(text: HTMLElement, rows: readonly Row[], paragraphs: number) {
	const sheet = text.parentElement as HTMLElement;
	for (const old of sheet.querySelectorAll('.mark')) old.remove();
	const size = Number.parseFloat(getComputedStyle(text).fontSize);
	if (marks.checked)
		for (const { top, height, spare } of rows) {
			const mark = document.createElement('i');
			mark.className = spare < 0 ? 'mark tight' : 'mark';
			mark.style.top = `${top + height / 2}px`;
			mark.style.width = `${Math.min(Math.abs(spare), 4) * size}px`;
			sheet.append(mark);
		}
	const spares = rows.map(({ spare }) => Math.max(0, spare));
	const total = spares.reduce((sum, value) => sum + value, 0);
	find('.summary', sheet.parentElement as HTMLElement).textContent = rows.length
		? `${rows.length + paragraphs} 行，最松的一行摊掉 ${Math.max(...spares).toFixed(1)} 字，平均 ${(total / rows.length).toFixed(1)} 字`
		: '';
}
const paragraphs = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('p')];
function refresh() {
	typesetter.reset(paragraphs(set));
	set.innerHTML = native.innerHTML;
	typesetter.typeset(paragraphs(set));
	for (const [root, rows] of [
		[native, nativeRows],
		[set, setRows],
	] as const)
		report(root, paragraphs(root).flatMap(rows), paragraphs(root).length);
}
/** 换一份参数，右边那一栏照它重排。 */
function restyle(parameters: ParameterOverrides) {
	typesetter.reset(paragraphs(set));
	typesetter = createTypesetter({ hyphenate, parameters });
	refresh();
	find('#set h2').textContent = '排字，照你的参数';
	find('#compare').scrollIntoView({ block: 'nearest' });
}
function resize() {
	document.documentElement.style.setProperty('--measure', `${measure.value}em`);
	// 窄屏上放不下那么宽，写实际的。
	const size = Number.parseFloat(getComputedStyle(native).fontSize);
	find<HTMLOutputElement>('output').value = `${Number((native.clientWidth / size).toFixed(1))} 字`;
	refresh();
}

for (const [i, name] of Object.keys(samples).entries()) {
	const label = document.createElement('label'),
		input = document.createElement('input');
	Object.assign(input, { type: 'radio', name: 'sample', value: name, checked: !i });
	label.append(input, name);
	find('#samples').append(label);
}
find('#samples').addEventListener('change', (event) => {
	native.innerHTML = samples[(event.target as HTMLInputElement).value] ?? '';
	refresh();
});
measure.addEventListener('input', resize);
marks.addEventListener('change', refresh);
native.addEventListener('input', refresh);
addEventListener('resize', refresh);

await document.fonts.ready;
native.innerHTML = Object.values(samples)[0] ?? '';
await Promise.all(
	['400 18px Song', '700 18px Song', '16px Mono'].map((font) => document.fonts.load(font, '风a')),
);
resize();
createTypesetter({ hyphenate }).watch(document, '#lead, #choose .intro p');
mountChoose(find('#choose'), hyphenate, restyle);
