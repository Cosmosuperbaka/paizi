// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { track } from './resize.ts';

/** 正看着的元素和上次报的宽度、它们眼下的宽度、开始看过谁，和等着的下一帧。 */
const seen = new Map<Element, number | undefined>(),
	widths = new Map<Element, number>(),
	started: Element[] = [];
let frames: (() => void)[] = [],
	report = (_entries: unknown[]) => {};

beforeEach(() => {
	vi.stubGlobal(
		'ResizeObserver',
		class {
			constructor(callback: typeof report) {
				report = callback;
			}
			observe(element: Element) {
				seen.set(element, undefined);
				started.push(element);
			}
			unobserve(element: Element) {
				seen.delete(element);
			}
		},
	);
	vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
	vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterEach(() => {
	vi.unstubAllGlobals();
	frames = [];
});

/** 建一个段落，宽 100。 */
function wide() {
	const element = document.createElement('p');
	widths.set(element, 100);
	return element;
}
/** 改几个元素的宽度，过一帧。和浏览器一样，只报变了的，重新观察的也算。 */
function frame(...changes: [Element, number][]) {
	for (const [element, width] of changes) widths.set(element, width);
	for (const run of frames.splice(0)) run();
	const entries: unknown[] = [];
	for (const [target, last] of seen) {
		const width = widths.get(target);
		if (width === last) continue;
		seen.set(target, width);
		entries.push({ target, contentRect: { width, height: 10 } });
	}
	if (entries.length) report(entries);
}

it('一处一直在动，只停它和各处的整个范围；大小没变的别处不惊动，变了照常告诉', () => {
	const [head, busy, body, quiet] = [wide(), wide(), wide(), wide()],
		[moving, still, late] = [vi.fn(() => true), vi.fn(() => false), vi.fn(() => false)];
	const first = track(head, moving),
		second = track(body, still);
	first.add(busy);
	second.add(quiet);
	for (const width of [90, 80, 70, 60]) {
		frame([busy, width]);
		expect([...seen.keys()]).toEqual([quiet]);
	}
	expect(moving).toHaveBeenCalledTimes(4);
	expect(still).toHaveBeenCalledOnce();
	frame([quiet, 40]);
	expect(still).toHaveBeenCalledTimes(2);
	expect(seen.size).toBe(4);
	// 轮到别处动的时候，接着看的只有这次停下的。
	still.mockReturnValueOnce(true);
	frame([quiet, 30]);
	started.length = 0;
	frame();
	expect(new Set(started)).toEqual(new Set([head, body, quiet]));
	// 又来一处看着同一个范围，先收到眼下的大小。
	const third = track(body, late);
	frame([busy, 50]);
	expect(late).toHaveBeenCalledOnce();
	// 停着的时候不看了，下一帧不会再找回来；一处不看了，另一处照样收到。
	first.stop();
	third.stop();
	still.mockClear();
	frame([body, 90]);
	expect(new Set(seen.keys())).toEqual(new Set([body, quiet]));
	expect(still).toHaveBeenCalledOnce();
	expect(late).toHaveBeenCalledOnce();
	second.remove(quiet);
	expect([...seen.keys()]).toEqual([body]);
	second.stop();
	expect(seen.size).toBe(0);
});

it('不管先报到谁，都照开始的先后分发', () => {
	const [head, title, body, text] = [wide(), wide(), wide(), wide()],
		order: string[] = [];
	const first = track(head, () => order.push('先') > 0),
		second = track(body, () => order.push('后') < 0);
	first.add(title);
	second.add(text);
	frame();
	// 先开始的那处停过一次，重新观察以后排到了后面。
	frame();
	expect([...seen.keys()].indexOf(title)).toBeGreaterThan([...seen.keys()].indexOf(text));
	order.length = 0;
	frame([text, 80], [title, 80]);
	expect(order).toEqual(['先', '后']);
	first.stop();
	second.stop();
});

it('段落自己就是整个范围，不再跟踪它时照样看着范围', () => {
	const only = wide(),
		receive = vi.fn(() => false);
	const place = track(only, receive);
	place.add(only);
	place.remove(only);
	frame([only, 80]);
	expect(receive).toHaveBeenCalledOnce();
	place.stop();
	expect(seen.size).toBe(0);
});

it('一处出错也停到下一帧再看，报一次，不会每帧重报', () => {
	const [bad, good] = [wide(), wide()],
		errors = vi.fn(),
		receive = vi.fn(() => false),
		broken = vi.fn(() => {
			throw new Error('页面的函数出错');
		});
	vi.stubGlobal('reportError', errors);
	const stops = [track(wide(), broken), track(wide(), receive)];
	stops[0]?.add(bad);
	stops[1]?.add(good);
	frame([bad, 90]);
	expect(receive).toHaveBeenCalledOnce();
	expect([...seen.keys()]).toEqual([good]);
	for (let round = 0; round < 3; round++) frame();
	expect(errors).toHaveBeenCalledOnce();
	expect(seen.size).toBe(4);
	for (const { stop } of stops) stop();
});
