import type { Layout } from './layout.ts';
import { track } from './resize.ts';

const margin = 480;
const firstBatch = 24;
/** 远处的段落最多等多少毫秒。页面上一直有动画时，等不到一段真正的空闲。 */
const patience = 250;

interface Engine {
	batch(elements: Iterable<HTMLElement>, retry: (element: HTMLElement) => void): void;
	/** 开始与停止跟踪。几处都跟踪着同一段时，最后一处停了才还原。 */
	hold(element: HTMLElement): void;
	free(elements: Iterable<HTMLElement>): void;
	/** 上次处理以后，页面改过这一段的内容。 */
	changed(element: HTMLElement): boolean;
	/** 先交还给浏览器折行，等着重排。 */
	expire(element: HTMLElement): void;
	/** 上一次排这一段时的宽高。 */
	size(element: HTMLElement): { width: number; height?: number; stale?: boolean } | undefined;
	/** 段内的图片、公式换了大小。 */
	resized(element: HTMLElement): boolean;
	/** 旁边的浮动和排的时候不一样了的段落。float 是刚出现或刚变了大小的浮动。 */
	moved(elements: Iterable<HTMLElement>, float?: Element): HTMLElement[];
	/** 按这些字体量过的字宽全部作废，返回里面有字要用它们画的段落。 */
	forget(elements: Iterable<HTMLElement>, faces: readonly FontFace[]): HTMLElement[];
}
const own = '.pz-run,.pz-break,.pz-pin,.pz-rows';
/**
 * 计算样式里的内边距与边框是原值，版面把它们各自取整到 1/64 像素，左右四处合起来差不到 1/16，
 * 不算变。
 */
const differs = (a: number, b: number) => Math.abs(a - b) > 1 / 16;

/** 等着排的段落。budget 是一次最多占用几毫秒，limit 是照这个时间一次能排多少字。 */
interface Lane {
	queue: Set<HTMLElement>;
	budget: number;
	limit: number;
}

