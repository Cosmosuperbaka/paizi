import { describe, expect, it } from 'vitest';
import { defaults } from '../src/index.ts';
import {
	type Choice,
	Interview,
	overrides,
	type Question,
	type Side,
	snippet,
	type Trait,
	traits,
} from './preference.ts';

/** 答完一轮，返回问过的问题与得出的偏好。 */
function sit(answer: (question: Question) => boolean, random?: () => number) {
	const interview = new Interview(random),
		asked: Question[] = [];
	while (interview.current) {
		if (asked.length > 100) throw new Error('问不完');
		asked.push(interview.current);
		interview.answer(answer(interview.current));
	}
	expect(interview.asked).toBe(asked.length);
	return { asked, preference: [...interview.preference] };
}
const words = traits[0] as Trait,
	points = traits[1] as Trait;
/** 这一问里有没有偏向这一边的。 */
const leans = ({ choices }: Question, trait: Trait, side?: Side) =>
	choices.some((choice) => choice[0] === trait && (!side || choice[1] === side));

describe('盲选', () => {
	it('每一处两边各问一次；都选默认就到此为止', () => {
		const { asked, preference } = sit(() => false);
		expect(asked).toHaveLength(traits.length * 2);
		expect(preference).toEqual([]);
	});
	it('赢过默认的换一段再问，两次都选它才算', () => {
		const steady = sit((question) => leans(question, words, 'more'));
		expect(steady.asked).toHaveLength(traits.length * 2 + 3);
		expect(steady.preference).toEqual([[words, 'more']]);
		const wavering = sit(
			(question) => leans(question, words, 'more') && question.round !== 'again',
		);
		expect(wavering.asked).toHaveLength(traits.length * 2 + 1);
		expect(wavering.preference).toEqual([]);
	});
	it('最后几处合成一套再比两次，有一次选了默认就作罢', () => {
		const taste = (question: Question) =>
			leans(question, words, 'more') || leans(question, points, 'less');
		const { asked, preference } = sit(taste);
		const whole = asked.filter(({ round }) => round === 'whole').map(({ choices }) => choices);
		expect(whole).toHaveLength(2);
		expect(whole[0]).toHaveLength(2);
		expect(whole[1]).toEqual(whole[0]?.toReversed());
		expect(new Map(preference)).toEqual(new Map(whole[0]));
		for (const wrong of [0, 1]) {
			let seen = 0;
			const doubtful = sit((question) =>
				question.round === 'whole' ? seen++ !== wrong : taste(question),
			);
			expect(doubtful.preference).toEqual([]);
			expect(seen).toBe(wrong + 1);
		}
	});
	it('两边都胜过默认说明没有一贯的偏好，不再追问', () => {
		const { asked, preference } = sit((question) => leans(question, words));
		expect(asked).toHaveLength(traits.length * 2);
		expect(preference).toEqual([]);
	});
	it('随手乱点，六次里至多一次会得出偏好', () => {
		let state = 7;
		const random = () => {
			state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
			return state / 0x1_0000_0000;
		};
		const total = 4000;
		let mistaken = 0;
		for (let i = 0; i < total; i++)
			if (sit(() => random() < 0.5, random).preference.length) mistaken++;
		expect(mistaken / total).toBeLessThan(0.19);
	});
	it('同一处的两次不会挨着问', () => {
		for (let i = 0; i < 50; i++) {
			const interview = new Interview();
			let last: Trait | undefined;
			while (interview.current) {
				const trait = interview.current.choices[0]?.[0];
				expect(trait).not.toBe(last);
				last = trait;
				interview.answer(false);
			}
		}
	});
	it('两种偏法都和默认不同，参数名都认得', () => {
		for (const { name, less, more } of traits)
			for (const { parameters } of [less, more])
				for (const [key, value] of Object.entries(parameters)) {
					const standard = defaults[key as keyof typeof defaults];
					expect(standard, `${name} ${key}`).toBeDefined();
					expect(standard, `${name} ${key}`).not.toEqual(value);
				}
	});
	it('写成可以贴进代码的参数', () => {
		const chosen: Choice[] = [
			[points, 'less'],
			[traits[2] as Trait, 'less'],
		];
		expect(snippet(overrides(chosen))).toBe(`createTypesetter({
	parameters: {
		squeeze: [0.25, 0.3, 0.65, 2],
		protrusion: 0
	}
});`);
	});
});
