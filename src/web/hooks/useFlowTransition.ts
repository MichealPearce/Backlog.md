import { type RefObject, useLayoutEffect, useRef } from "react";

const easing = "cubic-bezier(.2,.8,.2,1)";

function snapshot(view: HTMLElement) {
	const bounds = view.getBoundingClientRect();
	const cards = new Map<string, { element: HTMLElement; rect: DOMRect; visible: boolean; width: number }>();
	for (const element of view.querySelectorAll<HTMLElement>("[data-flow-id]")) {
		const id = element.dataset.flowId;
		if (!id || element.style.visibility === "hidden") continue;
		const rect = element.getBoundingClientRect();
		if (!rect.width) continue;
		const visible =
			rect.right > bounds.left && rect.left < bounds.right && rect.top < bounds.bottom && rect.bottom > bounds.top;
		cards.set(id, { element, rect, visible, width: element.offsetWidth });
	}
	const svg = view.querySelector<SVGSVGElement>(".flow-lines");
	const matrix = svg?.getScreenCTM?.();
	const edges = new Map<string, { path: SVGPathElement; line: string }>();
	for (const path of view.querySelectorAll<SVGPathElement>(".flow-lines path[data-from]")) {
		const { from, to } = path.dataset;
		if (!from || !to || (!cards.get(from)?.visible && !cards.get(to)?.visible)) continue;
		edges.set(JSON.stringify([from, to]), { path, line: path.getAttribute("d") ?? "" });
	}
	return { bounds, cards, edges, matrix };
}

type Frame = ReturnType<typeof snapshot>;

// Bus paths consist of M L followed by a Q L pair per rounded bend.
// Collapsed bends let the browser interpolate even a straight run into a bus.
function matchBends(line: string, count: number) {
	const end = line.slice(line.lastIndexOf("L") + 1);
	return line + `Q${end} ${end}L${end}`.repeat(count - line.split("Q").length);
}

function moveEdges(before: Frame, after: Frame, timing: KeyframeAnimationOptions, animations: Animation[]) {
	const matrix = before.matrix && after.matrix?.inverse().multiply(before.matrix);
	for (const [key, { path, line }] of after.edges) {
		const old = before.edges.get(key);
		const shared = [path.dataset.from, path.dataset.to].every(
			(id) => id && before.cards.get(id)?.visible && after.cards.get(id)?.visible,
		);
		if (!shared || !old || !matrix || !window.CSS?.supports("d", 'path("M0 0L1 1")')) {
			animations.push(path.animate([{ opacity: 0 }, { opacity: 0, offset: 0.72 }, {}], { duration: timing.duration }));
			continue;
		}
		// Express the previous route in the new camera's coordinates.
		const start = old.line.replace(/([-\d.e+]+) ([-\d.e+]+)/g, (_, x, y) => {
			const point = new DOMPoint(Number(x), Number(y)).matrixTransform(matrix);
			return `${point.x} ${point.y}`;
		});
		const count = Math.max(start.split("Q").length, line.split("Q").length);
		const frames = [start, line].map((value) => ({ d: `path("${matchBends(value, count)}")` }));
		animations.push(path.animate(frames, timing));
	}
}

