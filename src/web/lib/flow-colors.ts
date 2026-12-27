import { getMilestoneLabel } from "../../core/milestone-lifecycle";
import type { Milestone } from "../../types";
import type { TranslateFn } from "../contexts/I18nContext";
import type { FlowCard, FlowGraph } from "./flow-graph";
import type { FlowLayout } from "./flow-layout";
import type { BusLink } from "./flow-routing";

export const lineModes = ["default", "readiness", "chain", "source", "destination", "status", "milestone"] as const;
export type LineMode = (typeof lineModes)[number] | "relationship";

export const statusColors = {
	done: "var(--color-syntax-string)",
	ready: "var(--color-accent-strong)",
	active: "var(--color-syntax-keyword)",
	waiting: "var(--color-ink-3)",
};

export function flowStatusLabels(t: TranslateFn) {
	return {
		done: t("stats.completed"),
		active: t("stats.inProgress"),
		ready: t("tasks.ready"),
		waiting: t("flow.waiting"),
	};
}

export function flowStatusSegments(cards: FlowCard[], t: TranslateFn, order: "toolbar" | "ring") {
	const labels = flowStatusLabels(t);
	const counts = new Map<FlowCard["state"], number>();
	// Rings follow card order. The toolbar keeps a fixed left-to-right order.
	if (order === "toolbar") {
		for (const key of Object.keys(statusColors) as FlowCard["state"][]) counts.set(key, 0);
	}
	for (const { state } of cards) counts.set(state, (counts.get(state) ?? 0) + 1);
	return [...counts]
		.filter(([, value]) => value > 0)
		.map(([key, value]) => ({ key, value, color: statusColors[key], label: labels[key] }));
}

const palette = ["syntax-keyword", "syntax-number", "syntax-string", "flow-purple", "accent-strong", "flow-pink"];

function routeColor(key: string, used?: Set<string>) {
	let hash = 0;
	for (const char of key) hash = (31 * hash + char.charCodeAt(0)) >>> 0;
	for (let offset = 0; offset < palette.length; offset++) {
		const color = `var(--color-${palette[(hash + offset) % palette.length]})`;
		if (!used?.has(color)) return color;
	}
	return `var(--color-${palette[hash % palette.length]})`;
}

interface LineGroup {
	key: string;
	label: string;
	color: string;
}
export interface LegendEntry extends LineGroup {
	count: number;
}

// A sequence continues only through tasks with one prerequisite and one successor.
// Use graph IDs rather than route objects so detours and viewport changes keep the same colors.
function chainColors(graph: FlowGraph) {
	const colors = new Map<string, LineGroup>();
	const atJunction = new Map<string, Set<string>>();
	const continues = (id: string) => graph.parents.get(id)?.size === 1 && graph.dependents.get(id)?.size === 1;
	for (const [from, targets] of graph.dependents) {
		if (continues(from)) continue;
		for (const to of targets) {
			const edges = [`${from}:${to}`];
			let end = to;
			while (continues(end)) {
				const next = graph.dependents.get(end)?.values().next().value;
				if (!next) break;
				edges.push(`${end}:${next}`);
				end = next;
			}
			const startColors = atJunction.get(from) ?? new Set<string>();
			const endColors = atJunction.get(end) ?? new Set<string>();
			const color = routeColor(`${from}:${to}`, new Set([...startColors, ...endColors]));
			atJunction.set(from, startColors.add(color));
			atJunction.set(end, endColors.add(color));
			const label = end === to ? `${from} → ${to}` : `${from} → ${to} … ${end}`;
			const group = { key: `${from}:${to}`, label, color };
			for (const edge of edges) colors.set(edge, group);
		}
	}
	return (link: BusLink) => colors.get(`${link.from}:${link.to}`);
}

// Later groups paint over earlier ones. Named groups use a stable order across viewports.
const paintOrder: Partial<Record<LineMode, string[]>> = {
	default: ["other", "primary", "back"],
	readiness: ["done", "active", "unfinished", "unresolved"],
	status: ["done", "ready", "active", "waiting"],
	relationship: ["family", "down", "up"],
};

export type FlowLegend = ReturnType<typeof flowLegend>;

export function flowLegend(
	mode: LineMode,
	graph: FlowGraph,
	layout: FlowLayout,
	milestones: Milestone[],
	t: TranslateFn,
	relatives: number,
) {
	const entries = new Map<string, LegendEntry>();
	const assignments = new Map<BusLink, LegendEntry>();
	const steps = new Map<string, number>();
	for (const column of layout.columns) {
		for (const card of column.cards) steps.set(card.id, column.step);
	}
	const cards = new Map(graph.visible.map((card) => [card.id, card]));
	const chain = mode === "chain" ? chainColors(graph) : undefined;
	const labels = flowStatusLabels(t);
	const family = { key: "family", label: t("stats.epicsProgress"), color: "var(--color-flow-purple)" };
	function group(link: BusLink): LineGroup {
		const card = cards.get(mode === "destination" ? link.to : link.from);
		const other = { key: "other", label: t("flow.otherLines"), color: "var(--color-flow-purple)" };
		if (!card) return other;
		switch (mode) {
			case "default":
				if (link.returning) return { key: "back", label: t("flow.returnLines"), color: "var(--color-you)" };
				if (layout.chain.has(link.from) && layout.chain.has(link.to))
					return { key: "primary", label: t("flow.primary"), color: statusColors.active };
				return other;
			case "relationship":
				if ((steps.get(link.from) ?? 0) < 0)
					return { key: "up", label: t("common.dependencies"), color: "var(--color-you)" };
				if ((steps.get(link.to) ?? 0) > 0)
					return { key: "down", label: t("taskDetails.dependents"), color: statusColors.done };
				return family;
			case "chain":
				return chain?.(link) ?? other;
			case "source":
			case "destination":
				return {
					key: card.id,
					label: card.task ? `${card.id} · ${card.task.title}` : card.id,
					color: routeColor(card.id),
				};
			case "milestone":
				return {
					key: card.milestone,
					label: card.milestone ? getMilestoneLabel(card.milestone, milestones) : t("tasks.noMilestone"),
					color: card.milestone ? routeColor(card.milestone) : "var(--color-you)",
				};
			case "readiness":
				if (card.node?.step === null)
					return { key: "unresolved", label: t("flow.unresolved"), color: "var(--color-blocked)" };
				if (card.state === "ready" || card.state === "waiting")
					return { key: "unfinished", label: t("flow.unfinished"), color: "var(--color-you)" };
				return { key: card.state, label: labels[card.state], color: statusColors[card.state] };
			case "status":
				return {
					key: card.state,
					label: labels[card.state],
					color: card.state === "waiting" ? "var(--color-you)" : statusColors[card.state],
				};
		}
	}
	for (const link of layout.links) {
		const info = group(link);
		const entry = entries.get(info.key) ?? { ...info, count: 0 };
		entry.count++;
		entries.set(info.key, entry);
		assignments.set(link, entry);
	}
	if (mode === "relationship" && relatives) {
		const entry = entries.get(family.key) ?? { ...family, count: 0 };
		entry.count += relatives;
		entries.set(entry.key, entry);
	}
	const keys = paintOrder[mode] ?? [...entries.keys()].sort();
	const ranks = new Map(keys.map((key, index) => [key, index]));
	const lookup = (link: BusLink) => assignments.get(link) ?? group(link);
	const priority = (link: BusLink) => ranks.get(lookup(link).key) ?? -1;
	return { entries, group: lookup, priority, mode };
}
