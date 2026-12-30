/**
 * 可选的 LuaLaTeX 实排对照。需要 TeX Live 的 fontspec、Latin Modern 与 microtype。
 *   node dev/latex.ts [--against=旧版/dist]
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { enUS } from '../src/hyphens/en-us.ts';
import * as current from '../src/index.ts';
import { boundary, english, rivers, straightRivers, visibleSpace } from './readings.ts';

const { values } = parseArgs({ options: { against: { type: 'string' } } });
const engines: Record<string, typeof current> = {
	...(values.against && {
		旧版: await import(pathToFileURL(resolve(values.against, 'index.js')).href),
	}),
	'排字，不错缝': current,
	排字: current,
};
const widths = [19.5, 20, 23, 25.5, 29, 31, 33];
const samples = english.flatMap((text) => widths.map((width) => ({ text, width })));
interface Row {
	hyphen: boolean;
	weak: boolean;
	ratio: number | undefined;
	error: number;
	slots: [number, number][];
}
function channels(laid: { rows: Row[] }[]) {
	const straight = straightRivers(laid);
	// 只看普通词距，避免把句末的额外空白算成行内不匀。
	const spreads = laid
		.flatMap(({ rows }) =>
			rows.flatMap(({ slots }) => {
				if (slots.length < 2) return [];
				const widths = slots.map(([a, b]) => b - a);
				return Math.max(...widths) - Math.min(...widths);
			}),
		)
		.sort((a, b) => a - b);
	return {
		...straight,
		每千组: ((1000 * straight.三行白缝) / straight.三行组).toFixed(1),
		斜缝: rivers(laid, 3, 0.1).count + rivers(laid, 3, -0.1).count,
		其他斜率: [0.05, -0.05, 0.15, -0.15, 0.2, -0.2].reduce(
			(n, s) => n + rivers(laid, 3, s).count,
			0,
		),
		行内极差P95: spreads[Math.floor(0.95 * spreads.length)]?.toFixed(4),
		最大极差: spreads.at(-1)?.toFixed(4),
	};
}
const white: Record<string, ReturnType<typeof channels>> = {};
function score(name: string, laid: { rows: Row[] }[]) {
	white[name] = channels(laid);
	const rows = laid.flatMap((p) => p.rows);
	const gaps = rows.flatMap((r) => r.ratio ?? []).sort((a, b) => a - b);
	const percent = (count: number, total = rows.length) => `${((100 * count) / total).toFixed(2)}%`;
	return {
		非末行: rows.length,
		可量词距: gaps.length,
		断词: percent(rows.filter((r) => r.hyphen).length),
		尾短词: percent(rows.filter((r) => r.weak).length),
		过松: percent(gaps.filter((r) => r > 1.5 + 1e-6).length, gaps.length),
		过紧: percent(gaps.filter((r) => r < 0.75 - 1e-6).length, gaps.length),
		P90: gaps[Math.floor(gaps.length * 0.9)]?.toFixed(2),
		P99: gaps[Math.floor(gaps.length * 0.99)]?.toFixed(2),
		右空: percent(rows.filter((r) => r.error < -0.75).length),
		超宽: rows.filter((r) => r.error > 0.05).length,
	};
}
// 只接收仓库样文实际用到的字符。TeX 控制符不进文档，禁用外部命令。
for (const text of english) assert.match(text, /^[A-Za-z0-9 !(),.:;?—‘’“”-]+$/u);
const paragraphs = samples
	.map(
		({ text, width }) =>
			String.raw`\setbox0=\vbox{\hsize=${width}em\parindent=2em\indent ${text}\par}\directlua{record()}`,
	)
	.join('\n');
const advances = new Map<number, number>();
const results: Record<string, ReturnType<typeof score>> = {};
function latex(home: string, label: string, micro: boolean, extra = '') {
	const source = String.raw`\documentclass[10pt]{article}
\usepackage{fontspec}
\setmainfont{lmroman10-regular.otf}
${micro ? '\\usepackage{microtype}' : ''}
\begin{document}
${extra}
\directlua{dofile("measure.lua")}
${paragraphs}
\directlua{finish()}
\end{document}
`;
	writeFileSync(join(home, 'test.tex'), source);
	try {
		execFileSync(
			'lualatex',
			['-no-shell-escape', '-halt-on-error', '-interaction=nonstopmode', 'test.tex'],
			{
				cwd: home,
				encoding: 'utf8',
				env: { ...process.env, TEXMFCACHE: home, TEXMFVAR: home },
				maxBuffer: 16 * 1024 * 1024,
			},
		);
	} catch (e) {
		if (e && typeof e === 'object' && 'stdout' in e) console.error(String(e.stdout).slice(-1300));
		throw new Error('LuaLaTeX 对照失败，请核对 TeX Live 的安装和上方日志。');
	}
	const [header, ...blocks] = readFileSync(join(home, 'lines.tsv'), 'utf8')
		.replaceAll('\r', '')
		.split('段落\n');
	assert.equal(blocks.length, samples.length);
	const [font, ...data] = (header ?? '').trim().split('\n');
	const [, name, em, space] = (font ?? '').split('\t');
	console.log(
		`${label}，${name}，字号 ${Number(em) / 65536} pt，自然空格 ${Number(space) / Number(em)} em`,
	);
	for (const row of data) {
		const [, ch, n] = row.split('\t');
		advances.set(Number(ch), Number(n) / Number(em));
	}
	advances.set(32, Number(space) / Number(em));
	const laid: { rows: Row[] }[] = [];
	let overfull = 0;
	for (const [k, block] of blocks.entries()) {
		const rows: Row[] = [];
		laid.push({ rows });
		const sample = samples[k];
		assert.ok(sample);
		const { text } = sample;
		let start = 0;
		const lines = block.trimEnd().split('\n');
		for (const [i, line] of lines.entries()) {
			const [, word, gaps, error] = line.split('\t');
			assert.ok(word && Number.isFinite(Number(error)), line);
			if (Number(error) > 0.05) overfull++;
			const shown = word.normalize('NFKC');
			const hyphen = shown.endsWith('-') && !text.startsWith(shown, start);
			const raw = hyphen ? shown.slice(0, -1) : shown;
			assert.equal(
				text.slice(start, start + raw.length),
				raw,
				`第 ${k + 1} 段次第 ${i + 1} 行无法拼回：${shown}`,
			);
			start += raw.length;
			if (text[start] === ' ') start++;
			if (i + 1 === lines.length) continue;
			const locations = gaps ? gaps.split(',').map((pair) => pair.split(':').map(Number)) : [];
			const offsets = Array.from(raw.matchAll(/ /gu), (item) => item.index);
			assert.equal(offsets.length, locations.length);
			const slots: [number, number][] = [];
			let total = 0;
			for (const [j, at] of offsets.entries()) {
				const [x, width] = locations[j] ?? [];
				assert.ok(x !== undefined && width !== undefined && Number.isFinite(x + width));
				if (ordinary(raw, at)) slots.push([x, x + (width * Number(space)) / Number(em)]);
				total += width;
			}
			rows.push({
				hyphen,
				weak: boundary(text, start).weak,
				ratio: locations.length ? total / locations.length : undefined,
				error: Number(error),
				slots,
			});
		}
		assert.equal(start, text.length);
	}
	const log = readFileSync(join(home, 'test.log'), 'utf8');
	const warnings = Array.from(log.matchAll(/Overfull \\hbox \(([\d.]+)pt too wide/gu)).filter(
		(m) => Number(m[1]) > (0.05 * Number(em)) / 65536,
	);
	console.log(`含末行超宽超过 0.05 em：行盒 ${overfull}，日志 ${warnings.length}`);
	assert.equal(warnings.length, overfull, 'Lua 行盒和 TeX 日志的超宽计数不同');
	return score(label, laid);
}
const ordinary = (text: string, at: number) =>
	/^[\p{L}\p{N}] [\p{L}\p{N}]$/u.test(text.slice(at - 1, at + 2));
const home = mkdtempSync(join(tmpdir(), 'paizi-latex-'));
try {
	copyFileSync(join(import.meta.dirname, 'latex.lua'), join(home, 'measure.lua'));
	console.log(execFileSync('lualatex', ['--version'], { encoding: 'utf8' }).split('\n')[0]);
	for (const [label, micro, extra] of [
		['LuaLaTeX', false, ''],
		['LuaLaTeX + microtype', true, ''],
		['另加应急伸展', true, String.raw`\setlength{\emergencystretch}{3em}`],
		['再统一句间空格', true, String.raw`\setlength{\emergencystretch}{3em}\frenchspacing`],
	] as const)
		results[label] = latex(home, label, micro, extra);
} finally {
	rmSync(home, { recursive: true, force: true });
}
const font: current.FontSource = {
	id: 'LMRoman10',
	measure(text, size) {
		let width = 0;
		for (const ch of text) {
			const advance = advances.get(ch.codePointAt(0) ?? -1);
			assert.ok(advance !== undefined, `缺字：${ch}`);
			width += advance;
		}
		return width * size;
	},
};
/** 只按写回串和字宽表累加位置，不读取求解器内部的坐标。样文都是单片段、单空格。 */
function locate(text: string, line: current.Line, size: number, origin: number) {
	const slots: [number, number][] = [];
	let x = origin,
		last = 0,
		k = 0;
	for (let i = line.start.offset; i < line.end.offset; i++) {
		const ch = text.charAt(i);
		if (i === line.end.offset - 1 && ch === ' ') break;
		while (k < line.runs.length && (line.runs[k]?.end.offset ?? 0) <= i) k++;
		const next = line.runs[k],
			run = next && next.start.offset <= i ? next : undefined;
		if (run?.start.offset === i) x += run.before;
		const left = x - last;
		last = run?.letter ?? 0;
		x += font.measure(ch, size) + last;
		if (ch === ' ') {
			x += run?.word ?? 0;
			if (ordinary(text, i)) slots.push([left / size, x / size]);
		}
	}
	if (line.hyphen) x += font.measure('-', size) - line.hyphen.outdent;
	const actual = x - origin - line.outdent;
	assert.ok(Math.abs(actual - line.used) < 0.02, `写回宽 ${actual}，计划宽 ${line.used}`);
	return { slots, error: (actual - line.available) / size };
}
const fixed: current.Line[][] = [];
for (const [name, lib] of Object.entries(engines)) {
	let shifted = 0;
	const laid: { rows: Row[] }[] = [],
		hyphenate = lib.createHyphenator(enUS);
	const size = 18,
		space = font.measure(' ', size);
	for (const text of english) {
		const prepared = lib.prepareParagraph([{ kind: 'text', text, size, font, lang: 'en' }], {
			hyphenate,
			...(name === '排字，不错缝' && { parameters: { latin: { riverShift: 0 } } }),
		});
		for (const w of widths) {
			const plan = lib.planParagraph(prepared, {
				widths: [(w - 2) * size, w * size],
				starts: [2 * size, 0],
			});
			if (name === '排字，不错缝') fixed.push(plan.lines);
			if (name === '排字') {
				const before = fixed[laid.length];
				assert.equal(plan.lines.length, before?.length);
				for (const [i, line] of plan.lines.entries()) {
					const base = before?.[i];
					assert.ok(base);
					assert.deepEqual(line.end, base.end, `第 ${laid.length + 1} 段次错缝改变了断点`);
					assert.equal(line.tracking, base.tracking);
					assert.equal(line.used, base.used);
					if (!isDeepStrictEqual(line.runs, base.runs)) {
						assert.equal(line.break, 'wrap', '末行不应重新分配空格');
						shifted++;
					}
				}
			}
			const rows = plan.lines.slice(0, -1).map((line, i) => ({
				hyphen: !!line.hyphen,
				weak: boundary(text, line.end.offset).weak,
				ratio: visibleSpace(text, line, space),
				...locate(text, line, size, i === 0 ? 2 * size : 0),
			}));
			laid.push({ rows });
		}
	}
	results[name] = score(name, laid);
	if (shifted) console.log(`${name}，重新分配空格的行数 ${shifted}`);
}
console.log(`${english.length} 段 × ${widths.length} 种栏宽，首行缩进 2 em`);
console.table(results);
console.table(white);
