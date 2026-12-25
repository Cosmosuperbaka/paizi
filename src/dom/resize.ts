/**
 * 全页共用一个尺寸观察器。一处的段落变了高矮，别处看着的整个范围也跟着变，各看各的，总有通知在这一
 * 帧里报不完，浏览器就往窗口抛一个错误，开发工具和监控都当成出错。共用一个，才能一起停、一起接着看。
 */

/** 一处跟踪：整个范围、其中的段落，和收它们大小的函数，动过段落就返回 true。 */
interface Place {
	whole: Element;
	paragraphs: Set<Element>;
	receive: (entries: readonly ResizeObserverEntry[]) => boolean;
}

/** 按开始的先后。前面的动了版面，后面的才量得准，通知也照这个顺序分发。 */
const places = new Set<Place>();
/** 看着的元素：有哪几处在看，上次报给他们的大小。 */
const watched = new Map<Element, { by: Set<Place>; last?: DOMRectReadOnly }>();
/** 停下了，下一帧接着看的。 */
const paused = new Set<Element>();
let observer: ResizeObserver | undefined,
	pause = 0;

function report(entries: readonly ResizeObserverEntry[]) {
	const inbox = new Map<Place, ResizeObserverEntry[]>();
	for (const entry of entries) {
		const { target, contentRect } = entry,
			item = watched.get(target);
		if (!item) continue;
		// 重新观察一定会再报一次，大小没变的不惊动谁：浮动旁边的段落核对一遍就要重新量一遍，别处
		// 有一段在做宽度动画时，带图的长文会每帧都量。
		const { last, by } = item;
		if (last?.width === contentRect.width && last.height === contentRect.height) continue;
		item.last = contentRect;
		for (const place of by) {
			const own = inbox.get(place);
			if (own) own.push(entry);
			else inbox.set(place, [entry]);
		}
	}
	const moved = new Set<Place>();
	for (const place of places) {
		const own = inbox.get(place);
		if (!own) continue;
		// 页面自己给的函数可能出错，照常报出来，但不连累别处。
		try {
			if (place.receive(own)) moved.add(place);
		} catch (error) {
			// 出错之前可能已经动过几段了。
			moved.add(place);
			reportError(error);
		}
	}
	if (!moved.size) return;
	// 动过段落的几处和各处的整个范围先停下，下一帧再接着看：重新观察总会先报一次眼下的大小，中间
	// 变过的漏不掉。别处的段落不停：上千段每帧重新观察一遍很费时间；宽度要是跟着变了，这一帧里就能
	// 收到，不必等到下一帧。
	for (const place of places)
		for (const element of moved.has(place) ? [place.whole, ...place.paragraphs] : [place.whole]) {
			observer?.unobserve(element);
			paused.add(element);
		}
	pause ||= requestAnimationFrame(() => {
		pause = 0;
		for (const element of paused) observer?.observe(element);
		paused.clear();
	});
}

function look(element: Element, place: Place) {
	// 不带上次的大小，新来的才会先收到一次眼下的大小。
	const by = watched.get(element)?.by ?? new Set<Place>();
	watched.set(element, { by: by.add(place) });
	observer ??= new ResizeObserver(report);
	observer.observe(element);
}

function leave(element: Element, place: Place) {
	const by = watched.get(element)?.by;
	if (!by?.delete(place) || by.size) return;
	watched.delete(element);
	paused.delete(element);
	observer?.unobserve(element);
	if (watched.size) return;
	cancelAnimationFrame(pause);
	pause = 0;
	observer = undefined;
}

/** 开始看着一处，返回添减段落和停下的办法。 */
export function track(whole: Element, receive: Place['receive']) {
	const place: Place = { whole, paragraphs: new Set(), receive };
	places.add(place);
	look(whole, place);
	return {
		add(element: Element) {
			place.paragraphs.add(element);
			look(element, place);
		},
		remove(element: Element) {
			place.paragraphs.delete(element);
			// 段落自己就是整个范围时，还要接着看。
			if (element !== whole) leave(element, place);
		},
		stop() {
			places.delete(place);
			for (const element of [whole, ...place.paragraphs]) leave(element, place);
		},
	};
}
