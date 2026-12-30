/**
 * 在外部标注上复核。只把 # text 交给引擎，等全部断点选定后才用词界和依存关系计数。
 *   node dev/ud.ts 语料目录 [--against=旧版/dist] [--holdout] [--budoux=本地模块目录]
 * 数据版本、文件名及限制见 docs/advances.md。脚本不下载或重发语料。
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { set } from '../fixtures/font.ts';
import { random } from '../fixtures/paragraph.ts';
import { enUS } from '../src/hyphens/en-us.ts';
import * as current from '../src/index.ts';
import { boundary, visibleSpace } from './readings.ts';

const {
	positionals: [dir],
	values,
} = parseArgs({
	allowPositionals: true,
	options: {
		against: { type: 'string' },
		holdout: { type: 'boolean' },
		budoux: { type: 'string' },
	},
});
if (!dir) throw new Error('请给出放有三份 UD 2.16 测试集的目录，文件名见 docs/advances.md');
type Engine = Pick<
	typeof current,
	'prepareParagraph' | 'planParagraph' | 'createHyphenator' | 'defaults'
>;
const previous: Engine | undefined = values.against
	? await import(pathToFileURL(resolve(values.against, 'index.js')).href)
	: undefined;
interface Parser {
	parse(text: string): string[];
}
const models:
	| undefined
	| {
			loadDefaultSimplifiedChineseParser(): Parser;
			loadDefaultTraditionalChineseParser(): Parser;
	  } = values.budoux ? createRequire(import.meta.url)(resolve(values.budoux)) : undefined;
const close = new Set([
	'det',
	'case',
	'clf',
	'fixed',
	'flat',
	'compound',
	'nummod',
	'aux',
	'mark',
	'cop',
]);

/** 按原句顺序逐个对齐实词和标点。略过组合词标题行及省略节点，遇到错位必报错。 */
function read(unit: string) {
	const id = unit.match(/^# sent_id = (.+)$/mu)?.[1];
	const text = unit.match(/^# text = (.+)$/mu)?.[1];
	if (!id || !text) throw new Error('缺少原句或编号');
	const tokens = unit
		.split(/\r?\n/u)
		.filter((row) => /^\d+\t/u.test(row))
		.map((row) => {
			const [index, form, , , , , head, relation] = row.split('\t');
			if (!form || !relation || !head) throw new Error(`${id} 词形或依存列不完整`);
			return {
				index: Number(index),
				form,
				head: Number(head),
				relation: relation.split(':')[0] ?? '',
			};
		});
	const bounds = new Set<number>(),
		links = new Set<number>();
	let at = 0;
	for (const [i, word] of tokens.entries()) {
		while (at < text.length && /\s/u.test(text.charAt(at))) at++;
		if (word.index !== i + 1 || !text.startsWith(word.form, at))
			throw new Error(`${id} 第 ${i + 1} 词与原文不符`);
		at += word.form.length;
		bounds.add(at);
		const next = tokens[i + 1];
		if (!next) continue;
		const dependent = word.head === next.index ? word : next.head === word.index ? next : undefined;
		if (dependent && close.has(dependent.relation)) links.add(at);
	}
	if (at !== text.length) throw new Error(`${id} 句尾有未对齐的原文`);
	return { text, bounds, links };
}

function measure(
	sentences: ReturnType<typeof read>[],
	han: boolean,
	widths: number[],
	engine: Engine,
	options?: (text: string) => current.PrepareOptions,
) {
	const hyphenate = engine.createHyphenator(enUS);
	return sentences.map(({ text, bounds, links }) => {
		const piece = set(text),
			em = piece.size,
			space = piece.font.measure(' ', em);
		const prepared = engine.prepareParagraph([{ ...piece, lang: han ? 'zh' : 'en' }], {
			hyphenate,
			...options?.(text),
		});
		const counts = {
			换行: 0,
			拆词: 0,
			邻接拆散: 0,
			孤字或尾短词: 0,
			可量: 0,
			松: 0,
			紧: 0,
			右空: 0,
			末行孤字: 0,
			溢出: 0,
		};
		for (const width of widths) {
			const plan = engine.planParagraph(prepared, { widths: em * width });
			for (const line of plan.lines) {
				if (!Number.isFinite(line.cost)) throw new Error('出现非有限行代价');
				if (line.overflow) counts.溢出++;
				if (line.break !== 'wrap') {
					if (line.orphan) counts.末行孤字++;
					continue;
				}
				counts.换行++;
				const end = line.end.offset,
					mark = boundary(text, end, bounds);
				if (mark.split) counts.拆词++;
				if (links.has(text.slice(0, end).trimEnd().length)) counts.邻接拆散++;
				if (han ? mark.stranded : mark.weak) counts.孤字或尾短词++;
				if (line.available - line.used > em * 0.75) counts.右空++;
				const x = han ? line.looseness * engine.defaults.hanGap : visibleSpace(text, line, space);
				if (x !== undefined) {
					counts.可量++;
					if (x > (han ? 0.05 : 1.5) + 1e-6) counts.松++;
					if (!han && x < 0.75 - 1e-6) counts.紧++;
				}
			}
		}
		return counts;
	});
}
type Row = ReturnType<typeof measure>[number];
function sum(rows: Row[]) {
	const counts = { ...rows[0] } as Row;
	for (const k of Object.keys(counts) as (keyof Row)[])
		counts[k] = rows.reduce((n, row) => n + row[k], 0);
	return counts;
}

/** 对同一句的全部栏宽一起有放回抽样。负值表示每千段次发生得更少。 */
function paired(before: Row[], after: Row[], widths: number) {
	const keys = ['拆词', '邻接拆散', '孤字或尾短词', '松', '紧', '右空', '末行孤字'] as const;
	return Object.fromEntries(
		keys.map((key) => {
			const diff = after.map((row, i) => row[key] - (before[i]?.[key] ?? 0)),
				n = diff.length,
				unit = 1000 / (n * widths);
			const { int } = random(20261230);
			const deltas = Array.from({ length: 2000 }, () => {
				let count = 0;
				for (let i = 0; i < n; i++) count += diff[int(n)] ?? 0;
				return count * unit;
			}).sort((a, b) => a - b);
			return [
				key,
				{
					减少的句子: diff.filter((v) => v < 0).length,
					增加的句子: diff.filter((v) => v > 0).length,
					每千段次差: (diff.reduce((a, b) => a + b, 0) * unit).toFixed(1),
					区间: `[${deltas[49]?.toFixed(1)}, ${deltas[1949]?.toFixed(1)}]`,
				},
			];
		}),
	);
}
/** 短语模型只用于替换分词。不改变可用宽度、字宽、禁则或代价。 */
function adapter(parse: (text: string) => string[]) {
	return {
		*segment(text: string) {
			let index = 0;
			for (const segment of parse(text)) {
				if (!segment || !text.startsWith(segment, index)) throw new Error('分段结果与原文不符');
				yield { index, segment };
				index += segment.length;
			}
			if (index !== text.length) throw new Error('分段漏掉原文末尾');
		},
	};
}

/** 短语越长，候选越少。分开报候选数、落进词里的候选数和最长一段的物理宽度。 */
function chunks(sentences: ReturnType<typeof read>[], parse: (text: string) => string[]) {
	const lengths: number[] = [];
	let cuts = 0,
		inner = 0,
		linked = 0;
	const words = adapter(parse);
	for (const { text, bounds, links } of sentences) {
		const { font, size } = set(text);
		let longest = 0;
		for (const { index, segment } of words.segment(text)) {
			longest = Math.max(longest, font.measure(segment, size) / size);
			if (!index) continue;
			cuts++;
			if (boundary(text, index, bounds).split) inner++;
			if (links.has(text.slice(0, index).trimEnd().length)) linked++;
		}
		lengths.push(longest);
	}
	lengths.sort((a, b) => a - b);
	return {
		候选: cuts,
		落在词内: inner,
		拆散邻接: linked,
		最长块P90: lengths[Math.floor(lengths.length * 0.9)]?.toFixed(1),
		含超十二字宽块: lengths.filter((w) => w > 12 + 1e-6).length,
	};
}

for (const name of values.holdout ? ['zh_gsdsimp'] : ['zh_gsdsimp', 'zh_pud', 'en_pud']) {
	const han = name.startsWith('zh'),
		widths = han ? [12, 16, 20, 24, 32] : [16, 20, 24, 31, 40];
	const file = `${name}-ud-${values.holdout ? 'dev' : 'test'}.conllu`;
	const sentences = readFileSync(resolve(dir, file), 'utf8')
		.trim()
		.split(/\r?\n\r?\n/u)
		.map(read);
	if (sentences.length !== (name === 'zh_gsdsimp' ? 500 : 1000))
		throw new Error(`${name} 句数有变，请核对版本`);
	console.log(
		`${file}，${sentences.length} 句，${widths.join('、')} em，${sentences.reduce((n, s) => n + s.links.size, 0) * widths.length} 处目标邻接`,
	);
	const parser =
		han && models
			? name === 'zh_pud'
				? models.loadDefaultTraditionalChineseParser()
				: models.loadDefaultSimplifiedChineseParser()
			: undefined;
	const parse = parser?.parse.bind(parser);
	if (parse)
		console.table({
			BudouX: chunks(sentences, parse),
			'排字 phrases': chunks(sentences, current.phrases),
		});
	const before = previous && measure(sentences, han, widths, previous),
		after = measure(sentences, han, widths, current);
	console.table({
		...(before && { 旧版: sum(before) }),
		...(parse && {
			替换分词: sum(measure(sentences, han, widths, current, () => ({ words: adapter(parse) }))),
			// 独立保留词界。模型猜出的短语只按普通虚词的权重保护，长过半栏还会衰减。
			另加短语: sum(
				measure(sentences, han, widths, current, (text) => ({
					terms: parse(text),
					parameters: { han: { term: current.defaults.proclitic } },
				})),
			),
		}),
		排字: sum(after),
	});
	if (before) console.table(paired(before, after, widths.length));
}