function moveCards(before: Frame, after: Frame, timing: KeyframeAnimationOptions, animations: Animation[]) {
	for (const [key, { element, rect, visible }] of after.cards) {
		const old = before.cards.get(key);
		if (!visible) continue;
		if (!old?.visible) {
			const relation = element.dataset.relationship;
			const y = relation === "parent" ? 18 : relation === "child" ? -18 : 0;
			animations.push(
				element.animate(
					[
						{ opacity: 0, transform: `translateY(${y}px)` },
						{ opacity: 0, transform: `translateY(${y}px)`, offset: 0.25 },
						{ opacity: 1, transform: "none" },
					],
					{ duration: timing.duration },
				),
			);
			continue;
		}
		const from = old.rect;
		const zoom = rect.width / element.offsetWidth;
		const dx = (from.left - rect.left) / zoom;
		const dy = (from.top - rect.top) / zoom;
		const sx = from.width / rect.width;
		const sy = from.height / rect.height;
		const expanding = element.matches(".flow-inspection");
		const shrinking = old.element.matches(".flow-inspection");
		// Compact cards can change height without affecting the layout. Keep their
		// text proportional as the inspection folds back into its compact slot.
		const start: Keyframe = {
			transformOrigin: "0 0",
			transform: `translate(${dx}px,${dy}px) scale(${sx},${sy})`,
		};
		const end: Keyframe = { transformOrigin: "0 0", transform: "none" };
		if (shrinking) {
			start.transform = `translate(${dx}px,${dy}px)`;
			start.width = `${from.width / zoom}px`;
			end.width = `${rect.width / zoom}px`;
			start.height = `${from.height / zoom}px`;
			end.height = `${rect.height / zoom}px`;
			start.zIndex = end.zIndex = 2;
		}
		animations.push(element.animate([start, end], timing));
		if (expanding) {
			for (const content of element.querySelectorAll(":scope > :not(.flow-port)")) {
				animations.push(
					content.animate([{ opacity: 0.1 }, { opacity: 1, offset: 0.8 }], { duration: timing.duration }),
				);
			}
		}
	}
}

function play(view: HTMLElement, before: Frame, duration: number) {
	const after = snapshot(view);
	const timing = { duration, easing };
	const animations: Animation[] = [];
	const layer = document.createElement("div");
	layer.className = "flow-return";
	layer.inert = true;
	layer.setAttribute("aria-hidden", "true");
	for (const [key, { element, rect, visible, width }] of before.cards) {
		if (!visible || after.cards.get(key)?.visible) continue;
		const copy = element.cloneNode(true) as HTMLElement;
		Object.assign(copy.style, {
			position: "absolute",
			left: `${rect.left - before.bounds.left}px`,
			top: `${rect.top - before.bounds.top}px`,
			width: `${width}px`,
			height: `${(rect.height * width) / rect.width}px`,
			transformOrigin: "0 0",
			transform: `scale(${rect.width / width})`,
			zoom: "1",
		});
		layer.append(copy);
	}
	if (layer.childElementCount) {
		view.after(layer);
		animations.push(layer.animate([{ opacity: 0.8 }, { opacity: 0, offset: 0.45 }, { opacity: 0 }], timing));
	}
	moveCards(before, after, timing, animations);
	moveEdges(before, after, timing, animations);
	for (const guide of view.querySelectorAll(".flow-lines > g,.flow-axis,.flow-stem,.flow-family-links")) {
		animations.push(guide.animate([{ opacity: 0 }, { opacity: 0, offset: 0.82 }, { opacity: 1 }], { duration }));
	}
	function stop() {
		layer.remove();
		for (const animation of animations) animation.cancel();
		view.removeEventListener("wheel", stop);
		view.removeEventListener("pointerdown", stop);
	}
	view.addEventListener("wheel", stop);
	view.addEventListener("pointerdown", stop);
	void Promise.allSettled(animations.map((animation) => animation.finished)).then(stop);
	return stop;
}

export function useFlowTransition(viewport: RefObject<HTMLElement | null>, id?: string) {
	const pending = useRef<{ before: Frame; focused: boolean } | undefined>(undefined);
	useLayoutEffect(() => {
		const view = viewport.current;
		const transition = pending.current;
		pending.current = undefined;
		if (!view || !transition) return;
		let stop: (() => void) | undefined;
		// Allow the focus camera and measured detail card to settle before taking the final positions.
		const frame = requestAnimationFrame(() => {
			stop = play(view, transition.before, transition.focused && id ? 240 : 320);
		});
		return () => {
			cancelAnimationFrame(frame);
			stop?.();
		};
	}, [viewport, id]);
	return () => {
		const view = viewport.current;
		if (!view?.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
		pending.current = { before: snapshot(view), focused: !!id };
	};
}
