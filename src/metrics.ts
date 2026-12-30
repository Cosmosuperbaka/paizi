import type { PrepareOptions, TextFragment } from './model.ts';

export type MeasureCache = NonNullable<PrepareOptions['measureCache']>;
export const cacheKey = ({ size, font }: TextFragment) => `${size}/${font.id}`;

/** 只有字宽失效时页面才应放弃这一段。调用方给错参数的异常仍需原样交给它。 */
export class MeasurementError extends RangeError {}

/** 有些笔画会伸出字框，所以不把坐标限制在 0 到 1 之间。 */
export function inkOf(style: TextFragment | undefined, char: string) {
	const ink = style?.ink?.[char];
	if (ink && (!Number.isFinite(ink[0]) || !Number.isFinite(ink[1]) || ink[1] < ink[0]))
		throw new MeasurementError('墨迹起止须为从左到右的有限数');
	return ink;
}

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
		const known = map.get(text);
		const value = known ?? style.font.measure(text, style.size);
		if (!Number.isFinite(value) || value < 0) throw new MeasurementError('字宽须为非负有限数');
		if (known === undefined) map.set(text, value);
		return value;
	};
}
export type Metrics = ReturnType<typeof metricsOf>;