export function watch(
	root: Document | ShadowRoot | HTMLElement,
	selector: string,
	layout: Layout,
	engine: Engine,
) {
	if ((root.ownerDocument ?? root) !== document)
		throw new TypeError('paizi：watch 只能跟踪当前窗口的文档，别的窗口要在它自己的脚本里调用。');
	// 先验证选择器。选择器有误时还没有注册观察器，不会留下无人能停止的跟踪。
	const initial = root.querySelectorAll<HTMLElement>(selector);
	const { batch } = engine;
	const floats = (element: Element) => layout.style(element).cssFloat !== 'none';
	const managed = new Map<HTMLElement, { near?: boolean }>();
	/** 视口附近的赶着排，每帧做一点；远处的等空闲。 */
	const urgent: Lane = { queue: new Set(), budget: 8, limit: 600 },
		idle: Lane = { queue: new Set(), budget: 16, limit: 600 };
	/** 范围本身。它的高度变了，里面的段落离浮动的远近就可能变了。 */
	const whole =
		root instanceof Document ? root.body : root instanceof ShadowRoot ? root.host : root;
	/** 这一帧里改了内容、已经当场重排过的段落。 */
	const fresh = new Set<HTMLElement>();
	const { fonts } = root.ownerDocument ?? document;
	/** 已经知道到了的字体。要一直拿着：WebKit 会回收没人拿着的字体对象，再取时换成新的，就认不出来了。 */
	const arrived = new Set<FontFace>();
	let stopped = false,
		frame = 0,
		timer = 0,
		next = 0,
		/** 远处的从什么时候开始等。 */
		since = 0,
		/** 正等着字体到齐。 */
		loading = false,
		/** 这次回调里动过段落。 */
		moving = false;
	function run(lane: Lane) {
		const { queue, budget, limit } = lane,
			elements: HTMLElement[] = [];
		let length = 0;
		for (const element of queue) {
			queue.delete(element);
			elements.push(element);
			// 每段自己也有开销，按二十个字算。
			length += element.textContent.length + 20;
			if (length >= limit) break;
		}
		const start = performance.now();
		batch(elements, retry);
		const elapsed = performance.now() - start;
		// 每批都要重排一次页面，这份开销和排几段无关，长页面里尤其大。没有超时就继续加量，
		// 按比例折算会越缩越小，时间全花在重排上。
		lane.limit =
			elapsed > budget
				? (length * budget) / elapsed
				: Math.min(8000, Math.max(limit, length * 1.5));
		schedule();
	}
	function schedule() {
		if (stopped) return;
		// Safari 的字体到了也不发通知，只能等它说都到齐了。
		if (!loading && fonts.status === 'loading') {
			loading = true;
			fonts.ready.then(() => {
				loading = false;
				if (!stopped) refresh();
			});
		}
		if (urgent.queue.size) {
			if (!frame)
				frame = requestAnimationFrame(() => {
					frame = 0;
					run(urgent);
				});
		} else if (idle.queue.size && !timer) {
			since ||= performance.now();
			const timeout = Math.max(1, since + patience - performance.now());
			const tick = (deadline?: IdleDeadline) => {
				timer = 0;
				// 240 Hz 的屏幕上一帧也才四毫秒，不能每次都从头再等。
				const busy = !deadline?.didTimeout && (deadline?.timeRemaining() ?? 50) < 4;
				if (urgent.queue.size || busy) schedule();
				else {
					since = 0;
					run(idle);
				}
			};
			timer = window.requestIdleCallback
				? window.requestIdleCallback(tick, { timeout })
				: window.setTimeout(tick, 16);
		}
	}
	const drop = (element: HTMLElement) => [urgent, idle].some(({ queue }) => queue.delete(element));
	function enqueue(element: HTMLElement) {
		drop(element);
		(managed.get(element)?.near ? urgent : idle).queue.add(element);
	}
	function retry(element: HTMLElement) {
		if (stopped || !managed.has(element)) return;
		enqueue(element);
		schedule();
	}
	const intersection = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				const element = entry.target as HTMLElement;
				const item = managed.get(element);
				if (!item) continue;
				item.near = entry.isIntersecting;
				if (drop(element)) enqueue(element);
			}
			schedule();
		},
		{ rootMargin: `${margin}px` },
	);
	/** 观察器上次报来的大小。等着重排的段落由浏览器自己折行，和排好的各记各的。 */
	const settled = new WeakMap<Element, DOMRectReadOnly>(),
		handed = new WeakMap<Element, DOMRectReadOnly>();
	/**
	 * 和上次报来的一样。有的段落量出来总和计算样式差一点，例如表格里的、放大过的，而重新观察
	 * 一定会再报一遍，不认出来就会每帧重来，停不下来。
	 */
	function known(
		element: Element,
		rect: DOMRectReadOnly,
		sizes: WeakMap<Element, DOMRectReadOnly>,
	) {
		const last = sizes.get(element);
		if (last && !differs(last.width, rect.width) && !differs(last.height, rect.height)) return true;
		sizes.set(element, rect);
		return false;
	}
	function sized(entries: readonly ResizeObserverEntry[]) {
		const changed: HTMLElement[] = [];
		moving = false;
		for (const { target, contentRect } of entries) {
			const element = target as HTMLElement,
				last = managed.has(element) && engine.size(element);
			// 收起来的段落没有大小，展开以后还是原来的宽度就不必重排。
			if (!last || !contentRect.width) continue;
			if (known(element, contentRect, last.stale ? handed : settled)) continue;
			if (differs(last.width, contentRect.width)) expire(element);
			else if (last.height !== undefined && differs(last.height, contentRect.height)) {
				expire(element);
				changed.push(element);
			}
		}
		prompt(changed);
		follow();
		schedule();
		return moving;
	}
	function expire(element: HTMLElement) {
		moving = true;
		engine.expire(element);
		enqueue(element);
	}
	/**
	 * 段落离旁边的浮动远了近了，当场重排。它的高矮一变，后面一段也跟着变，所以一轮一轮核对到
	 * 都对上为止。
	 */
	function follow(float?: Element) {
		for (let round = 0; round < 8; round++) {
			const moved = engine.moved(managed.keys(), float);
			if (!moved.length) return;
			moved.forEach(expire);
			prompt(moved);
		}
	}
	/** 图片载入或加载失败后大小会变：在段内就重排那一段，浮在旁边就核对后面的段落。 */
	function loaded({ target }: Event) {
		if (!(target instanceof Element)) return;
		const element = target.closest<HTMLElement>(selector);
		if (element && managed.has(element) && engine.resized(element)) {
			expire(element);
			prompt([element]);
		}
		for (let node: Element | null = target; node && node !== whole; node = node.parentElement) {
			if (!floats(node)) continue;
			follow(node);
			break;
		}
		schedule();
	}
	function add(element: HTMLElement) {
		if (managed.has(element)) return;
		managed.set(element, {});
		// 进出视口的通知可能晚许多帧才到，先排上队，不干等着。
		enqueue(element);
		engine.hold(element);
		intersection.observe(element);
		sizes.add(element);
	}
	/**
	 * 赶在画出来之前排好，不先闪一下浏览器自己排的样子：不多时一次读写，多了只先排首屏附近，
	 * 其余留在队里分批处理。
	 */
	function prompt(elements: readonly HTMLElement[]) {
		const ready: HTMLElement[] = [];
		const short = elements.length <= firstBatch;
		let remaining = 4096;
		for (const element of elements) {
			const item = managed.get(element);
			const near = layout.near(element, margin);
			if (!item || near === undefined) continue;
			if (!short && !near) continue;
			const length = element.textContent.length;
			if (length > remaining) continue;
			remaining -= length;
			item.near = near;
			ready.push(element);
			if (!remaining || ready.length >= firstBatch) break;
		}
		ready.forEach(drop);
		if (ready.length) batch(ready, retry);
	}
	/**
	 * 内容改过的段落赶在画出来之前重排。别的脚本可能见到改动又接着改，所以同一段一帧里只当场
	 * 排一次，再改就等下一帧，两边互相触发也不会把页面卡住。
	 */
	function edited(elements: Iterable<HTMLElement>) {
		const changed = [...elements].filter(engine.changed);
		if (!changed.length) return;
		changed.forEach(expire);
		const first = changed.filter((element) => !fresh.has(element));
		for (const element of first) fresh.add(element);
		next ||= requestAnimationFrame(() => {
			next = 0;
			fresh.clear();
		});
		prompt(first);
	}
	function holder(node: Node | null) {
		for (; node && node !== root; node = node.parentNode)
			if (managed.has(node as HTMLElement)) return node as HTMLElement;
		return managed.has(root as HTMLElement) ? (root as HTMLElement) : undefined;
	}
	const mutations = new MutationObserver((records) => {
		const before = new Set(managed.keys());
		const floated: Element[] = [],
			inside = new Set<HTMLElement>();
		let removed = false,
			relocated = false,
			last: Node | undefined;
		for (const record of records) {
			const element = record.target === last ? undefined : holder(record.target);
			last = record.target;
			if (element) inside.add(element);
			for (const node of record.removedNodes) {
				if (!(node instanceof HTMLElement) || node.matches(own)) continue;
				removed = true;
				relocated ||= root.contains(node);
			}
			for (const node of record.addedNodes) {
				if (!(node instanceof HTMLElement) || node.matches(own) || !root.contains(node)) continue;
				if (floats(node)) floated.push(node);
				if (node.matches(selector)) add(node);
				node.querySelectorAll<HTMLElement>(selector).forEach(add);
			}
		}
		if (removed) {
			// 同一批改动里移走又插回的正文，可能已经进了侧栏或编辑器。只有这时才重查范围，
			// 仍从原来的根查，保证 :scope 等选择器的含义不变。
			const matches = relocated ? new Set(root.querySelectorAll<HTMLElement>(selector)) : null;
			matches?.forEach(add);
			for (const element of managed.keys()) {
				if (matches ? matches.has(element) : root.contains(element)) continue;
				intersection.unobserve(element);
				sizes.remove(element);
				drop(element);
				for (const set of [managed, inside]) set.delete(element);
				engine.free([element]);
			}
		}
		edited(inside);
		prompt([...managed.keys()].filter((element) => !before.has(element)));
		if (removed) follow();
		floated.forEach(follow);
		schedule();
	});
	/** 上次以后才到的字体。各家的通知有的不发、有的不说是哪几个，一律自己对照。 */
	function arrivals() {
		const fresh = [...fonts].filter((face) => face.status === 'loaded' && !arrived.has(face));
		for (const face of fresh) arrived.add(face);
		return fresh;
	}
	/** 字体晚到：有字要用它画的段落按新的字宽重排；公式的字体晚到，重排变了宽的段落。 */
	function refresh() {
		const faces = arrivals();
		if (!faces.length) return;
		const late = new Set(engine.forget(managed.keys(), faces));
		const changed = [...managed.keys()].filter(
			(element) => late.has(element) || engine.resized(element),
		);
		changed.forEach(expire);
		prompt(changed);
		schedule();
	}
	const sizes = track(whole, sized);
	initial.forEach(add);
	prompt([...managed.keys()]);
	mutations.observe(root, { subtree: true, childList: true, characterData: true });
	for (const type of ['load', 'error']) root.addEventListener(type, loaded, true);
	schedule();
	arrivals();
	fonts.addEventListener('loadingdone', refresh);
	return () => {
		if (stopped) return;
		stopped = true;
		fonts.removeEventListener('loadingdone', refresh);
		for (const type of ['load', 'error']) root.removeEventListener(type, loaded, true);
		mutations.disconnect();
		sizes.stop();
		intersection.disconnect();
		cancelAnimationFrame(frame);
		cancelAnimationFrame(next);
		if (window.cancelIdleCallback) window.cancelIdleCallback(timer);
		else clearTimeout(timer);
		engine.free(managed.keys());
		managed.clear();
		urgent.queue.clear();
		idle.queue.clear();
		fresh.clear();
		arrived.clear();
	};
}
