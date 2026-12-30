import { describe, expect, it } from 'vitest';
import { straightRivers } from './readings.ts';

describe('跨行白缝的独立测量', () => {
	const blank = (...slots: [number, number][]) => ({ slots });
	it('贯穿五行的同一块空白只计一次宽度', () => {
		const rows = Array.from({ length: 5 }, () => blank([1, 1.2]));
		expect(straightRivers([{ rows }])).toEqual({
			三行组: 3,
			三行白缝: 3,
			三行共宽: 0.6,
			四行白缝: 2,
			去重共宽: 0.2,
		});
	});
	it('四行部分重叠只扣共同的部分，短于门槛也计宽，断开后分别计算', () => {
		const rows = [blank([0, 0.3]), blank([0, 0.6]), blank([0, 0.6]), blank([0.25, 0.5])];
		const sample = straightRivers([{ rows: [...rows, blank(), ...rows] }]);
		expect(sample.三行共宽).toBe(1.1);
		expect(sample.四行白缝).toBe(0);
		expect(sample.去重共宽).toBe(1);
		expect(straightRivers([{ rows: rows.slice(0, 2) }, { rows: rows.slice(2) }]).去重共宽).toBe(0);
	});
});
