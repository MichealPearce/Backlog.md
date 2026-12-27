import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

export interface CameraPosition {
	zoom: number;
	left: number;
	top: number;
}

function center(view: HTMLElement, link: HTMLElement) {
	const card = link.getBoundingClientRect();
	const bounds = view.getBoundingClientRect();
	const header = view.querySelector(".flow-head")?.clientHeight ?? 0;
	return {
		left: view.scrollLeft + card.left - bounds.left + (card.width - view.clientWidth) / 2,
		top: view.scrollTop + card.top - bounds.top + (card.height - view.clientHeight - header) / 2,
	};
}

export function useFlowCamera() {
	const viewport = useRef<HTMLDivElement>(null);
	const [frame, setFrame] = useState<{ zoom: number; scroll?: (view: HTMLDivElement) => void }>({ zoom: 1 });
	const { zoom } = frame;
	// Apply scrolling after React has laid out the new size, including wrapped independent tasks.
	useLayoutEffect(() => {
		if (viewport.current) frame.scroll?.(viewport.current);
	}, [frame]);
	const drag = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | undefined>(undefined);
	const animation = useRef(0);

	function position(): CameraPosition {
		return { zoom, left: viewport.current?.scrollLeft ?? 0, top: viewport.current?.scrollTop ?? 0 };
	}

	function scale(value: number, x?: number, y?: number, origin = position()) {
		const view = viewport.current;
		if (!view) return;
		const next = Math.max(0.05, Math.min(3, value));
		const header = view.querySelector(".flow-head")?.clientHeight ?? 0;
		const left = x ?? view.clientWidth / 2;
		const top = (y ?? view.clientHeight / 2) - header;
		setFrame({
			zoom: next,
			scroll: (v) => {
				v.scrollLeft = ((origin.left + left) * next) / zoom - left;
				v.scrollTop = ((origin.top + top) * next) / zoom - top;
			},
		});
	}
	function animate(value: number, destination?: HTMLElement | CameraPosition) {
		if (animation.current) cancelAnimationFrame(animation.current);
		const from = position();
		const start = performance.now();
		const duration = destination ? 260 : 170;
		const end = Math.max(0.05, Math.min(3, value));
		function tick(time: number) {
			const t = time >= start + duration ? 1 : Math.max(0, (time - start) / duration);
			const progress = 1 - (1 - t) ** 3;
			const next = zoom + (end - zoom) * progress;
			if (!destination) scale(next, undefined, undefined, from);
			else
				setFrame({
					zoom: next,
					scroll: (view) => {
						const to = "zoom" in destination ? destination : center(view, destination);
						view.scrollLeft = from.left + (to.left - from.left) * progress;
						view.scrollTop = from.top + (to.top - from.top) * progress;
					},
				});
			if (t < 1) animation.current = requestAnimationFrame(tick);
		}
		if (!window.requestAnimationFrame || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
			tick(start + duration);
		else animation.current = requestAnimationFrame(tick);
	}
	useEffect(
		() => () => {
			if (animation.current) cancelAnimationFrame(animation.current);
		},
		[],
	);
	useEffect(() => {
		const view = viewport.current;
		if (!view) return;
		function wheel(event: WheelEvent) {
			if (!view || (!event.ctrlKey && !event.metaKey)) return;
			event.preventDefault();
			if (animation.current) cancelAnimationFrame(animation.current);
			const rect = view.getBoundingClientRect();
			scale(zoom * Math.exp(-event.deltaY * 0.003), event.clientX - rect.left, event.clientY - rect.top);
		}
		view.addEventListener("wheel", wheel, { passive: false });
		return () => view.removeEventListener("wheel", wheel);
	});
	function onPointerDown(event: PointerEvent<HTMLDivElement>) {
		if (
			event.pointerType === "touch" ||
			event.button !== 0 ||
			(event.target as Element).closest("button, .flow-inspection")
		)
			return;
		const view = event.currentTarget;
		// Keep clicks on cards and connections until the pointer moves far enough to pan.
		const target = (event.target as Element).closest("a, .flow-hit");
		(target ?? view).setPointerCapture(event.pointerId);
		drag.current = {
			pointerId: event.pointerId,
			x: event.clientX,
			y: event.clientY,
			left: view.scrollLeft,
			top: view.scrollTop,
		};
	}
	function onPointerMove(event: PointerEvent<HTMLDivElement>) {
		if (event.pointerId !== drag.current?.pointerId) return;
		const { x, y, left, top } = drag.current;
		const view = event.currentTarget;
		const dx = event.clientX - x;
		const dy = event.clientY - y;
		if (!view.hasPointerCapture(event.pointerId)) {
			if (Math.hypot(dx, dy) < 5) return;
			// Pointer-up and the resulting click now land on the viewport instead of the original target.
			view.setPointerCapture(event.pointerId);
		}
		if (animation.current) cancelAnimationFrame(animation.current);
		if (view.hasAttribute("tabindex") && document.activeElement !== view) view.focus({ preventScroll: true });
		view.scrollLeft = left - dx;
		view.scrollTop = top - dy;
	}
	function endPan(event: PointerEvent<HTMLDivElement>) {
		if (event.pointerId === drag.current?.pointerId) drag.current = undefined;
	}
	function jump({ zoom, left, top }: CameraPosition) {
		if (animation.current) cancelAnimationFrame(animation.current);
		setFrame({
			zoom,
			scroll: (view) => {
				view.scrollLeft = left;
				view.scrollTop = top;
			},
		});
	}
	function start() {
		if (animation.current) cancelAnimationFrame(animation.current);
		setFrame({ zoom: 1 });
		if (viewport.current) {
			viewport.current.scrollLeft = 0;
			viewport.current.scrollTop = 0;
		}
	}
	return {
		viewport,
		zoom,
		jump,
		animate,
		position,
		start,
		pan: {
			onPointerDown,
			onPointerMove,
			onPointerUp: endPan,
			onPointerCancel: endPan,
		},
	};
}
