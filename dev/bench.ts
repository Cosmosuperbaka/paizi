/**
 * 量规划耗时与产物体积：node dev/bench.ts
 *
 * 中文、西文各量短段与长段。先预热再采样，报中位数与 P95，单位毫秒。
 */
import { performance } from 'node:perf_hooks';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { set } from '../fixtures/font.ts';
import { enUS } from '../src/hyphens/en-us.ts';
import { createHyphenator, planParagraph, prepareParagraph } from '../src/index.ts';
import { bundle } from './bundle.ts';

const chinese =
	'午后收起《潮汐笔记》，沿着河岸走了约 350 米。桥洞下有人问：“那盏灯还能亮吗？”我把记录存进 Field Notes，回头看见水面上浮着一小块蓝天。';
const english =
	'The river had been rising since early Tuesday, and by evening the lanterns along the embankment were reflected twice: once in the water and once in the wet concatenation of paving stones. ';
const hyphenate = createHyphenator(enUS);

function measure(run: () => void) {
	for (let i = 0; i < 12; i++) run();
	const times = Array.from({ length: 41 }, () => {
		const start = performance.now();
		run();
		return performance.now() - start;
	}).sort((a, b) => a - b);
	return `${(times[20] ?? 0).toFixed(2)} / ${(times[38] ?? 0).toFixed(2)}`;
}
const rows: Record<string, Record<string, string>> = {};
for (const [name, sample] of Object.entries({ 中文: chinese, 西文: english })) {
	for (const length of [150, 800, 5000]) {
		const fragments = [set(sample.repeat(Math.ceil(length / sample.length)).slice(0, length))],
			prepared = prepareParagraph(fragments, { hyphenate });
		rows[`${name} ${length} 字符`] = {
			准备: measure(() => prepareParagraph(fragments, { hyphenate })),
			...Object.fromEntries(
				[320, 576, 720].map((width) => [
					`规划 ${width}px`,
					measure(() => planParagraph(prepared, { widths: width })),
				]),
			),
		};
	}
}
console.log(`Node ${process.version}，中位数 / P95，毫秒`);
console.table(rows);

const sizes: Record<string, Record<string, number>> = {};
for (const entry of ['./src/index.ts', './src/dom/index.ts', './src/hyphens/en-us.ts']) {
	const code = await bundle(entry);
	sizes[entry] = {
		压缩后: code.length,
		gzip: gzipSync(code).length,
		brotli: brotliCompressSync(code).length,
	};
}
console.log('产物体积，字节');
console.table(sizes);
