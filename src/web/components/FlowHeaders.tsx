import type { ReactNode } from "react";
import { getMilestoneLabel } from "../../core/milestone-lifecycle";
import type { Milestone } from "../../types";
import { useI18n } from "../contexts/I18nContext";
import { flowStatusSegments } from "../lib/flow-colors";
import type { FlowCard } from "../lib/flow-graph";
import { type FlowLayout, isHorizontalGroup, RIBBON } from "../lib/flow-layout";

function StatusRing({ cards: column }: { cards: FlowCard[] }) {
	const { t } = useI18n();
	const cards = column.filter((card) => !card.node?.outsideScope);
	if (!cards.length) return null;
	const segments: string[] = [];
	const summary: string[] = [];
	let start = 0;
	for (const { value, color, label } of flowStatusSegments(cards, t, "ring")) {
		const end = start + (100 * value) / cards.length;
		segments.push(`${color} ${start}% ${end}%`);
		summary.push(value + " " + label);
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

export interface HeaderOptions {
	group: string;
	milestones: Milestone[];
	showProgress: boolean;
	toggle: (key: string) => void;
}

interface Props extends HeaderOptions {
	layout: FlowLayout;
	zoom: number;
	focused: boolean;
	children: ReactNode;
}

export default function FlowHeaders({ layout, zoom, focused, group, milestones, showProgress, toggle, children }: Props) {
	const { t, tPlural } = useI18n();
	const roadmap = isHorizontalGroup(group);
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
		const label = band.key ? (group === "milestone" ? getMilestoneLabel(band.key, milestones) : band.key) : empty;
		const total = band.cards.filter((card) => !card.node?.outsideScope).length;
		const done = band.cards.filter((c) => c.state === "done").length;
		return (
			<button
				type="button"
				key={band.key}
				className="flow-ribbon focus-ring"
				aria-expanded={!band.closed}
				title={
					showProgress && total > 0
						? label +
							" · " +
							t("common.percentCompleted", {
								percent: Math.round((done / total) * 100),
								done,
								total,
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
					{total ? (showProgress ? done + "/" + total : total) : t("flow.outside")}
				</span>
			</button>
		);
	}
	return (
		<>
			{!focused && (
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
				{!focused &&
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
				{children}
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
		</>
	);
}
