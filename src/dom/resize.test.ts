// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { observe, unobserve } from './resize.ts';

/** 正看着的元素、它们眼下的宽度，和等着的下一帧。 */
const seen = new Set<Element>(),
	widths = new Map<Element, number>();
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
				seen.add(element);
			}
			unobserve(element: Element) {
				seen.delete(element);
			}
			disconnect() {
				seen.clear();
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

/** 建两个段落，宽 100 和 50。 */
function pair() {
	const [one, two] = [document.createElement('p'), document.createElement('p')];
	widths.set(one, 100).set(two, 50);
	return [one, two] as const;
}
/** 改一段的宽度，过一帧。重新观察以后，看着的全都会再报一遍。 */
function frame(element: Element, width: number) {
	widths.set(element, width);
	for (const run of frames.splice(0)) run();
	report(
		[...seen].map((target) => ({
			target,
			contentRect: { width: widths.get(target), height: 10 },
		})),
	);
}

it('一处一直在动，大小没变的别处不惊动；变了照常告诉，新来的先收到眼下的大小', () => {
	const [busy, quiet] = pair(),
		[moving, still, late] = [vi.fn(() => true), vi.fn(() => false), vi.fn(() => false)];
	observe(busy, moving);
	observe(quiet, still);
	for (const width of [90, 80, 70, 60]) frame(busy, width);
	expect(moving).toHaveBeenCalledTimes(4);
	expect(still).toHaveBeenCalledOnce();
	frame(quiet, 40);
	expect(still).toHaveBeenCalledTimes(2);
	observe(quiet, late);
	frame(busy, 60);
	expect(late).toHaveBeenCalledOnce();
	unobserve(busy, moving);
	for (const receive of [still, late]) unobserve(quiet, receive);
	expect(seen.size).toBe(0);
});

it('一处出错也停到下一帧再看，报一次，不会每帧重报', () => {
	const [bad, good] = pair(),
		errors = vi.fn(),
		receive = vi.fn(() => false),
		broken = vi.fn(() => {
			throw new Error('页面的函数出错');
		});
	vi.stubGlobal('reportError', errors);
	observe(bad, broken);
	observe(good, receive);
	frame(bad, 90);
	expect(receive).toHaveBeenCalledOnce();
	expect(seen.size).toBe(0);
	for (let round = 0; round < 3; round++) frame(bad, 90);
	expect(errors).toHaveBeenCalledOnce();
	expect(seen.size).toBe(2);
	unobserve(bad, broken);
	unobserve(good, receive);
});
