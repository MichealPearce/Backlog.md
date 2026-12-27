import type { FlowLegend, LegendEntry } from "../lib/flow-colors";
import { useLayoutEffect, useRef, memo, type ReactNode, type RefObject, useState, useEffect, useMemo } from "react";
import { getMilestoneLabel } from "../../core/milestone-lifecycle";
import type { Milestone } from "../../types";
import { useI18n } from "../contexts/I18nContext";
import type { layoutFocus } from "../lib/flow-focus";
import type { FlowCard } from "../lib/flow-graph";
import { type FlowLayout, RIBBON } from "../lib/flow-layout";
import {
	CARD_HEIGHT,
	CARD_WIDTH,
	type ArrowViewport,
	nearView,
	type BusLink,
	type ExpandedCard,
	avoidExpandedCard,
} from "../lib/flow-routing";
import FlowConnections from "./FlowConnections";

function StatusRing({ cards }: { cards: FlowCard[] }) {
	const { t } = useI18n();
	const labels = {
		ready: t("tasks.ready"),
		active: t("stats.inProgress"),
		waiting: t("flow.waiting"),
		done: t("stats.completed"),
	};
	const colors = { ready: "accent-strong", active: "syntax-keyword", waiting: "ink-3", done: "syntax-string" };
	const segments: string[] = [];
	const summary: string[] = [];
	let start = 0;
	for (const [state, items] of Map.groupBy(cards, (card) => card.state)) {
		const end = start + (100 * items.length) / cards.length;
		segments.push(`var(--color-${colors[state]}) ${start}% ${end}%`);
		summary.push(items.length + " " + labels[state]);
		start = end;
	}
	return (
		<span
			className="flow-ring"
			title={summary.join(" · ")}
			style={{ background: segments.length ? `conic-gradient(${segments.join(",")})` : undefined }}
		>
			<span>{cards.length}</span>
		</span>
	);
}

function FocusGuides({ scene, width }: { scene: ReturnType<typeof layoutFocus>; width: number }) {
	const { t } = useI18n();
	const { layout, centerX, middle, half, children, parent } = scene;
	const { childTop, childColumns } = scene;
	const base = middle + half;
	const fork = childColumns.length > 1 ? childTop - 18 : childTop;
	const parentTop = parent && layout.positions.get(parent)?.y;
	const familyAxis = { left: centerX - CARD_WIDTH / 2, width: CARD_WIDTH };
	const labelY = (base + fork) / 2;
	return (
		<>
			{layout.columns.map((column) => {
				if (!column.step) return null;
				const incoming = column.step < 0;
				const adjacent = Math.abs(column.step) === 1;
				const first = layout.positions.get(column.cards[0]?.id ?? "");
				if (!first) return null;
				// Keep the count nearest the port on both sides.
				const length = Math.min(140, (incoming ? layout.height - middle : middle) - 18);
				const axis = adjacent
					? {
							left: centerX + (incoming ? -1 : 1) * (width / 2 + 11),
							top: middle + (incoming ? 1 : -1) * (16 + length / 2),
							width: length,
							transform: `translate(-50%, -50%) rotate(${incoming ? -90 : 90}deg)`,
							justifyContent: "flex-end",
						}
					: { left: column.x, width: column.width, top: first.y - 26 };
				return (
					<div
						key={column.step}
						data-direction={incoming ? "up" : "down"}
						className="flow-axis"
						style={{ ...axis, height: 18 }}
					>
						<div className="truncate">{incoming ? t("common.dependencies") : t("taskDetails.dependents")}</div>
						<span>{column.cards.length}</span>
					</div>
				);
			})}
			{typeof parentTop === "number" && (
				<>
					<div className="flow-axis" style={{ ...familyAxis, top: middle - half - 25, height: 18 }}>
						{t("common.parent")}
					</div>
					<div className="flow-stem" style={{ left: centerX, top: parentTop + CARD_HEIGHT, height: 5 }} />
					<div className="flow-stem" style={{ left: centerX, top: middle - half - 5, height: 5 }} />
				</>
			)}
			{children.length > 0 && (
				<div className="flow-axis" style={{ ...familyAxis, top: labelY - 9, height: 18 }}>
					{t("taskDetails.subtasks")} <span>{children.length}</span>
				</div>
			)}
			{children.length > 0 && childTop > base && (
				<svg className="flow-family-links" aria-hidden="true" width={layout.width} height={layout.height}>
					<path d={`M${centerX} ${base} V${labelY - 11} M${centerX} ${labelY + 11} V${fork}`} />
					{childColumns.map((column) => {
						const x = column.x + column.width / 2;
						const bend = Math.sign(x - centerX) * 7;
						let d = bend ? `M${centerX} ${fork} H${x - bend} Q${x} ${fork} ${x} ${fork + 7}` : `M${x} ${fork}`;
						for (const card of column.cards) {
							const position = layout.positions.get(card.id);
							if (position) d += ` V${position.y} M${x} ${position.y + CARD_HEIGHT}`;
						}
						return <path key={x} d={d} />;
					})}
				</svg>
			)}
		</>
	);
}

