export type Root = Document | ShadowRoot | HTMLElement;
const margin = 480;
const firstBatch = 24;

interface Engine {
	batch(elements: Iterable<HTMLElement>, retry: (element: HTMLElement) => void): void;
	reset(elements: Iterable<HTMLElement>): void;
	/** 先交还给浏览器折行，等着重排。 */
	expire(element: HTMLElement): void;
	/** 上一次排这一段时的宽高。 */
	size(element: HTMLElement): { width: number; height?: number } | undefined;
	/** 段内的图片、公式换了大小。 */
	resized(element: HTMLElement): boolean;
	/** 旁边的浮动和排的时候不一样了的段落。float 是刚出现或刚变了大小的浮动。 */
	moved(elements: Iterable<HTMLElement>, float?: Element): HTMLElement[];
	/** 新到的字体如果用在排过的段落里，就丢掉量过的字宽并返回 true。 */
	forget(families: string[]): boolean;
}
const own = '.pz-run,.pz-break,.pz-pin,.pz-rows';
/** 计算样式里的尺寸只写到千分位，观察器给的是原数，差这一丝不算变。版面的最小单位是 1/64 像素。 */
const differs = (a: number, b: number) => Math.abs(a - b) > 0.01;
const floats = (element: Element) => getComputedStyle(element).cssFloat !== 'none';

export function watch(root: Root, selector: string, engine: Engine) {
	const { batch, reset } = engine;
	const managed = new Map<HTMLElement, { near?: boolean }>();
	const urgent = new Set<HTMLElement>();
	const idle = new Set<HTMLElement>();
	/** 范围本身。它的高度变了，里面的段落离浮动的远近就可能变了。 */
	const whole =
		root instanceof Document ? root.body : root instanceof ShadowRoot ? root.host : root;
	let frame = 0,
		timer = 0,
		limit = 2;
	function run(queue: Set<HTMLElement>, budget: number) {
		const elements: HTMLElement[] = [];
		for (const element of queue) {
			queue.delete(element);
			elements.push(element);
			if (elements.length >= limit) break;
		}
		const start = performance.now();
		batch(elements, retry);
		const elapsed = performance.now() - start;
		limit = Math.max(
			1,
			Math.min(12, limit + 1, Math.floor((elements.length * budget) / (elapsed || 1))),
		);
		schedule();
	}
	function schedule() {
		if (urgent.size) {
			if (!frame)
				frame = requestAnimationFrame(() => {
					frame = 0;
					run(urgent, 4);
				});
		} else if (idle.size && !timer) {
			const tick = (deadline?: IdleDeadline) => {
				timer = 0;
				if (urgent.size || (!deadline?.didTimeout && (deadline?.timeRemaining() ?? 4) < 2))
					schedule();
				else run(idle, 3);
			};
			timer = window.requestIdleCallback
				? window.requestIdleCallback(tick, { timeout: 250 })
				: window.setTimeout(tick, 16);
		}
	}
	function enqueue(element: HTMLElement) {
		urgent.delete(element);
		idle.delete(element);
		(managed.get(element)?.near ? urgent : idle).add(element);
	}
	function retry(element: HTMLElement) {
		enqueue(element);
		schedule();
	}
	const intersection = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				const element = entry.target as HTMLElement;
				const item = managed.get(element);
				if (!item) continue;
				const first = item.near === undefined;
				item.near = entry.isIntersecting;
				if (first || idle.has(element) || urgent.has(element)) enqueue(element);
			}
			schedule();
		},
		{ rootMargin: `${margin}px` },
	);
	const resize = new ResizeObserver((entries) => {
		const changed: HTMLElement[] = [];
		for (const { target, contentRect } of entries) {
			const element = target as HTMLElement,
				last = managed.has(element) && engine.size(element);
			// 收起来的段落没有大小，展开以后还是原来的宽度就不必重排。
			if (!last || !contentRect.width) continue;
			if (differs(last.width, contentRect.width)) expire(element);
			else if (last.height !== undefined && differs(last.height, contentRect.height)) {
				expire(element);
				changed.push(element);
			}
		}
		prompt(changed);
		follow();
		schedule();
	});
	function expire(element: HTMLElement) {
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
		intersection.observe(element);
		resize.observe(element);
	}
	/**
	 * 赶在画出来之前排好，不先闪一下浏览器自己排的样子：不多时一次读写，多了只先排首屏附近，
	 * 其余仍由观察器分批处理。首次交叉通知可能晚许多帧，已处理的块收到时只更新远近。
	 */
	function prompt(elements: readonly HTMLElement[]) {
		const ready: HTMLElement[] = [];
		const short = elements.length <= firstBatch;
		let remaining = 4096;
		for (const element of elements) {
			const item = managed.get(element);
			const box = element.getBoundingClientRect();
			if (!item || !box.width || !box.height) continue;
			const near = box.bottom >= -margin && box.top <= window.innerHeight + margin;
			if (!short && !near) continue;
			const length = element.textContent.length;
			if (length > remaining) continue;
			remaining -= length;
			item.near = near;
			ready.push(element);
			if (!remaining || ready.length >= firstBatch) break;
		}
		if (ready.length) batch(ready, retry);
	}
	const mutations = new MutationObserver((records) => {
		const before = new Set(managed.keys());
		const floated: Element[] = [];
		let removed = false;
		for (const record of records) {
			for (const node of record.removedNodes) {
				if (node instanceof HTMLElement && !node.matches(own)) removed = true;
			}
			for (const node of record.addedNodes) {
				if (!(node instanceof HTMLElement) || node.matches(own) || !root.contains(node)) continue;
				if (floats(node)) floated.push(node);
				if (node.matches(selector)) add(node);
				node.querySelectorAll<HTMLElement>(selector).forEach(add);
			}
		}
		if (removed) {
			for (const element of managed.keys()) {
				if (root.contains(element)) continue;
				intersection.unobserve(element);
				resize.unobserve(element);
				for (const set of [urgent, idle, managed]) set.delete(element);
				reset([element]);
			}
		}
		prompt([...managed.keys()].filter((element) => !before.has(element)));
		if (removed) follow();
		floated.forEach(follow);
		schedule();
	});
	root.querySelectorAll<HTMLElement>(selector).forEach(add);
	prompt([...managed.keys()]);
	mutations.observe(root, { subtree: true, childList: true });
	resize.observe(whole);
	for (const type of ['load', 'error']) root.addEventListener(type, loaded, true);
	schedule();
	const fonts = (root.ownerDocument ?? document).fonts;
	const refresh = (event: Event) => {
		const { fontfaces = [] } = event as Partial<FontFaceSetLoadEvent>;
		// 正文字体晚到时，先前按回退字体量的宽度全部作废；公式的字体晚到，只重排变了宽的段落。
		const all = engine.forget(fontfaces.map(({ family }) => family.replace(/^["']|["']$/gu, '')));
		const changed = [...managed.keys()].filter((element) => all || engine.resized(element));
		changed.forEach(expire);
		if (!all) prompt(changed);
		schedule();
	};
	fonts.addEventListener('loadingdone', refresh);
	return () => {
		fonts.removeEventListener('loadingdone', refresh);
		for (const type of ['load', 'error']) root.removeEventListener(type, loaded, true);
		mutations.disconnect();
		resize.disconnect();
		intersection.disconnect();
		cancelAnimationFrame(frame);
		if (window.cancelIdleCallback) window.cancelIdleCallback(timer);
		else clearTimeout(timer);
		reset(managed.keys());
		managed.clear();
	};
}
