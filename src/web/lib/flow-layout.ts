import { createStatusResolver } from "../../utils/terminal-status";
import type { FlowCard, FlowGraph } from "./flow-graph";
import { CARD_HEIGHT, CARD_WIDTH, type Point, routeBus } from "./flow-routing";

export const RIBBON = 36;
export interface Band {
	key: string;
	cards: FlowCard[];
	start: number;
	size: number;
	closed: boolean;
}
interface Column {
	x: number;
	width: number;
	step: number;
	cards: FlowCard[];
}

function groupKey(card: FlowCard, group: string, graph: FlowGraph) {
	switch (group) {
		case "milestone":
			return card.milestone;
		case "assignee":
			return card.task?.assignee[0] ?? "";
		case "label":
			return card.task?.labels[0] ?? "";
		case "priority":
			return card.task?.priority ?? "";
		case "parent":
			return graph.rootOf.get(card.id) ?? card.id;
		default:
			return "";
	}
}

// Layout ranks describe the displayed links. Filtering, folding and historical tasks
// can change these ranks without changing a task's actual readiness.
export function rankCards(cards: FlowCard[], graph: FlowGraph) {
	const byId = new Map(cards.map((card) => [card.id, card]));
	const rank = new Map<string, number>();
	const remaining = new Map<string, number>();
	const queue: FlowCard[] = [];
	for (const card of cards) {
		const count = [...(graph.parents.get(card.id) ?? [])].filter((id) => byId.has(id)).length;
		remaining.set(card.id, count);
		if (!count) queue.push(card);
	}
	for (const card of queue) {
		const step = rank.get(card.id) ?? 0;
		rank.set(card.id, step);
		for (const id of graph.dependents.get(card.id) ?? []) {
			const next = byId.get(id);
			if (!next) continue;
			rank.set(id, Math.max(rank.get(id) ?? 0, step + 1));
			const count = (remaining.get(id) ?? 0) - 1;
			remaining.set(id, count);
			if (!count) queue.push(next);
		}
	}
	// Folding a branch can create a return edge even when the underlying tasks are acyclic.
	for (const card of cards) if (!rank.has(card.id)) rank.set(card.id, card.node?.step ?? 0);
	return rank;
}

function horizontalRanks(bands: Band[], graph: FlowGraph, rank: Map<string, number>) {
	let offset = 0;
	const steps: number[] = [];
	for (const band of bands) {
		if (!band.key) continue;
		const local = rankCards(band.cards, graph);
		band.start = offset;
		band.size = band.closed ? 1 : Math.max(...local.values()) + 1;
		for (const card of band.cards) rank.set(card.id, offset + (band.closed ? 0 : (local.get(card.id) ?? 0)));
		for (let i = 0; i < band.size; i++) steps.push(i);
		offset += band.size;
	}
	// Place unassigned work under the earliest column after its prerequisites.
	const free = bands.find((b) => !b.key);
	if (free) {
		const order = rankCards(free.cards, graph);
		for (const card of [...free.cards].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))) {
			const parents = [...(graph.parents.get(card.id) ?? [])].filter((id) => rank.has(id));
			const next = [...(graph.dependents.get(card.id) ?? [])].flatMap((id) =>
				rank.has(id) && !order.has(id) ? [rank.get(id) ?? 0] : [],
			);
			const after = Math.max(-1, ...parents.map((id) => rank.get(id) ?? -1)) + 1;
			const step = !parents.length && next.length ? Math.max(0, Math.min(...next) - 1) : after;
			rank.set(card.id, step);
		}
	}
	return steps;
}

function primaryPath(cards: FlowCard[], rank: Map<string, number>, graph: FlowGraph) {
	const chain = new Set<string>();
	let current = cards.reduce<FlowCard | undefined>(
		(best, c) => (!best || (rank.get(c.id) ?? 0) > (rank.get(best.id) ?? 0) ? c : best),
		undefined,
	)?.id;
	while (current) {
		chain.add(current);
		const step = rank.get(current) ?? 0;
		current = [...(graph.parents.get(current) ?? [])].find((id) => rank.get(id) === step - 1);
	}
	return chain;
}

export function isHorizontalGroup(group: string) {
	return group === "milestone" || group === "status";
}

