import { createTypesetter } from '../src/dom/index.ts';
import { enUS } from '../src/hyphens/en-us.ts';
import { createHyphenator, type ParameterOverrides } from '../src/index.ts';
import { decisions } from './breaks.ts';
import { mountChoose } from './choose.ts';
import { find } from './find.ts';
import { mountInstall } from './install.ts';
import { markRivers } from './whitespace.ts';

const samples: Record<string, string> = {
	中西混排: `<p>我们用 Python 写了一个脚本，每隔 15 分钟从 River API 拉一次数据，存进 SQLite，再由 Astro 在构建时读出来。整个流程跑在一台 2 核 4GB 的小机器上，CPU 占用不到 3%，一个月的流量大约 1.2TB。</p><p>把 <code>text-align: justify</code> 写上以后，浏览器只会把放不下的词整个挪到下一行，这一行剩多少就摊多少。遇到 <code>internationalization</code> 这样的长词，前一行的字就散开了。</p>`,
	散文: `<p>傍晚的风从江面上吹过来，带着一点潮湿的气味。岸边的灯一盏一盏亮起，远处的货船鸣了一声笛，慢慢驶进雾里。我站在栏杆旁边，把口袋里的旧船票拿出来又看了一遍，上面的字迹已经模糊，只剩下一个日期还勉强能认。</p><p>她合上《桥上的小灯》，问：“今天还记水位吗？”我说：“记，‘早晚各一次’是你定的。”她笑了笑，“那就写上：七点，水位一米二；晴；风向东南。”（后来才知道，那天的读数其实记反了。）</p>`,
	英文: `<p lang="en">The river had been rising since Tuesday, and by the time we reached the old bridge the water was already touching the lowest planks. Nobody said much. Someone had left a lantern on the railing, still burning, and its reflection broke and mended itself on the surface as the current pulled at it.</p><p lang="en">Most line-breaking algorithms were designed for Latin text, where the space between words is the only elastic material on the line. Chinese has no such spaces: every character is a potential breakpoint, and the punctuation marks carry their own white space with them.</p>`,
	绕排: `<figure></figure><p>船在码头停了不到十分钟。搬货的人把木箱一只一只递上岸，箱子上用粉笔写着“小心轻放”，字迹被雨水冲得只剩一半。最后一箱是灯泡，两个人抬着走，谁都没有说话。</p><p>第二天水退了，栏杆上留下一道清清楚楚的线。我们拿卷尺去量，比前一年高了三十五厘米。她把数字记在本子上，又在旁边画了一盏很小的灯。</p>`,
};

const measure = find<HTMLInputElement>('#measure'),
	marks = find<HTMLInputElement>('#marks'),
	phrasing = find<HTMLInputElement>('#phrasing'),
	terms = find<HTMLInputElement>('#terms'),
	avoid = find<HTMLInputElement>('#avoid'),
	trace = find<HTMLInputElement>('#trace'),
	channels = find<HTMLFieldSetElement>('#channels'),
	breaks = find<HTMLDetailsElement>('#breaks'),
	native = find('#native .text'),
	set = find('#set .text');
const hyphenate = createHyphenator(enUS);
let typesetter = createTypesetter({ hyphenate }),
	userWidth = false,
	preference: ParameterOverrides = {};

