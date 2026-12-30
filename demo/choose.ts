import { createTypesetter, type Typesetter } from '../src/dom/index.ts';
import type { ParameterOverrides, Plan } from '../src/index.ts';
import { find } from './find.ts';
import { english, passages } from './passages.ts';
import {
	Interview,
	overrides,
	type Question,
	SpacingTrial,
	shuffle,
	snippet,
	spacingOnly,
	traits,
} from './preference.ts';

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
	const standard = make(),
		uniform = make({ latin: { riverShift: 0 } });
	let interview = new Interview(),
		trial: SpacingTrial | undefined,
		remaining: string[] = [],
		used = new Set<string>(),
		answers: [HTMLElement, boolean][] = [],
		stop = () => {},
		chosen: ParameterOverrides = {};

	const paragraph = (text: string) => {
		const p = document.createElement('p');
		if (trial) p.lang = 'en';
		p.textContent = text;
		return p;
	};
	const maxWidth = () =>
		Math.min(WIDEST, root.clientWidth / Number.parseFloat(getComputedStyle(pair).fontSize));
	function lay(typesetter: Typesetter, text: string, measure: number) {
		const p = paragraph(text);
		rehearsal.style.inlineSize = `${measure}em`;
		rehearsal.replaceChildren(p);
		typesetter.typeset([p]);
		const plan = typesetter.inspect(p)?.plan;
		typesetter.reset([p]);
		return plan;
	}
	/** 先在看不见的地方试排，找出差别最大的一段。没用过的先试，差别都太小再回头用用过的。 */
	function rehearse({ choices }: Question): Round | undefined {
		const leaning = make(overrides(choices)),
			sample = choices[0]?.[0].sample ?? 'prose',
			widest = maxWidth(),
			all = shuffle(passages[sample]);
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
	/** 按随机顺序拿第一组有差别的排法，不按消掉多少白缝来选样本。 */
	function compareSpacing() {
		const widest = maxWidth();
		while (remaining.length) {
			const text = remaining.pop();
			if (!text) break;
			for (const delta of shuffle(NARROWER)) {
				const measure = widest - delta;
				if (measure <= 0) continue;
				if (spacingOnly(lay(standard, text, measure), lay(uniform, text, measure))) {
					rehearsal.replaceChildren();
					return { text, measure, leaning: uniform };
				}
			}
		}
		rehearsal.replaceChildren();
		return undefined;
	}
	function ask({ text, measure, leaning }: Round) {
		const flip = trial?.order[trial.asked] ?? Math.random() < 0.5;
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
		const index = trial?.asked ?? interview.asked;
		count.textContent = trial
			? `英文词距　${index + 1} / ${trial.order.length}`
			: `第 ${index + 1} 次`;
		progress.max = trial?.order.length ?? interview.total;
		progress.value = index;
	}
	function next() {
		stop();
		if (trial) {
			const sample = trial.asked < trial.order.length && compareSpacing();
			if (sample) return ask(sample);
			return finish();
		}
		while (interview.current) {
			const next = rehearse(interview.current);
			if (next) return ask(next);
			// 在这个宽度上怎么都排得一样，不必拿去问。
			interview.answer(undefined);
		}
		finish();
	}
	function answer(which: 0 | 1 | undefined) {
		if (round.hidden) return;
		if (trial) {
			// 缩放或窄屏重排可能使这两份变得相同。如果没法验证，保留甲乙次序，换一段。
			const [a, b] = answers.map(
				([option, even]) => (even ? uniform : standard).inspect(find('p', option))?.plan,
			);
			if (spacingOnly(a, b)) trial.answer(which);
		} else interview.answer(which !== undefined && (answers[which]?.[1] ?? false));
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
		find('.verdict', root).textContent = trial
			? trial.asked
				? `共 ${trial.asked} 次有效对照。你选了 ${trial.shifted} 次错开白缝、${trial.even} 次行内均分，另有 ${trial.same} 次差不多。这轮只记录偏好，不改参数。`
				: '当前宽度下没有可比较的两份排法，试试换个宽度。'
			: preference.size
				? '这些设置更合你的眼光。'
				: '这轮没有看出稳定的偏好，可以沿用默认值。';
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
	function start(spacing: boolean) {
		interview = new Interview();
		trial = spacing ? new SpacingTrial() : undefined;
		remaining = spacing ? shuffle(english) : [];
		used = new Set();
		show(round);
		next();
		round.focus({ preventScroll: true });
		root.scrollIntoView();
	}

	for (const button of root.querySelectorAll('.start, .spacing'))
		button.addEventListener('click', () => start(button.classList.contains('spacing')));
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
