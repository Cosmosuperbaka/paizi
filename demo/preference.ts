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
		name: '行缘的标点',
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

export interface Question {
	trait: Trait;
	side: Side;
	/** 赢过一次默认，换一段再问一次。 */
	again: boolean;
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
 * 每一处先拿两种偏法各和默认比一次。只有一边赢过默认，才换一段再问，两次都选它才算数：
 * 只看一次，随手一点也会变成偏好。
 */
export class Interview {
	private readonly queue: Question[];
	private readonly won = new Map<Trait, Side[]>();
	private readonly settled = new Map<Trait, Side>();
	asked = 0;

	constructor(random: () => number = Math.random, list: readonly Trait[] = traits) {
		const first = shuffle(list, random).map((trait) => ({
			trait,
			side: random() < 0.5 ? ('less' as const) : ('more' as const),
			again: false,
		}));
		// 另一边照同样的次序再走一轮，同一处的两次就不会挨着。
		this.queue = [
			...first,
			...first.map((one) => ({ ...one, side: one.side === 'less' ? 'more' : 'less' }) as const),
		];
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
		const { trait, side, again } = question;
		if (again) {
			if (leaning) this.settled.set(trait, side);
			return;
		}
		const won = this.won.get(trait) ?? [];
		if (leaning) won.push(side);
		this.won.set(trait, won);
		const [only] = won;
		if (only && won.length === 1 && !this.queue.some((next) => next.trait === trait))
			this.queue.push({ trait, side: only, again: true });
	}
	/** 和默认不同的那几处。 */
	get preference(): ReadonlyMap<Trait, Side> {
		return this.settled;
	}
}

export function overrides(preference: ReadonlyMap<Trait, Side>): ParameterOverrides {
	return Object.assign({}, ...[...preference].map(([trait, side]) => trait[side].parameters));
}
/** 可以直接贴进代码里的写法。 */
export function snippet(parameters: ParameterOverrides) {
	const body = JSON.stringify({ parameters }, null, '\t').replace(/"(\w+)":/g, '$1:');
	// 数组写在一行。
	return `createTypesetter(${body.replace(/\[[^\]]*\]/g, (list) => list.replace(/\s+/g, ' ').replace('[ ', '[').replace(' ]', ']'))});`;
}