/** 一行：离版心上沿多远，多出或缺了多少字的宽度。段落的末行不摊，不记。 */
interface Row {
	top: number;
	height: number;
	spare: number;
}
/** 在右栏接管前量浏览器的断法。左齐后量行尾，只在同一段文字折到下一行时计入空余。 */
function nativeRows(paragraph: HTMLElement): Row[] {
	const { fontSize, lineHeight } = getComputedStyle(paragraph),
		size = Number.parseFloat(fontSize),
		height = Number.parseFloat(lineHeight),
		frame = paragraph.getBoundingClientRect(),
		origin = set.getBoundingClientRect().top,
		range = document.createRange(),
		walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
	const rows: Row[] = [];
	let last: Row | undefined;
	const previous = paragraph.style.textAlign;
	paragraph.style.textAlign = 'left';
	while (walker.nextNode()) {
		if (walker.currentNode instanceof HTMLBRElement) last = undefined;
		if (!(walker.currentNode instanceof Text)) continue;
		range.selectNodeContents(walker.currentNode);
		for (const box of range.getClientRects()) {
			if (!box.width) continue;
			const line = Math.floor(((box.top + box.bottom) / 2 - frame.top) / height),
				top = frame.top - origin + line * height,
				spare = (frame.right - box.right) / size;
			if (last && top !== last.top) rows.push(last);
			if (!last || top !== last.top || spare < last.spare) last = { top, height, spare };
		}
	}
	paragraph.style.textAlign = previous;
	return rows;
}
function setRows(paragraph: HTMLElement): Row[] {
	const plan = typesetter.inspect(paragraph)?.plan;
	if (!plan) return nativeRows(paragraph);
	const { fontSize, lineHeight } = getComputedStyle(paragraph),
		height = Number.parseFloat(lineHeight),
		top = paragraph.getBoundingClientRect().top - set.getBoundingClientRect().top;
	return plan.lines.flatMap((line, i) =>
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
function report(text: HTMLElement, rows: readonly Row[], blocks: readonly HTMLElement[]) {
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
	let most = 0,
		total = 0;
	for (const { spare } of rows) {
		most = Math.max(most, spare);
		total += Math.max(0, spare);
	}
	// 两栏都是固定行高。空行、硬换行和每段末行也占行数，但不参与摊宽。
	const lines = blocks.reduce(
		(n, p) =>
			n +
			Math.round(
				p.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(p).lineHeight),
			),
		0,
	);
	const stats = rows.length
		? `，最多摊掉 ${most.toFixed(1)} 字，平均 ${(total / rows.length).toFixed(1)} 字`
		: '';
	find('.summary', sheet.parentElement as HTMLElement).textContent = text.textContent.trim()
		? `${lines} 行${stats}`
		: '';
}
function paragraphs(root: HTMLElement) {
	const blocks = [...root.querySelectorAll<HTMLElement>(':scope > p, :scope > div')];
	return blocks.length ? blocks : [root];
}
function showBreaks() {
	if (breaks.open) decisions(find('.decisions', breaks), typesetter, paragraphs(set));
}
/** 只整理副本，编辑区的选区和撤销记录不动。回车统一用 br，混在段落之间的裸文字另成一段。 */
function copySource() {
	const copy = native.cloneNode(true) as HTMLElement;
	const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
	const texts: Text[] = [];
	while (walker.nextNode())
		if (walker.currentNode instanceof Text && /[\r\n]/u.test(walker.currentNode.data))
			texts.push(walker.currentNode);
	for (const node of texts) {
		// 输入法可能把换行符单独放在一个文字节点里。保留原码元，另补显式的换行。
		const parts = node.data.split(/(\r\n?|\n)/u);
		node.replaceWith(
			...parts.flatMap((part, i) => (i % 2 ? [part, document.createElement('br')] : [part])),
		);
	}
	if (copy.querySelector(':scope > p, :scope > div, :scope > figure')) {
		let block: HTMLElement | undefined;
		for (const node of [...copy.childNodes]) {
			if (node instanceof Element && node.matches('p,div,figure')) {
				block = undefined;
				continue;
			}
			if (!block) {
				block = document.createElement('p');
				node.before(block);
			}
			block.append(node);
		}
	}
	set.replaceChildren(...copy.childNodes);
}
function refresh() {
	typesetter.reset(paragraphs(set));
	copySource();
	const blocks = paragraphs(set);
	report(native, blocks.flatMap(nativeRows), blocks);
	typesetter.typeset(blocks);
	report(set, blocks.flatMap(setRows), blocks);
	channels.hidden = !paragraphs(native).some(({ textContent: text }) => {
		const words = text.match(/[a-z]+/giu)?.length ?? 0;
		return words >= 8 && words > (text.match(/\p{Script=Han}/gu)?.length ?? 0);
	});
	showRivers();
	showBreaks();
}
function showRivers() {
	const show = !channels.hidden && trace.checked;
	const left = markRivers(native, paragraphs(native), show),
		right = markRivers(set, paragraphs(set), show);
	find('#rivers').textContent = show
		? `三行重合 ≥ 0.1 em　浏览器 ${left} 处 · 排字 ${right} 处`
		: '';
}
/** 换一份参数，右边那一栏照它重排。 */
function changeTone() {
	typesetter.reset(paragraphs(set));
	const parameters = phrasing.checked
		? preference
		: {
				...preference,
				han: { ...preference.han, stranded: 0, quantity: 0 },
				latin: { ...preference.latin, stranded: 0, quantity: 0 },
			};
	typesetter = createTypesetter({
		hyphenate,
		parameters: avoid.checked
			? parameters
			: {
					...parameters,
					latin: { ...parameters.latin, riverShift: 0 },
				},
		terms: terms.value
			.split(/[、，,]/u)
			.map((x) => x.trim())
			.filter(Boolean),
	});
	refresh();
}
function restyle(parameters: ParameterOverrides) {
	preference = parameters;
	phrasing.checked = true;
	avoid.checked = true;
	changeTone();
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
	const sample = (event.target as HTMLInputElement).value;
	native.innerHTML = samples[sample] ?? '';
	// 英文从能看清错缝的位置起步。读者调过版心以后，换文章仍保留他选的宽度。
	if (!userWidth) measure.value = sample === '英文' ? '20' : '22';
	resize();
});
measure.addEventListener('input', () => {
	userWidth = true;
	resize();
});
marks.addEventListener('change', refresh);
find('#controls').addEventListener('submit', (event) => event.preventDefault());
terms.addEventListener('input', changeTone);
avoid.addEventListener('change', changeTone);
trace.addEventListener('change', showRivers);
phrasing.addEventListener('change', changeTone);
breaks.addEventListener('toggle', showBreaks);
native.addEventListener('input', refresh);
addEventListener('resize', resize);

await document.fonts.ready;
native.innerHTML = Object.values(samples)[0] ?? '';
await Promise.all(
	['400 18px Song', '700 18px Song', '16px Mono'].map((font) => document.fonts.load(font, '风a')),
);
resize();
createTypesetter({ hyphenate }).watch(document, '#lead, #choose .intro p');
mountChoose(find('#choose'), hyphenate, restyle);
mountInstall(terms);
