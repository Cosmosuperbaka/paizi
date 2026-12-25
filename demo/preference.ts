import type { ParameterOverrides } from '../src/index.ts';

/** 读者口味不一的一处，默认的两边各有一种偏法。 */
export interface Trait {
	name: string;
	/** 哪种样文才看得出差别。 */
	sample: 'prose' | 'mixed';
	less: Lean;
	more: Lean;
}
interface Lean {
	says: string;
	parameters: ParameterOverrides;
}
export type Side = 'less' | 'more';

export const traits: readonly Trait[] = [
	{
		name: '断在词里',
		sample: 'prose',
		less: {
			says: '各行匀称要紧，词拆开也行',
			parameters: { insideWord: 0.02, enclitic: 0, proclitic: 0, unpaused: 0 },
		},
		more: {
			says: '词尽量不拆，字松一点也行',
			parameters: { insideWord: 0.4, enclitic: 0.15, proclitic: 0.15, unpaused: 0.03 },
		},
	},
	{
		name: '收标点',
		sample: 'prose',
		less: {
			says: '标点的空白尽量留足',
			parameters: { squeeze: [0.25, 0.3, 0.65, 2] },
		},
		more: {
			says: '标点多收一点，好让一行多放一个字',
			parameters: { squeeze: [0.25, 0.015, 0.03, 0.1] },
		},
	},
	{
		name: '行首行尾的标点',
		sample: 'prose',
		less: { says: '留在版心里，不推出去', parameters: { protrusion: 0 } },
		more: { says: '再推出去一点，像挂在外面', parameters: { protrusion: 1.8 } },
	},
	{
		name: '中西之间',
		sample: 'mixed',
		less: { says: '窄一点', parameters: { mixedGap: 0.12, mixedMin: 0.08 } },
		more: { says: '宽一点', parameters: { mixedGap: 0.28, mixedMin: 0.16 } },
	},
];

/** 某一处偏向某一边。 */
export type Choice = readonly [Trait, Side];
/** 拿一种偏法和默认比一次。 */
export interface Question {
	/** 偏在哪几处；最后整套核对时才不止一处。 */
	choices: readonly Choice[];
	/** 头一回问、赢过默认以后换一段再问、几处合在一起核对。 */
	round: 'first' | 'again' | 'whole';
}

export function shuffle<T>(source: readonly T[], random: () => number = Math.random) {
	const list = [...source];
	for (let i = list.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[list[i], list[j]] = [list[j] as T, list[i] as T];
	}
	return list;
}

/**
 * 每一处先拿两种偏法各和默认比一次。只有一边赢过默认，才换一段再问，两次都选它才算数。
 * 处数一多，随手乱点也总有一处能碰上，所以最后把得出的几处合成一套，再和默认比两次，
 * 有一次选了默认就全部作罢。
 */
export class Interview {
	private queue: Question[];
	private readonly won = new Map<Trait, Side[]>();
	private readonly settled = new Map<Trait, Side>();
	asked = 0;

	constructor(random: () => number = Math.random, list: readonly Trait[] = traits) {
		const first = shuffle(list, random).map(
			(trait): Choice => [trait, random() < 0.5 ? 'less' : 'more'],
		);
		// 另一边照同样的次序再走一轮，同一处的两次就不会挨着。
		const second = first.map(([trait, side]): Choice => [trait, side === 'less' ? 'more' : 'less']);
		this.queue = [...first, ...second].map((choice) => ({ choices: [choice], round: 'first' }));
	}
	get current() {
		return this.queue[0];
	}
	get total() {
		return this.asked + this.queue.length;
	}
	/** 选了偏离默认的那一种才算赢；选默认、看不出差别都不算。 */
	answer(leaning: boolean) {
		const question = this.queue.shift();
		if (!question) return;
		this.asked++;
		const { choices, round } = question;
		if (round === 'whole') {
			if (leaning) return;
			this.settled.clear();
			this.queue = [];
			return;
		}
		const [trait, side] = choices[0] as Choice;
		if (round === 'again') {
			if (leaning) this.settled.set(trait, side);
		} else {
			const won = this.won.get(trait) ?? [];
			if (leaning) won.push(side);
			this.won.set(trait, won);
			const [only] = won;
			if (only && won.length === 1 && !this.queue.some((next) => next.choices[0]?.[0] === trait))
				this.queue.push({ choices: [[trait, only]], round: 'again' });
		}
		if (this.queue.length || !this.settled.size) return;
		// 样文按排在最前面的那一处来挑，第二次倒过来，两次就看得到不同的地方。
		const whole = [...this.settled];
		this.queue = [whole, whole.toReversed()].map((choices) => ({ choices, round: 'whole' }));
	}
	/** 和默认不同的那几处。答完才作数。 */
	get preference(): ReadonlyMap<Trait, Side> {
		return this.settled;
	}
}

export function overrides(preference: Iterable<Choice>): ParameterOverrides {
	return Object.assign({}, ...[...preference].map(([trait, side]) => trait[side].parameters));
}
/** 可以直接贴进代码里的写法。 */
export function snippet(parameters: ParameterOverrides) {
	const body = JSON.stringify({ parameters }, null, '\t').replace(/"(\w+)":/g, '$1:');
	// 数组写在一行。
	return `createTypesetter(${body.replace(/\[[^\]]*\]/g, (list) => list.replace(/\s+/g, ' ').replace('[ ', '[').replace(' ]', ']'))});`;
}
