import { memo, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { observeFlowViewport } from "../hooks/useFlowCamera";
import { type FlowLegend, type LegendEntry } from "../lib/flow-colors";
import type { layoutFocus } from "../lib/flow-focus";
import type { FlowCard } from "../lib/flow-graph";
import type { FlowLayout } from "../lib/flow-layout";
import { CARD_HEIGHT, CARD_WIDTH, type ArrowViewport, nearView, type BusLink } from "../lib/flow-routing";
import FlowConnections from "./FlowConnections";
import FlowFocusGuides from "./FlowFocusGuides";
import FlowHeaders, { type HeaderOptions } from "./FlowHeaders";

interface Props {
	legend: FlowLegend;
	entry?: LegendEntry;
	pin?: string;
	layout: FlowLayout;
	headers: HeaderOptions;
	zoom: number;
	path: ReadonlyMap<string, unknown>;
	scene?: ReturnType<typeof layoutFocus>;
	children?: ReactNode;
	tracing: boolean;
	inspect: (links: BusLink[], event: React.MouseEvent<SVGPathElement>) => void;
	renderCard: (card: FlowCard) => ReactNode;
}

// Measure in map units, including the header offset and centered focus layout.
// Quantize the overscan so dragging doesn't re-render on every scroll event.
function useFlowViewport(zoom: number) {
	const ref = useRef<HTMLDivElement>(null);
	const [bounds, setBounds] = useState<ArrowViewport | undefined>(() =>
		typeof window === "undefined"
			? undefined
			: { left: 0, top: 0, right: (window.innerWidth + 320) / zoom, bottom: (window.innerHeight + 320) / zoom },
	);
	useLayoutEffect(() => {
		const map = ref.current;
		const view = map?.closest(".flow-scroll");
		if (!map || !view) return;
		const measure = () => {
			const rect = map.getBoundingClientRect();
			const frame = view.getBoundingClientRect();
			if (!frame.width || !frame.height) {
				setBounds(undefined);
				return;
			}
			const unit = 160;
			const left = Math.floor((frame.left - rect.left) / unit) * unit - unit;
			const top = Math.floor((frame.top - rect.top) / unit) * unit - unit;
			const right = left + frame.width + unit * 3;
			const bottom = top + frame.height + unit * 3;
			setBounds((old) =>
				old?.left === left / zoom &&
				old.top === top / zoom &&
				old.right === right / zoom &&
				old.bottom === bottom / zoom
					? old
					: { left: left / zoom, top: top / zoom, right: right / zoom, bottom: bottom / zoom },
			);
		};
		return observeFlowViewport(view, measure, map);
	}, [zoom]);
	return { ref, bounds };
}

const CardContent = memo(function CardContent({
	card,
	renderCard,
}: {
	card: FlowCard;
	renderCard: Props["renderCard"];
}) {
	return renderCard(card);
});

export function FlowMap({
	legend,
	entry,
	pin,
	layout,
	headers,
	zoom,
	path,
	scene,
	children,
	tracing,
	inspect,
	renderCard,
}: Props) {
	const { links } = layout;
	const { ref, bounds } = useFlowViewport(zoom);
	// Only trim the render list. Keep the full routes for arrow spacing and tracing.
	const visibleLinks = useMemo(
		() => (bounds ? links.filter((link) => link.segments.some((segment) => nearView(segment, bounds, 12))) : links),
		[bounds, links],
	);
	const [hover, setHover] = useState<BusLink[]>([]);
	const hovered = useMemo(() => {
		if (entry) return visibleLinks.filter((link) => legend.group(link).key === entry.key);
		if (!hover.length) return [];
		const selected = new Set(hover);
		return visibleLinks.filter((link) => selected.has(link));
	}, [visibleLinks, hover, entry, legend]);
	const sources = new Set(hovered.map((link) => link.from));
	const targets = new Set(hovered.map((link) => link.to));
	const width = layout.width * zoom;
	return (
		<div
			className="flow-map"
			data-scene={!!scene}
			data-tracing={!!hovered.length && !entry}
			data-legend={entry ? (entry.key === "family" && legend.mode === "relationship" ? "family" : "other") : undefined}
			style={{ width }}
		>
			<FlowHeaders {...headers} layout={layout} zoom={zoom} focused={!!scene}>
				<div
					ref={ref}
					className="absolute left-0 top-0 origin-top-left"
					style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}
				>
					{scene && <FlowFocusGuides scene={scene} />}
					<FlowConnections
						legend={legend}
						filtering={!!entry}
						hovered={hovered}
						onHover={setHover}
						bounds={bounds}
						routes={links}
						links={visibleLinks}
						path={path}
						zoom={zoom}
						tracing={tracing}
						onInspect={inspect}
					/>
					{layout.columns.flatMap((column) =>
						column.cards.map((card) => {
							const position = layout.positions.get(card.id);
							if (
								bounds &&
								position &&
								card.id !== pin &&
								(position.x > bounds.right ||
									position.x + CARD_WIDTH < bounds.left ||
									position.y > bounds.bottom ||
									position.y + CARD_HEIGHT < bounds.top)
							)
								return null;
							return (
								<div
									key={card.id}
									className="flow-node"
									data-direction={scene && column.step ? (column.step < 0 ? "up" : "down") : undefined}
									data-source={sources.has(card.id)}
									data-target={targets.has(card.id)}
									style={{
										left: position?.x,
										top: position?.y,
										width: CARD_WIDTH,
										height: CARD_HEIGHT,
									}}
								>
									<CardContent card={card} renderCard={renderCard} />
								</div>
							);
						}),
					)}
				</div>
				{children}
			</FlowHeaders>
		</div>
	);
}
