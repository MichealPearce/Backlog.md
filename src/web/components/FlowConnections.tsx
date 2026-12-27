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
	path: ReadonlyMap<string, unknown>;
	zoom: number;
	tracing: boolean;
	onInspect: (links: BusLink[], event: React.MouseEvent<SVGPathElement>) => void;
}

function routePaint(legend: FlowLegend, active: BusLink[], filtering: boolean, hovered: boolean) {
	const selected = new Set(active);
	function tone(link: BusLink) {
		if (legend.mode === "default" && !filtering && selected.has(link)) return "var(--color-accent-strong)";
		return legend.group(link).color;
	}
	function stroke(link: BusLink, part: "route" | "crossing") {
		const width = hovered && part === "route" ? 2.5 : 2;
		const idle = part === "route" ? 1 : 0.72;
		const highlighted = selected.has(link);
		return {
			stroke: tone(link),
			strokeWidth: highlighted ? width : 1.5,
			opacity: highlighted ? 1 : filtering ? 0.12 : active.length ? 0.25 : idle,
		};
	}
	return { selected, tone, stroke };
}

function FlowMarkers({
	priority,
	filtering,
	bounds,
	links,
	active,
	zoom,
	paint: { selected, tone, stroke },
	animate,
	onHover,
	onInspect,
}: Pick<Props, "bounds" | "onHover" | "onInspect" | "filtering" | "links" | "zoom"> & {
	priority: (link: BusLink) => number;
	active: BusLink[];
	paint: ReturnType<typeof routePaint>;
	animate: boolean;
}) {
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
							<path d="M0 -1.5V1.5" {...stroke(bottom, "crossing")} />
							<path d={bridge} stroke="var(--color-paper)" strokeWidth="4.5" strokeLinecap="butt" />
							<path d={bridge} {...stroke(top, "crossing")} />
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
	const paint = routePaint(legend, active, filtering, hovered.length > 0);
	const { priority } = legend;
	const painted = useMemo(() => links.toSorted((a, b) => priority(a) - priority(b)), [links, priority]);
	const trace = filtering || hovered.length > 0 || (active.length > 0 && active.length < routes.length);
	function draw(link: BusLink) {
		return (
			<path
				key={link.from + ":" + link.to}
				data-from={link.from}
				data-to={link.to}
				d={link.line}
				{...paint.stroke(link, "route")}
			/>
		);
	}
	return (
		<svg aria-hidden="true" className="flow-lines" onMouseLeave={() => onHover([])}>
			{painted.map((link) => (trace && paint.selected.has(link) ? null : draw(link)))}
			{trace && painted.filter((link) => paint.selected.has(link)).map(draw)}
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
				paint={paint}
				animate={trace}
			/>
		</svg>
	);
}