interface Props {
	legend: FlowLegend;
	entry?: LegendEntry;
	pin?: string;
	layout: FlowLayout;
	group: string;
	milestones: Milestone[];
	zoom: number;
	path: Set<string>;
	scene?: ReturnType<typeof layoutFocus>;
	obstacle?: ExpandedCard;
	tracing: boolean;
	showProgress: boolean;
	toggle: (key: string) => void;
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
		measure();
		const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : undefined;
		observer?.observe(view);
		observer?.observe(map);
		view.addEventListener("scroll", measure);
		return () => {
			observer?.disconnect();
			view.removeEventListener("scroll", measure);
		};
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
	showProgress,
	group,
	milestones,
	zoom,
	path,
	scene,
	obstacle,
	tracing,
	toggle,
	inspect,
	renderCard,
}: Props) {
	const { t, tPlural } = useI18n();
	const links = useMemo(
		() =>
			obstacle
				? avoidExpandedCard(layout.links, obstacle, layout.positions, layout.columns, layout.height, path)
				: layout.links,
		[layout, obstacle, path],
	);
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
	const roadmap = group === "milestone";
	const width = layout.width * zoom;
	const height = layout.height * zoom;
	const empty =
		group === "milestone"
			? t("tasks.noMilestone")
			: group === "priority"
				? t("tasks.noPriority")
				: group === "label"
					? t("tasks.noLabels")
					: t("tasks.unassigned");
	const numbered = roadmap || layout.columns.some((col) => col.cards.some((card) => card.node?.step !== col.step));
	const ribbons = layout.bands.filter((b) => roadmap && b.key);
	function ribbon(band: FlowLayout["bands"][number]) {
		const label = band.key ? (roadmap ? getMilestoneLabel(band.key, milestones) : band.key) : empty;
		const done = band.cards.filter((c) => c.state === "done").length;
		return (
			<button
				type="button"
				key={band.key}
				className="flow-ribbon focus-ring"
				aria-expanded={!band.closed}
				title={
					showProgress
						? label +
							" · " +
							t("common.percentCompleted", {
								percent: Math.round((done / band.cards.length) * 100),
								done,
								total: band.cards.length,
							})
						: label
				}
				onClick={() => toggle(band.key)}
				style={{ width: roadmap && band.key ? band.size * zoom : undefined }}
			>
				<span className="flow-ribbon-label">
					<span>{band.closed ? "▸" : "▾"}</span>
					<span className="truncate">{label}</span>
				</span>
				<span className="ml-auto text-xs text-ink-2">
					{showProgress && done + "/"}
					{band.cards.length}
				</span>
			</button>
		);
	}
	return (
		<div
			className="flow-map"
			data-scene={!!scene}
			data-tracing={!!hovered.length && !entry}
			data-legend={entry ? (entry.key === "family" && legend.mode === "relationship" ? "family" : "other") : undefined}
			style={{ width }}
		>
			{!scene && (
				<div className="flow-head">
					{ribbons.length > 0 && <div className="flex">{ribbons.map(ribbon)}</div>}
					<div className="flex">
						{layout.columns.map(({ step, x, width, cards }) => {
							const name = numbered
								? t("flow.stepNumber", { count: step })
								: step === 0
									? t("flow.now")
									: tPlural(step, "flow.step", "flow.steps", { count: step });
							return (
								<div key={x} className="flow-column" style={{ width: width * zoom }} title={name}>
									{width * zoom > 70 && <span className="truncate">{name}</span>}
									{width * zoom > 26 && <StatusRing cards={cards} />}
								</div>
							);
						})}
					</div>
				</div>
			)}
			<div className="relative" style={{ height }}>
				{!scene &&
					layout.columns.map((column) => (
						<div
							key={column.x}
							className="absolute inset-y-0 border-r border-line-soft"
							style={{ left: (column.x + column.width) * zoom }}
						/>
					))}
				{ribbons.map((band) => (
					<div
						className="flow-tint absolute inset-y-0"
						key={band.key}
						style={{ left: band.start * zoom, width: band.size * zoom }}
					/>
				))}
				<div
					ref={ref}
					className="absolute left-0 top-0 origin-top-left"
					style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}
				>
					{scene && <FocusGuides scene={scene} width={obstacle?.width ?? CARD_WIDTH} />}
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
				{group !== "none" &&
					layout.bands
						.filter((b) => !roadmap || !b.key)
						.map((band) => (
							<div key={band.key} className="flow-band" style={{ top: band.start * zoom, height: band.size * zoom }}>
								<div className="sticky left-0" style={{ top: RIBBON * (ribbons.length ? 2 : 1) }}>
									{ribbon(band)}
								</div>
							</div>
						))}
			</div>
		</div>
	);
}

export function FlowMinimap({
	visible,
	viewport,
	layout,
	zoom,
}: {
	visible?: Set<string>;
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
		update();
		view.addEventListener("scroll", update);
		const observer = new ResizeObserver(update);
		observer.observe(view);
		return () => {
			view.removeEventListener("scroll", update);
			observer.disconnect();
		};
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
			{[...layout.positions]
				.filter(([id]) => !visible || visible.has(id))
				.map(([id, { x, y }]) => (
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
