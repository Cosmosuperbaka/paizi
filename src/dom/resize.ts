/**
 * 全页共用一个尺寸观察器。一处的段落变了高矮，别处看着的范围也跟着变，各看各的，总有通知在这一帧
 * 里报不完，浏览器就往窗口抛一个错误，开发工具和监控都当成出错。共用一个，才能一起停、一起接着看。
 */

/** 收自己看着的那些元素的大小，动过段落就返回 true。 */
type Receive = (entries: readonly ResizeObserverEntry[]) => boolean;

/** 看着的元素：有哪几处在看，上次报给他们的大小。 */
const watched = new Map<Element, { receivers: Set<Receive>; last?: DOMRectReadOnly }>();
let observer: ResizeObserver | undefined,
	pause = 0;

function report(entries: readonly ResizeObserverEntry[]) {
	const inbox = new Map<Receive, ResizeObserverEntry[]>();
	for (const entry of entries) {
		const { target, contentRect } = entry,
			item = watched.get(target);
		if (!item) continue;
		// 重新观察一定会再报一次，大小没变的不惊动谁：浮动旁边的段落核对一遍就要重新量一遍，别处
		// 有一段在做宽度动画时，带图的长文会每帧都量。
		const { last, receivers } = item;
		if (last?.width === contentRect.width && last.height === contentRect.height) continue;
		item.last = contentRect;
		for (const receive of receivers) {
			const own = inbox.get(receive);
			if (own) own.push(entry);
			else inbox.set(receive, [entry]);
		}
	}
	let moved = false;
	for (const [receive, own] of inbox) {
		// 页面自己给的函数可能出错，照常报出来，但不连累别处。
		try {
			if (receive(own)) moved = true;
		} catch (error) {
			// 出错之前可能已经动过几段了。
			moved = true;
			reportError(error);
		}
	}
	if (!moved) return;
	// 先停下，下一帧再接着看：重新观察总会先报一次眼下的大小，中间变过的漏不掉。
	observer?.disconnect();
	pause ||= requestAnimationFrame(() => {
		pause = 0;
		for (const element of watched.keys()) observer?.observe(element);
	});
}

export function observe(element: Element, receive: Receive) {
	// 不带上次的大小，新来的才会先收到一次眼下的大小。
	const receivers = watched.get(element)?.receivers ?? new Set();
	watched.set(element, { receivers: receivers.add(receive) });
	observer ??= new ResizeObserver(report);
	observer.observe(element);
}

export function unobserve(element: Element, receive: Receive) {
	const receivers = watched.get(element)?.receivers;
	if (!receivers?.delete(receive) || receivers.size) return;
	watched.delete(element);
	observer?.unobserve(element);
	if (watched.size) return;
	cancelAnimationFrame(pause);
	pause = 0;
	observer = undefined;
}
