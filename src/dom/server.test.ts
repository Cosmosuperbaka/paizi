import { expect, it } from 'vitest';
import { createTypesetter } from './index.ts';

it('没有页面的地方也能先建好，用到时才碰页面', () => {
	expect(typeof document).toBe('undefined');
	expect(Object.keys(createTypesetter())).toEqual([
		'typeset',
		'suspend',
		'reset',
		'watch',
		'inspect',
	]);
});
