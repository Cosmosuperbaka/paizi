import { createTypesetter, type Typesetter } from '../src/dom/index.ts';
import type { ParameterOverrides, Plan } from '../src/index.ts';
import { find } from './find.ts';
import { passages } from './passages.ts';
import { Interview, overrides, type Question, shuffle, snippet, traits } from './preference.ts';

/** 一个问题：同一段话、同一个宽度，默认和偏法各排一遍。 */
interface Round {
	text: string;
	measure: number;
	leaning: Typesetter;
}
/** 最宽排多少字；再窄几档试试，挑两种排法差得最明显的。 */
const WIDEST = 23,
	NARROWER = [0, 0.5, 1, 1.5, 2];
/** 差到这个数才算看得出来，相当于有一行断在不同的地方。 */
const VISIBLE = 1;

/** 两种排法在读者眼里差多少：断在不同地方的行最显眼，其次是行缘与间距。 */
function difference(a: Plan, b: Plan) {
	let score = 0;
	for (const [i, { end, natural, available }] of a.lines.entries()) {
		const other = b.lines[i];
		if (!other || end.offset !== other.end.offset) score += 1;
		else score += Math.min(1, (Math.abs(natural - other.natural) / available) * 20);
	}
	return score;
}

/**
 * 盲选：不说哪一种是怎么排的，让人挑看着舒服的。
 * apply 把得出的参数用到上面的对照里。
 */
export function mountChoose(
	root: HTMLElement,
	hyphenate: (word: string) => readonly number[],
	apply: (parameters: ParameterOverrides) => void,
) {
	const intro = find('.intro', root),
		round = find('.round', root),
		result = find('.result', root),
		pair = find('.pair', root),
		rehearsal = find('.rehearsal', root),
		count = find('.count', root),
		progress = find<HTMLProgressElement>('progress', root);
	const make = (parameters: ParameterOverrides = {}) => createTypesetter({ hyphenate, parameters });
	const standard = make();
	let interview = new Interview(),
		used = new Set<string>(),
		answers: [HTMLElement, boolean][] = [],
		stop = () => {},
		chosen: ParameterOverrides = {};

	const paragraph = (text: string) => {
		const p = document.createElement('p');
		p.textContent = text;
		return p;
	};
	/** 先在看不见的地方试排，找出差别最大的一段。没用过的先试，差别都太小再回头用用过的。 */
	function rehearse({ choices }: Question): Round | undefined {
		const leaning = make(overrides(choices)),
			sample = choices[0]?.[0].sample ?? 'prose',
			size = Number.parseFloat(getComputedStyle(pair).fontSize),
			widest = Math.min(WIDEST, root.getBoundingClientRect().width / size),
			all = shuffle(passages[sample]);
		const lay = (typesetter: Typesetter, text: string, measure: number) => {
			const p = paragraph(text);
			rehearsal.style.inlineSize = `${measure}em`;
			rehearsal.replaceChildren(p);
			typesetter.typeset([p]);
			const plan = typesetter.inspect(p)?.plan;
			typesetter.reset([p]);
			return plan;
		};
		let best: Round | undefined,
			most = 0;
		for (const [i, text] of [
			...all.filter((one) => !used.has(one)),
			...all.filter((one) => used.has(one)),
		].entries()) {
			if (i > 3 && most >= VISIBLE) break;
			for (const narrower of NARROWER) {
				const measure = widest - narrower,
					a = lay(standard, text, measure),
					b = lay(leaning, text, measure);
				const score = a && b ? difference(a, b) : 0;
				if (score <= most) continue;
				most = score;
				best = { text, measure, leaning };
			}
		}
		rehearsal.replaceChildren();
		if (best) used.add(best.text);
		return best;
	}
	function ask({ text, measure, leaning }: Round) {
		const flip = Math.random() < 0.5;
		answers = ['甲', '乙'].map((name, i) => {
			const option = document.createElement('div'),
				title = document.createElement('h3');
			option.className = 'option';
			title.textContent = name;
			option.style.setProperty('--measure', `${measure}em`);
			option.append(title, paragraph(text));
			return [option, flip === (i === 0)];
		});
		pair.replaceChildren(...answers.map(([option]) => option));
		const stops = answers.map(([option, isLeaning]) =>
			(isLeaning ? leaning : standard).watch(option, 'p'),
		);
		stop = () => {
			for (const one of stops) one();
			stop = () => {};
		};
		count.textContent = `第 ${interview.asked + 1} 次`;
		progress.max = interview.total;
		progress.value = interview.asked;
	}
	function next() {
		stop();
		while (interview.current) {
			const next = rehearse(interview.current);
			if (next) return ask(next);
			// 在这个宽度上怎么都排得一样，不必拿去问。
			interview.answer(false);
		}
		finish();
	}
	function answer(which: 0 | 1 | undefined) {
		if (round.hidden) return;
		interview.answer(which !== undefined && (answers[which]?.[1] ?? false));
		next();
	}
	function show(part: HTMLElement) {
		for (const one of [intro, round, result]) one.hidden = one !== part;
	}
	function finish() {
		pair.replaceChildren();
		show(result);
		const { preference } = interview;
		chosen = overrides(preference);
		find('.verdict', root).textContent = preference.size
			? '有几处你的眼光和默认不一样：'
			: '你的眼光和默认一致，参数不用改。';
		find('.leanings', root).replaceChildren(
			...traits.flatMap((trait) => {
				const side = preference.get(trait);
				if (!side) return [];
				const term = document.createElement('dt'),
					detail = document.createElement('dd');
				term.textContent = trait.name;
				detail.textContent = trait[side].says;
				return [term, detail];
			}),
		);
		const code = find('.snippet', root);
		code.textContent = preference.size ? snippet(chosen) : '';
		for (const one of [code.parentElement, find('.copy', root), find('.apply', root)])
			if (one) one.hidden = !preference.size;
		find('.verdict', root).focus();
	}
	function start() {
		interview = new Interview();
		used = new Set();
		show(round);
		next();
		round.focus({ preventScroll: true });
		root.scrollIntoView();
	}

	for (const button of root.querySelectorAll('.start')) button.addEventListener('click', start);
	for (const [i, name] of ['.first', '.second'].entries())
		find(name, root).addEventListener('click', () => answer(i as 0 | 1));
	find('.neither', root).addEventListener('click', () => answer(undefined));
	find('.apply', root).addEventListener('click', () => apply(chosen));
	const copy = find('.copy', root);
	copy.addEventListener('click', async () => {
		await navigator.clipboard.writeText(snippet(chosen));
		copy.textContent = '已复制';
		setTimeout(() => {
			copy.textContent = '复制';
		}, 1500);
	});
	round.addEventListener('keydown', ({ key }) => {
		if (key === 'ArrowLeft') answer(0);
		else if (key === 'ArrowRight') answer(1);
	});
}
