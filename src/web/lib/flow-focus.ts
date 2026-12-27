import type { FlowGraph, Focus } from "./flow-graph";
import { type FlowLayout, rankCards } from "./flow-layout";
import { CARD_HEIGHT, CARD_WIDTH, type ExpandedCard, type Point, rounded, routeBus } from "./flow-routing";

const row = CARD_HEIGHT + 24;
const centerWidth = 296;
const sideWidth = CARD_WIDTH + 64;

// The central column is a family tree. Only actual dependency edges enter the bus.
export function layoutFocus(graph: FlowGraph, focus: Focus, detailHeight: number, expanded?: ExpandedCard) {
	const { id } = focus;
	const records = new Map(graph.visible.map((card) => [card.id, card]));
	const task = records.get(id)?.task;
	const parent = task && graph.hierarchy.parentOf(task);
	const children = graph.children.get(id) ?? [];
	const { levels, includesLink } = graph.path(id, focus);
	if (parent) levels.set(parent.id, 0);
	for (const child of children) levels.set(child, 0);
	// Rank only siblings against one another. External dependencies stay in the main view.
	const childCards = children.flatMap((key) => {
		const card = records.get(key);
		return card ? [card] : [];
	});
	const childRanks = rankCards(childCards, graph);
	const steps = [...new Set(childRanks.values())].sort((a, b) => a - b);
	const childWidth = steps.length * sideWidth;
	const first = Math.min(...levels.values());
	const last = Math.max(...levels.values());
	const columns: FlowLayout["columns"] = [];
	let width = Math.max(0, childWidth / 2 - (-first * sideWidth + centerWidth / 2));
	for (let step = first; step <= last; step++) {
		const size = step === 0 ? centerWidth : sideWidth;
		columns.push({ x: width, width: size, step, cards: [] });
		width += size;
	}
	const rank = new Map<string, number>();
	const edges: { from: string; to: string }[] = [];
	for (const [key, level] of levels) {
		const card = records.get(key);
		if (!card) continue;
		rank.set(key, level - first);
		columns[level - first]?.cards.push(card);
		for (const to of graph.dependents.get(key) ?? []) {
			if (childRanks.has(key) && childRanks.has(to)) continue;
			if (levels.has(to) && includesLink({ from: key, to })) edges.push({ from: key, to });
		}
	}
	const center = columns[-first];
	if (!center) throw new Error("Focus layout requires a central column");
	const family = [parent?.id, id, ...children];
	center.cards = family.flatMap((key) => {
		const card = key && records.get(key);
		return card ? [card] : [];
	});
	const spread = Math.max(0, ...columns.filter((c) => c.step !== 0).map((c) => (c.cards.length * row - 24) / 2));
	const half = Math.max(CARD_HEIGHT, detailHeight) / 2;
	const parentSpace = parent ? CARD_HEIGHT + 32 : 0;
	const middle = 34 + Math.max(spread, half + parentSpace);
	const centerX = center.x + center.width / 2;
	width = Math.max(width, centerX + childWidth / 2);
	// A single child column fits under the focus. Wider trees clear both side columns.
	const childTop = middle + (steps.length > 1 ? Math.max(half, spread) + 56 : half + 44);
	const childColumns = steps.map((step, index) => ({
		x: centerX - childWidth / 2 + index * sideWidth,
		width: sideWidth,
		cards: childCards.filter((card) => childRanks.get(card.id) === step),
	}));
	const rows = Math.max(0, ...childColumns.map((col) => col.cards.length));
	const childBottom = childTop + rows * row - 24;
	const height = Math.max(middle + Math.max(half, spread), rows ? childBottom : 0) + 42;
	const positions = new Map<string, Point>();
	for (const column of columns) {
		const x = column.x + (column.width - CARD_WIDTH) / 2;
		for (const [i, card] of column.cards.entries()) {
			let y = middle - CARD_HEIGHT / 2 + (i - (column.cards.length - 1) / 2) * row;
			if (column.step === 0) {
				if (card.id === id) y = middle - CARD_HEIGHT / 2;
				else if (card.id === parent?.id) {
					positions.set(card.id, { x, y: middle - half - parentSpace });
					continue;
				} else continue;
			}
			positions.set(card.id, { x, y });
		}
	}
	const childEdges: typeof edges = [];
	for (const [index, column] of childColumns.entries()) {
		for (const [i, card] of column.cards.entries()) {
			childRanks.set(card.id, index);
			positions.set(card.id, {
				x: column.x + (sideWidth - CARD_WIDTH) / 2,
				y: childTop + ((rows - column.cards.length) * row) / 2 + i * row,
			});
			for (const to of graph.dependents.get(card.id) ?? []) {
				if (childRanks.has(to)) childEdges.push({ from: card.id, to });
			}
		}
	}
	// A dependency within the family uses its hierarchy branch instead of a return bus.
	const linked = new Set<string>();
	const fork = childTop - 18;
	const familyLinks = [];
	const sideEdges: typeof edges = [];
	for (const edge of edges) {
		const other = edge.from === id ? edge.to : edge.to === id ? edge.from : undefined;
		const position = other && positions.get(other);
		if (!other || !position || (other !== parent?.id && !childRanks.has(other))) {
			sideEdges.push(edge);
			continue;
		}
		linked.add(other);
		const above = other === parent?.id;
		const stacked = !above && childColumns[childRanks.get(other) ?? 0]?.cards[0]?.id !== other;
		const start = { x: centerX, y: middle + (above ? -half : half) };
		const end = { x: position.x + CARD_WIDTH / 2, y: position.y + (above ? CARD_HEIGHT : 0) };
		const route = familyRoute(start, end, fork, stacked, edge.to === id);
		familyLinks.push({ ...edge, ...route, returning: false });
	}
	const layout: FlowLayout = {
		positions,
		columns,
		width,
		height,
		links: [
			...familyLinks,
			...routeBus(sideEdges, positions, columns, rank, 24, expanded),
			...routeBus(childEdges, positions, childColumns, childRanks, 24),
		],
		chain: new Set(),
		independent: [],
		stalled: [],
		bands: [],
	};
	return {
		layout,
		middle,
		half,
		cardWidth: expanded?.width ?? CARD_WIDTH,
		centerX,
		linked,
		horizontal(key: string, ids?: Set<string>) {
			if (!ids || !linked.size) return ids;
			if (key === id) return new Set([...ids].filter((other) => !linked.has(other)));
			if (linked.has(key) && ids.has(id)) return new Set([...ids].filter((other) => other !== id));
			return ids;
		},
		fork,
		childTop,
		childColumns,
		parent: parent?.id,
		children,
	};
}

// A lower sibling reaches the shared fork through the gutter beside the cards above it.
function familyRoute(start: Point, end: Point, fork: number, stacked: boolean, reverse: boolean) {
	const points = [start];
	const track = stacked ? end.x - sideWidth / 2 : end.x;
	if (track !== start.x) points.push({ x: start.x, y: fork }, { x: track, y: fork });
	if (stacked) points.push({ x: track, y: end.y - 12 }, { x: end.x, y: end.y - 12 });
	points.push(end);
	if (reverse) points.reverse();
	// Even the shortest hierarchy gap needs a direction cue.
	const target = reverse ? start : end;
	const sign = Math.sign(end.y - start.y) * (reverse ? -1 : 1);
	const arrow = `M${target.x - 4} ${target.y - sign * 9}l4 ${sign * 5} 4 ${-sign * 5}`;
	const { line, segments } = rounded(points);
	return { points, segments, line: line + arrow };
}
