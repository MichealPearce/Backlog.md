import { type RefObject, useEffect, useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import { observeFlowViewport } from "../hooks/useFlowCamera";
import type { FlowLayout } from "../lib/flow-layout";
import { CARD_HEIGHT, CARD_WIDTH } from "../lib/flow-routing";

export default function FlowMinimap({
	viewport,
	layout,
	zoom,
}: {
	viewport: RefObject<HTMLDivElement | null>;
	layout: FlowLayout;
	zoom: number;
}) {
	const { t } = useI18n();
	const [frame, setFrame] = useState({ x: 0, y: 0, width: 0, height: 0 });
	useEffect(() => {
		const view = viewport.current;
		if (!view) return;
		const update = () =>
			setFrame({
				x: view.scrollLeft / zoom,
				y: view.scrollTop / zoom,
				width: view.clientWidth / zoom,
				height: view.clientHeight / zoom,
			});
		return observeFlowViewport(view, update);
	}, [viewport, zoom]);
	function navigate(event: React.PointerEvent<SVGSVGElement>) {
		const view = viewport.current;
		const matrix = event.currentTarget.getScreenCTM();
		if (!matrix || !view) return;
		const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
		view.scrollLeft = p.x * zoom - view.clientWidth / 2;
		view.scrollTop = p.y * zoom - view.clientHeight / 2;
	}
	return (
		<svg
			className="flow-mini"
			aria-label={t("flow.map")}
			viewBox={`0 0 ${layout.width} ${layout.height}`}
			onPointerDown={(e) => {
				e.currentTarget.setPointerCapture(e.pointerId);
				navigate(e);
			}}
			onPointerMove={(e) => {
				if (e.buttons === 1) navigate(e);
			}}
		>
			{[...layout.positions].map(([id, { x, y }]) => (
				<rect key={id} x={x} y={y} width={CARD_WIDTH} height={CARD_HEIGHT} fill="var(--color-ink-3)" />
			))}
			<rect
				{...frame}
				stroke="var(--color-accent-strong)"
				strokeWidth="2"
				vectorEffect="non-scaling-stroke"
				fill="var(--color-accent-strong)"
				fillOpacity=".18"
			/>
		</svg>
	);
}
