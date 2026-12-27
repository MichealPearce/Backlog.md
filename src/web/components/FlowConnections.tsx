import type { FlowLegend } from "../lib/flow-colors";
import { useMemo } from "react";
import {
	type ArrowViewport,
	arrowScale,
	busArrows,
	busCrossings,
	sharedLinks,
	type BusLink,
} from "../lib/flow-routing";

interface Props {
	legend: FlowLegend;
	filtering: boolean;
	bounds?: ArrowViewport;
	routes: BusLink[];
	hovered: BusLink[];
	onHover: (links: BusLink[]) => void;
	links: BusLink[];
	path: Set<string>;

	zoom: number;
	tracing: boolean;
	onInspect: (links: BusLink[], event: React.MouseEvent<SVGPathElement>) => void;
}

function FlowMarkers({
	priority,
	filtering,
	bounds,
	links,
	active,
	zoom,
	tone,
	animate,
	onHover,
	onInspect,
}: Pick<Props, "bounds" | "onHover" | "onInspect"> & {
	priority: (link: BusLink) => number;
	filtering: boolean;
	links: BusLink[];
	active: BusLink[];
	zoom: number;
	tone: (link: BusLink) => string;
	animate: boolean;
}) {
	const selected = new Set(active);
	function visibleRoute(routes: Set<BusLink>) {
		let best: BusLink | undefined;
		for (const route of routes) {
			if (
				!best ||
				(selected.has(route) !== selected.has(best) ? selected.has(route) : priority(route) > priority(best))
			)
				best = route;
		}
		return best;
	}
	const crossings = useMemo(() => (bounds ? busCrossings(links, bounds) : []), [links, bounds]);
	const showArrows = !filtering || active.length > 0;
	const arrows =
		bounds && showArrows
			? busArrows(active.length ? active : links, zoom, !!active.length, bounds, links, priority)
			: [];
	const scale = arrowScale(zoom) / zoom;
	return (
		<g>
			{zoom >= 0.35 &&
				crossings.map(({ x, y, across, down }) => {
					const top = visibleRoute(across);
					const bottom = visibleRoute(down);
					if (!top || !bottom) return null;
					const radius = Math.min(8, 6 * scale);
					const bridge = `M${-radius} 0 C${-radius / 2} 0 ${-radius / 2} ${-radius} 0 ${-radius} S${radius / 2} 0 ${radius} 0`;
					const hit = (d: string, routes: Set<BusLink>) => (
						<path
							className="flow-hit"
							d={d}
							stroke="transparent"
							strokeWidth={Math.min(radius, 7 / zoom)}
							onMouseEnter={() => onHover([...routes])}
							onClick={(event) => onInspect([...routes], event)}
						/>
					);
					return (
						<g className="flow-crossing" key={`cross-${x}-${y}`} transform={`translate(${x} ${y})`}>
							<path d={`M${-radius} 0H${radius}`} stroke="var(--color-paper)" strokeWidth="3" strokeLinecap="butt" />
							<path
								d="M0 -1.5V1.5"
								stroke={tone(bottom)}
								strokeWidth={selected.has(bottom) ? 2 : 1.5}
								opacity={selected.has(bottom) ? 1 : filtering ? 0.12 : active.length ? 0.25 : 0.72}
							/>
							<path d={bridge} stroke="var(--color-paper)" strokeWidth="4.5" strokeLinecap="butt" />
							<path
								d={bridge}
								stroke={tone(top)}
								strokeWidth={selected.has(top) ? 2 : 1.5}
								opacity={selected.has(top) ? 1 : filtering ? 0.12 : active.length ? 0.25 : 0.72}
							/>
							{hit(`M0 ${-radius}V${radius}`, down)}
							{hit(bridge, across)}
						</g>
					);
				})}
			{arrows.map(({ x, y, angle, link, opacity }) => (
				<g
					opacity={opacity}
					key={x + ":" + y + ":" + angle}
					transform={`translate(${x} ${y}) rotate(${angle}) scale(${scale})`}
				>
					<g
						className={animate ? "flow-motion" : undefined}
						style={animate ? { animationDelay: -((x + y) % 160) / 100 + "s" } : undefined}
					>
						<path d="M-3 -4L2 0L-3 4" stroke="var(--color-paper)" strokeWidth="4" />
						<path d="M-3 -4L2 0L-3 4" stroke={tone(link)} strokeWidth="2" />
					</g>
				</g>
			))}
		</g>
	);
}

export default function FlowConnections({
	legend,
	filtering,
	bounds,
	routes,
	links,
	path,

	zoom,
	tracing,
	onInspect,
	hovered,
	onHover,
}: Props) {
	const active =
		filtering || hovered.length
			? hovered
			: tracing
				? routes.filter((link) => path.has(link.from) && path.has(link.to))
				: [];
	const highlight = new Set(active);
	const { priority } = legend;
	const painted = useMemo(() => links.toSorted((a, b) => priority(a) - priority(b)), [links, priority]);
	const trace = filtering || hovered.length > 0 || (active.length > 0 && active.length < routes.length);
	function tone(link: BusLink) {
		if (legend.mode === "default" && !filtering && highlight.has(link)) return "var(--color-accent-strong)";
		return legend.group(link).color;
	}
	function draw(link: BusLink) {
		const selected = highlight.has(link);
		return (
			<path
				key={link.from + ":" + link.to}
				data-from={link.from}
				data-to={link.to}
				d={link.line}
				stroke={tone(link)}
				strokeWidth={selected ? (hovered.length ? 2.5 : 2) : 1.5}
				opacity={selected ? 1 : filtering ? 0.12 : active.length ? 0.25 : 1}
			/>
		);
	}
	return (
		<svg aria-hidden="true" className="flow-lines" onMouseLeave={() => onHover([])}>
			{painted.map((link) => (trace && highlight.has(link) ? null : draw(link)))}
			{trace && painted.filter((link) => highlight.has(link)).map(draw)}
			{links.map((link) => {
				function hits(event: React.MouseEvent<SVGPathElement>) {
					const rect = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
					if (!rect) return [link];
					const result = sharedLinks(
						links,
						{ x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom },
						5 / zoom,
						hovered,
					);
					return result.length ? result : [link];
				}
				return (
					<path
						key={"hit:" + link.from + ":" + link.to}
						className="flow-hit"
						d={link.line}
						stroke="transparent"
						strokeWidth={12 / zoom}
						onMouseMove={(event) => {
							const next = hits(event);
							if (next.length !== hovered.length || next.some((item, i) => item !== hovered[i])) onHover(next);
						}}
						onClick={(event) => onInspect(hits(event), event)}
					/>
				);
			})}
			<FlowMarkers
				priority={priority}
				filtering={filtering}
				onHover={onHover}
				onInspect={onInspect}
				bounds={bounds}
				links={routes}
				active={active}
				zoom={zoom}
				tone={tone}
				animate={trace}
			/>
		</svg>
	);
}
