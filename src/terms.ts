/** biome-ignore-all lint/style/noNonNullAssertion: 只在同一节内按字素向前走。 */
import { joined, K, type Section } from './section.ts';

class Prefix {
	next = new Map<string, Prefix>();
	end = false;
}

// 只复用不可变的词表。普通数组下一次传入时可能已经增删了词。
const compiled = new WeakMap<readonly string[], Prefix>();

/** 词表按码点建树。原文只在字素的首尾启停，不能命中合成字或表情的一半。 */
export function terms(list: readonly string[]) {
	const cached = compiled.get(list);
	if (cached) return cached;
	const root = new Prefix();
	for (const term of list) {
		let node = root;
		for (const ch of term
			.normalize()
			.replace(/[ \t\r\n\f]+/gu, ' ')
			.replace(/^ | $/gu, '')) {
			let child = node.next.get(ch);
			if (!child) {
				child = new Prefix();
				node.next.set(ch, child);
			}
			node = child;
		}
		node.end = true;
	}
	if (Object.isFrozen(list)) compiled.set(list, root);
	return root;
}

const part = /^[\p{L}\p{N}_]/u;
/** 防止把「New York」认进「New Yorker」。汉字紧贴英文不影响命中。 */
function inside(a: Section, i: number) {
	return (
		a.kind[i - 1] === K.word &&
		a.kind[i] === K.word &&
		joined(a, i) &&
		part.test(a.text[i - 1]!) &&
		part.test(a.text[i]!)
	);
}

/** 同起点的短名先命中。不同起点的重叠留到量宽后再选，字数少的未必更窄。 */
export function protect(a: Section, root: Prefix) {
	const chars = a.text.map((ch) => ch.normalize());
	for (let start = 0; start < chars.length; start++) {
		if (inside(a, start)) continue;
		let node: Prefix | undefined = root,
			from = start + 1;
		for (let i = start; i < chars.length; i++) {
			if (!a.style[i] || a.style[i]?.code) break;
			if (i > start) {
				if (
					a.control[i] ||
					a.soft[i] ||
					a.leftBarrier[i] ||
					a.rightBarrier[i - 1] ||
					a.spaceStyle[i]?.code
				)
					break;
				if (a.space[i]! >= 0) node = node.next.get(' ');
			}
			for (const ch of chars[i]!) node = node?.next.get(ch);
			if (!node) break;
			const end = i + 1;
			if (!node.end || inside(a, end) || end <= from) continue;
			a.terms ??= [];
			a.terms.push({ start, from, end });
			from = end;
		}
	}
}
