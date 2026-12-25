/** biome-ignore-all lint/style/noNonNullAssertion: 列下标由同一次切分或已检查的区间给出。 */
import type { Plan, Position } from './model.ts';

const number = (n: number) => Number(n.toFixed(2));
const signed = (n: number) => `${n > 0 ? '+' : ''}${number(n)}`;
const marks = { wrap: '↵', source: '⏎', end: '¶' };
const symbols = { atom: '▣', break: '↲', opportunity: '¦' };

/** 每条物理行输出一行：原文加间距标记，后面跟宽度与代价。空白和控制符用可见记号表示。 */
export function explain(plan: Plan): string {
	const offsets = [0];
	const source = plan.fragments
		.map((f) => {
			const value =
				f.kind === 'text'
					? f.text
					: f.kind === 'edge'
						? f.side === 'start'
							? '‹'
							: '›'
						: symbols[f.kind];
			offsets.push(offsets.at(-1)! + value.length);
			return value;
		})
		.join('');
	const at = (p: Position) => offsets[p.fragment]! + p.offset;
	return plan.lines
		.map((line) => {
			const notes = new Map<number, string>();
			const note = (index: number, text: string) =>
				notes.set(index, (notes.get(index) ?? '') + text);
			for (const run of line.runs) {
				note(
					at(run.start),
					`〔${run.fullWidth ? '全' : ''}${run.unkerned ? '窄' : ''}${run.before ? `前${signed(run.before)}` : ''}`,
				);
				note(
					at(run.end),
					`${run.letter ? `字${signed(run.letter)}` : ''}${run.word ? `词${signed(run.word)}` : ''}〕`,
				);
			}
			let body = '';
			const end = at(line.end);
			for (let i = at(line.start); i <= end; i++) {
				body += notes.get(i) ?? '';
				if (i < end)
					body += source
						.charAt(i)
						.replace(/[\t\r\n\f]/gu, '␣')
						.replaceAll(' ', '␠')
						.replace(/[\u200b\u2060\ufeff\u00ad]/gu, '¦');
			}
			const squeeze = line.compression.some(Boolean)
				? `  挤 ${line.compression.map(number).join('/')}`
				: '';
			return (
				`${body}${line.hyphen ? '‐' : ''}${marks[line.break]}` +
				`  ${number(line.natural)}/${number(line.available)}` +
				`  松 ${signed(line.looseness)}${squeeze}  价 ${number(line.cost + line.pairCost)}` +
				(line.overflow ? `  溢 ${number(line.overflow)}` : '') +
				(line.orphan ? '  孤字' : '') +
				(line.rules.length ? `  ${line.rules.join('、')}` : '')
			);
		})
		.join('\n');
}