export function layoutFlow(
	graph: FlowGraph,
	group: string,
	closed: Set<string>,
	recommended: string | null,
	zoom: number,
	statuses: string[],
) {
	const stalled = graph.visible.filter((c) => c.node?.step === null);
	const resolved = graph.visible.filter((c) => c.node?.step !== null);
	const independent: FlowCard[] = [];
	const connected = resolved.filter((card) => {
		if (
			group !== "none" ||
			graph.parents.has(card.id) ||
			graph.hiddenParents.has(card.id) ||
			graph.dependents.has(card.id)
		)
			return true;
		independent.push(card);
		return false;
	});
	const roadmap = isHorizontalGroup(group);
	const resolveStatus = createStatusResolver(statuses);
	const keyOf = (card: FlowCard) =>
		group === "status" ? resolveStatus(card.task?.status ?? card.node?.status ?? "") : groupKey(card, group, graph);
	const bands: Band[] = [];
	for (const [key, cards] of Map.groupBy(connected, keyOf)) {
		bands.push({ key, cards, closed: group !== "none" && closed.has(key), start: 0, size: 0 });
	}
	if (group === "status") {
		const order = new Map(statuses.map((status, i) => [status, i]));
		bands.sort((a, b) => (order.get(a.key) ?? statuses.length) - (order.get(b.key) ?? statuses.length));
	} else if (group === "milestone")
		bands.sort((a, b) => Number(!a.key) - Number(!b.key) || a.key.localeCompare(b.key, undefined, { numeric: true }));
	const rank = rankCards(connected, graph);
	const steps = roadmap ? horizontalRanks(bands, graph, rank) : [];
	const shown = bands.filter((b) => !b.closed).flatMap((b) => b.cards);
	const chain = primaryPath(shown, rank, graph);
	const count = Math.max(-1, ...rank.values()) + 1;
	const edges = shown.flatMap((card) => [...(graph.parents.get(card.id) ?? [])].map((from) => ({ from, to: card.id })));
	const gap = 28 + Math.min(28, Math.max(0, edges.length / Math.max(1, shown.length) - 1) * 18);
	const columns: Column[] = [];
	let width = 0;
	for (let i = 0; i < count; i++) {
		const busy = edges.filter((e) => (rank.get(e.from) ?? -1) <= i && (rank.get(e.to) ?? 0) > i).length;
		const size = CARD_WIDTH + 60 + Math.min(50, Math.max(0, busy - 4) * 2);
		columns.push({ x: width, width: size, step: steps[i] ?? i, cards: [] });
		width += size;
	}
	const positions = new Map<string, Point>();
	let height = 28;
	let roadmapBottom = height;
	for (const band of bands) {
		if (roadmap && band.key) {
			const first = columns[band.start];
			const last = columns[band.start + band.size - 1];
			if (first && last) {
				band.start = first.x;
				band.size = last.x + last.width - first.x;
			}
		} else if (group !== "none") {
			if (roadmap) height = roadmapBottom;
			band.start = height;
			height += RIBBON / zoom;
		}
		if (!band.closed) {
			const ordered = [...band.cards].sort(
				(a, b) =>
					Number(chain.has(b.id)) - Number(chain.has(a.id)) ||
					Number(b.id === recommended) - Number(a.id === recommended),
			);
			let bottom = height;
			for (const [i, stack] of Map.groupBy(ordered, (c) => rank.get(c.id) ?? 0)) {
				const column = columns[i];
				if (!column) continue;
				let y = height;
				for (const card of stack) {
					positions.set(card.id, { x: column.x + (column.width - CARD_WIDTH) / 2, y });
					column.cards.push(card);
					y += CARD_HEIGHT + gap;
				}
				bottom = Math.max(bottom, y);
			}
			if (roadmap && band.key) roadmapBottom = Math.max(roadmapBottom, bottom);
			else height = bottom;
		}
		if (roadmap && band.key) continue;
		band.size = height - band.start;
	}
	height = Math.max(height, roadmapBottom);
	const links = routeBus(edges, positions, columns, rank, gap);
	return { columns, positions, links, independent, stalled, width, height, bands, chain };
}
export type FlowLayout = ReturnType<typeof layoutFlow>;
