import { type MouseEvent, useLayoutEffect, useRef, useState } from "react";

interface Relations {
	title: string;
	ids: string[];
	anchor: Element;
	point?: DOMPoint;
}

export function useFlowRelations() {
	const [relations, setRelations] = useState<Relations>();
	const popup = useRef<HTMLElement>(null);

	function inspect(title: string, ids: Iterable<string>, event: MouseEvent) {
		const anchor = event.currentTarget;
		// A shared path can span several columns. Remember the clicked point in its own coordinates.
		const matrix = anchor.tagName === "path" ? (anchor as SVGPathElement).getScreenCTM() : null;
		const point = matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : undefined;
		setRelations({ title, ids: [...new Set(ids)], anchor, point });
	}

	useLayoutEffect(() => {
		const menu = popup.current;
		const view = relations?.anchor.closest<HTMLElement>(".flow-scroll");
		if (!relations || !menu) return;
		if (!view) {
			setRelations(undefined);
			return;
		}
		const { anchor, point } = relations;
		const place = () => {
			const bounds = view.getBoundingClientRect();
			const rect = anchor.getBoundingClientRect();
			const matrix = point ? (anchor as SVGPathElement).getScreenCTM() : null;
			const at = matrix && point ? point.matrixTransform(matrix) : null;
			const x = (at?.x ?? rect.left + rect.width / 2) - bounds.left;
			const y = (at?.y ?? rect.top + rect.height / 2) - bounds.top;
			const header = view.querySelector(".flow-head")?.clientHeight ?? 0;
			if (
				x < 0 ||
				x > view.clientWidth ||
				y < header ||
				y > view.clientHeight ||
				(anchor.getClientRects().length === 0 && view.clientWidth)
			) {
				setRelations(undefined);
				return;
			}

			const margin = 8;
			const gap = margin + (at ? 0 : rect.width / 2);
			const width = menu.offsetWidth;
			const left = x - gap - width;
			const right = x + gap;
			const fitsLeft = left >= margin;
			const fitsRight = right + width <= view.clientWidth - margin;
			const preferLeft = anchor.getAttribute("data-side") === "left";
			const minY = header + margin;
			const maxY = view.clientHeight - margin;
			menu.style.maxHeight = `${Math.max(0, maxY - minY)}px`;
			let top = y - menu.offsetHeight / 2;
			if (!fitsLeft && !fitsRight) {
				// In narrow views leave the connector exposed above or below the list.
				const offset = margin + (at ? 0 : rect.height / 2);
				const below = maxY - y >= y - minY;
				menu.style.maxHeight = `${Math.max(0, (below ? maxY - y : y - minY) - offset)}px`;
				top = below ? y + offset : y - offset - menu.offsetHeight;
				menu.style.left = `${Math.max(margin, Math.min(x - width / 2, view.clientWidth - width - margin))}px`;
			} else {
				menu.style.left = `${fitsLeft && (preferLeft || !fitsRight) ? left : right}px`;
			}
			menu.style.top = `${Math.max(minY, Math.min(top, maxY - menu.offsetHeight))}px`;
		};
		place();
		view.addEventListener("scroll", place);
		const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : undefined;
		observer?.observe(view);
		observer?.observe(menu);
		return () => {
			view.removeEventListener("scroll", place);
			observer?.disconnect();
		};
	});
	return { relations, setRelations, popup, inspect };
}
