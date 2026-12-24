import { describe, expect, it } from 'vitest';
import { defaults } from '../src/index.ts';
import { Interview, overrides, type Side, snippet, type Trait, traits } from './preference.ts';

/** 按一个固定的口味答完，返回问了几次与得出的偏好。 */
function sit(taste: (trait: Trait, side: Side, again: boolean) => boolean) {
	const interview = new Interview();
	for (let i = 0; interview.current; i++) {
		if (i > 100) throw new Error('问不完');
		const { trait, side, again } = interview.current;
		interview.answer(taste(trait, side, again));
	}
	return { asked: interview.asked, preference: interview.preference };
}
const words = traits[0] as Trait;

describe('盲选', () => {
	it('每一处两边各问一次；都选默认就到此为止', () => {
		const { asked, preference } = sit(() => false);
		expect(asked).toBe(traits.length * 2);
		expect(preference.size).toBe(0);
	});
	it('赢过默认的换一段再问，两次都选它才算', () => {
		const steady = sit((trait, side) => trait === words && side === 'more');
		expect(steady.asked).toBe(traits.length * 2 + 1);
		expect([...steady.preference]).toEqual([[words, 'more']]);
		const wavering = sit((trait, side, again) => trait === words && side === 'more' && !again);
		expect(wavering.asked).toBe(traits.length * 2 + 1);
		expect(wavering.preference.size).toBe(0);
	});
	it('两边都胜过默认说明没有一贯的偏好，不再追问', () => {
		const { asked, preference } = sit((trait) => trait === words);
		expect(asked).toBe(traits.length * 2);
		expect(preference.size).toBe(0);
	});
	it('同一处的两次不会挨着问', () => {
		for (let i = 0; i < 50; i++) {
			const interview = new Interview();
			let last: Trait | undefined;
			while (interview.current) {
				const { trait } = interview.current;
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
		const chosen = new Map<Trait, Side>([
			[traits[1] as Trait, 'less'],
			[traits[2] as Trait, 'less'],
		]);
		expect(snippet(overrides(chosen))).toBe(`createTypesetter({
	parameters: {
		squeeze: [0.25, 0.3, 0.65, 2],
		protrusion: 0
	}
});`);
	});
});
