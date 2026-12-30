import { expect, it } from 'vitest';
import { createHyphenator } from './hyphenate.ts';
import { enUS } from './hyphens/en-us.ts';

const split = (word: string, options = {}) => {
	const points = createHyphenator(enUS, options)(word);
	return [0, ...points].map((start, i) => word.slice(start, points[i] ?? word.length)).join('-');
};

it('美式英语模式给出词典里的断点，大小写不影响结果', () => {
	expect(split('hyphenation')).toBe('hy-phen-ation');
	expect(split('typography')).toBe('ty-pog-ra-phy');
	expect(split('algorithm')).toBe('al-go-rithm');
	expect(split('Concatenation')).toBe('Con-cate-na-tion');
});
it('例外词优先于模式，没有连字符的例外词不断', () => {
	expect(split('declination')).toBe('dec-li-na-tion');
	expect(split('projects')).toBe('projects');
	const own = createHyphenator({ patterns: 'a1b', exceptions: 'xa-by' }, { min: 1 });
	expect(own('xaby')).toEqual([2]);
	expect(own('zzabzzz')).toEqual([3]);
});
it('短词不断，两端留足字母', () => {
	expect(split('river')).toBe('river');
	expect(split('river', { min: 5 })).toBe('river');
	expect(split('table', { min: 5 })).toBe('ta-ble');
	expect(split('hyphenation', { left: 3 })).toBe('hyphen-ation');
	expect(split('typography', { right: 4 })).toBe('ty-pog-raphy');
});
it('断词表只管自己的语言，中文段落里的英文照样断', () => {
	const hyphenate = createHyphenator(enUS);
	for (const lang of [undefined, '', 'en', 'en-GB', 'zh-CN', 'zh-Hant-TW', 'ja', 'ru', 'no_such!'])
		expect(hyphenate('typography', lang), lang).toEqual([2, 5, 7]);
	for (const lang of ['fr', 'de-AT', 'vi', 'zh-Latn'])
		expect(hyphenate('typography', lang), lang).toEqual([]);
	const own = createHyphenator({ patterns: 'a1b' }, { min: 1 });
	expect(own('zzabzzz', 'fr')).toEqual([3]);
});
it('模式取最大的数字，偶数压住奇数', () => {
	const own = createHyphenator({ patterns: 'b1c b2cd .a1b' }, { left: 1, right: 1, min: 1 });
	expect(own('abce')).toEqual([1, 2]);
	expect(own('abcd')).toEqual([1]);
});
it('拒绝负值、无穷或小数长度，模式下标与原文的 UTF-16 偏移一致', () => {
	for (const option of [{ left: -1 }, { right: -Infinity }, { min: 1.2 }])
		expect(() => createHyphenator({ patterns: 'a1b' }, option)).toThrow(RangeError);
	const own = createHyphenator({ patterns: '𐐨1b a1b .1a b1.' }, { left: 0, right: 0, min: 1 });
	expect(own('𐐨b')).toEqual([2]);
	expect(own('ab')).toEqual([1]);
	expect(own('İab')).toEqual([]);
});
