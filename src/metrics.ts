import type { PrepareOptions, TextFragment } from './model.ts';

export type MeasureCache = NonNullable<PrepareOptions['measureCache']>;
export const cacheKey = ({ size, font }: TextFragment) => `${size}/${font.id}`;

/** 量宽的唯一入口。结果按字体标识与字号缓存，渲染端复核后可以直接改写缓存。 */
export function metricsOf(cache: MeasureCache) {
	const maps = new Map<TextFragment, Map<string, number>>();
	return (text: string, style: TextFragment) => {
		let map = maps.get(style);
		if (!map) {
			const key = cacheKey(style);
			map = cache.get(key) ?? new Map();
			cache.set(key, map);
			maps.set(style, map);
		}
		let value = map.get(text);
		if (value === undefined) {
			value = style.font.measure(text, style.size);
			map.set(text, value);
		}
		return value;
	};
}
export type Metrics = ReturnType<typeof metricsOf>;
