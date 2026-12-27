export const CARD_WIDTH = 194;
export const CARD_HEIGHT = 84;

export interface Point {
	x: number;
	y: number;
}
interface Edge {
	from: string;
	to: string;
}
export interface Segment {
	vertical: boolean;
	fixed: number;
	start: number;
	end: number;
}
export interface BusLink extends Edge {
	points: Point[];
	line: string;
	returning: boolean;
	segments: Segment[];
}

// Trim straight runs at their rounded corners. The same runs drive the
// direction indicators and hit testing, including where several links overlap.
function rounded(points: Point[]) {
	const segments: Segment[] = [];
	let start = points[0] ?? { x: 0, y: 0 };
	let line = `M${start.x} ${start.y}`;
	for (const [index, bend] of points.entries()) {
		if (!index) continue;
		const next = points[index + 1];
		const vertical = start.x === bend.x;
		const radius = next
			? Math.min(
					9,
					Math.hypot(start.x - bend.x, start.y - bend.y) / 2,
					Math.hypot(next.x - bend.x, next.y - bend.y) / 2,
				)
			: 0;
		const end = { x: bend.x + Math.sign(start.x - bend.x) * radius, y: bend.y + Math.sign(start.y - bend.y) * radius };
		line += `L${end.x} ${end.y}`;
		segments.push({
			vertical,
			fixed: vertical ? start.x : start.y,
			start: vertical ? start.y : start.x,
			end: vertical ? end.y : end.x,
		});
		if (!next) break;
		start = { x: bend.x + Math.sign(next.x - bend.x) * radius, y: bend.y + Math.sign(next.y - bend.y) * radius };
		line += `Q${bend.x} ${bend.y} ${start.x} ${start.y}`;
	}
	return { line, segments };
}

export function routeBus(
	edges: Edge[],
	positions: Map<string, Point>,
	columns: { x: number; width: number; cards: { id: string }[] }[],
	rank: Map<string, number>,
	gap: number,
) {
	const links: BusLink[] = [];
	const rows = columns.map((column) => column.cards.map((card) => positions.get(card.id)?.y ?? 0));
	for (const { from, to } of edges) {
		const a = positions.get(from);
		const b = positions.get(to);
		const first = rank.get(from);
		const last = rank.get(to);
		if (!a || !b || first === undefined || last === undefined) continue;
		let y = a.y + CARD_HEIGHT / 2;
		const target = b.y + CARD_HEIGHT / 2;
		const points = [{ x: a.x + CARD_WIDTH, y }];
		const turn = (x: number, next: number) => {
			if (next === y) return;
			points.push({ x, y }, { x, y: next });
			y = next;
		};
		if (first >= last) {
			const exit = columns[first];
			turn(exit ? exit.x + exit.width - 6 : a.x + CARD_WIDTH + 22, 10);
			turn((columns[last]?.x ?? 0) + 6, target);
		} else {
			for (let i = first + 1; i <= last; i++) {
				const x = columns[i]?.x ?? 0;
				// A long link can go straight through empty space or share the nearest gutter.
				const obstacle = rows[i]?.find((top) => y >= top - 6 && y <= top + CARD_HEIGHT + 6);
				if (i === last) turn(x, target);
				else if (obstacle !== undefined) turn(x, obstacle + CARD_HEIGHT + gap / 2);
			}
		}
		points.push({ x: b.x, y: target });
		links.push({ from, to, points, returning: first >= last, ...rounded(points) });
	}
	return links;
}

/** Measured offsets from the compact node, in the same units as the bus. */
export interface ExpandedCard {
	id: string;
	left: number;
	top: number;
	width: number;
	height: number;
	portY: number;
}

export function avoidExpandedCard(
	links: BusLink[],
	card: ExpandedCard,
	positions: Map<string, Point>,
	columns: { x: number; width: number }[],
	height: number,
	visible: Set<string>,
) {
	const anchor = positions.get(card.id);
	if (!anchor) return links;
	const left = anchor.x + card.left;
	const right = left + card.width;
	const top = anchor.y + card.top;
	const bottom = top + card.height;
	const port = top + card.portY;
	const clearance = 12;
	// Reuse the existing column buses unless the expanded card covers one.
	const column = columns.find((c) => anchor.x >= c.x && anchor.x < c.x + c.width);
	if (!column) return links;
	const west = Math.min(column.x, left - clearance);
	const east = Math.max(column.x + column.width, right + clearance);

	// Find a shared horizontal lane above or below the card, clear of other visible rows.
	const rows = [...visible]
		.flatMap((id) => {
			const p = positions.get(id);
			return id !== card.id && p && p.x < east && p.x + CARD_WIDTH > west ? [p.y] : [];
		})
		.sort((a, b) => a - b);
	let above = top - clearance;
	let below = bottom + clearance;
	for (const row of rows) {
		if (below > row - clearance && below < row + CARD_HEIGHT + clearance) below = row + CARD_HEIGHT + clearance;
	}
	for (const row of rows.toReversed()) {
		if (above > row - clearance && above < row + CARD_HEIGHT + clearance) above = row - clearance;
	}
	function bypass(y: number) {
		if (above < 0) return below;
		if (below > height) return above;
		return y - above < below - y ? above : below;
	}

	return links.map((link) => {
		// Bus paths alternate horizontal runs and vertical turns. Move only obstructed
		// turns, keeping both ends of each vertical run on the same track.
		const points = link.points.map((p) => ({ ...p }));
		const start = points[0];
		const end = points.at(-1);
		if (!start || !end) return link;
		const outgoing = link.from === card.id;
		const incoming = link.to === card.id;
		if (outgoing) {
			start.x = right;
			start.y = port;
		}
		if (incoming) {
			end.x = left;
			end.y = port;
		}
		if (points.length === 2 && start.y !== end.y) {
			const x = outgoing ? east : west;
			points.splice(1, 0, { x, y: start.y }, { x, y: end.y });
		}
		let changed = outgoing || incoming;
		for (let i = 1; i < points.length - 1; i += 2) {
			const a = points[i];
			const b = points[i + 1];
			if (!a || !b) continue;
			if (outgoing && i === 1) {
				a.y = port;
				a.x = b.x = Math.max(a.x, east);
			}
			if (incoming && i === points.length - 3) {
				b.y = port;
				a.x = b.x = Math.min(a.x, west);
			}
			if (
				a.x > left - clearance &&
				a.x < right + clearance &&
				Math.max(a.y, b.y) > top - clearance &&
				Math.min(a.y, b.y) < bottom + clearance
			) {
				a.x = b.x = a.x < (left + right) / 2 ? west : east;
				changed = true;
			}
		}
		const route: Point[] = [];
		for (let i = 0; i < points.length; i += 2) {
			const a = points[i];
			const b = points[i + 1];
			if (!a || !b) continue;
			const crosses = Math.min(a.x, b.x) <= left && Math.max(a.x, b.x) >= right;
			if (crosses && a.y > top - clearance && a.y < bottom + clearance) {
				const y = bypass(a.y);
				const enter = a.x < b.x ? west : east;
				const exit = a.x < b.x ? east : west;
				route.push(a, { x: enter, y: a.y }, { x: enter, y }, { x: exit, y }, { x: exit, y: b.y }, b);
				changed = true;
			} else route.push(a, b);
		}
		if (!changed) return link;
		// A detour can start or end on an existing turn. Merge those collinear runs.
		const bends: Point[] = [];
		for (const p of route) {
			const a = bends.at(-2);
			const b = bends.at(-1);
			if (b && p.x === b.x && p.y === b.y) continue;
			if (a && b && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) bends.pop();
			bends.push(p);
		}
		return { ...link, points: bends, ...rounded(bends) };
	});
}

// Hold the traced direction through the center of a crossing. Fractional
// screen coordinates can otherwise switch tracks for a single pixel.
function nearestTrack(links: BusLink[], point: Point, tolerance: number) {
	let nearest: Segment | undefined;
	let best = tolerance;
	for (const link of links) {
		for (const run of link.segments) {
			if (!covers(run, run.vertical ? point.y : point.x)) continue;
			const distance = Math.abs(run.fixed - (run.vertical ? point.x : point.y));
			if (distance > best || (distance === best && run.vertical && nearest)) continue;
			best = distance;
			nearest = run;
		}
	}
	return nearest;
}

export function sharedLinks(links: BusLink[], point: Point, tolerance: number, previous: BusLink[] = []) {
	const track = nearestTrack(previous, point, tolerance / 2) ?? nearestTrack(links, point, tolerance);
	if (!track) return [];
	const at = track.vertical ? point.y : point.x;
	return links.filter((link) =>
		link.segments.some((run) => run.vertical === track.vertical && run.fixed === track.fixed && covers(run, at)),
	);
}

// An intersection can carry two through routes AND a rounded turn.
// Only bridge uninterrupted crossings, regardless of which route is hovered.
export function busCrossings(links: BusLink[], view: ArrowViewport) {
	const turns = new Set<string>();
	const horizontal: Run[] = [];
	const vertical: Run[] = [];
	for (const link of links) {
		for (const point of link.points.slice(1, -1)) turns.add(`${point.x}:${point.y}`);
		for (const run of link.segments) {
			if (nearView(run, view, 0)) (run.vertical ? vertical : horizontal).push({ ...run, link });
		}
	}
	const crossings = new Map<string, Point & { across: Set<BusLink>; down: Set<BusLink> }>();
	for (const h of horizontal) {
		for (const v of vertical) {
			const x = v.fixed;
			const y = h.fixed;
			if (!covers(h, x) || !covers(v, y)) continue;
			const key = `${x}:${y}`;
			if (turns.has(key)) continue;
			const crossing = crossings.get(key) ?? { x, y, across: new Set<BusLink>(), down: new Set<BusLink>() };
			crossing.across.add(h.link);
			crossing.down.add(v.link);
			crossings.set(key, crossing);
		}
	}
	return [...crossings.values()];
}

export interface ArrowViewport {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

interface Arrow extends Point {
	angle: number;
	link: BusLink;
	opacity: number;
}

type Run = Segment & { link: BusLink };
const fade = (fraction: number) => Math.max(0, Math.min(1, fraction));

function covers(run: Segment, at: number) {
	return at >= Math.min(run.start, run.end) && at <= Math.max(run.start, run.end);
}

// Split a track wherever its owners change or another bus crosses it.
// A shared stretch is directional only when all its visible owners agree.
function trackStops(track: Run[], perpendicular: Run[], fixed: number) {
	const stops = new Set(track.flatMap((run) => [run.start, run.end]));
	for (const other of perpendicular) {
		if (covers(other, fixed) && track.some((run) => covers(run, other.fixed))) stops.add(other.fixed);
	}
	return [...stops].sort((a, b) => a - b);
}

export function arrowScale(zoom: number) {
	return 1 + Math.max(0, zoom - 1) * 0.65;
}

export function nearView(run: Segment, view: ArrowViewport, pad: number) {
	const { vertical, fixed, start, end } = run;
	const across = vertical ? ([view.left, view.right] as const) : ([view.top, view.bottom] as const);
	const along = vertical ? ([view.top, view.bottom] as const) : ([view.left, view.right] as const);
	return (
		fixed >= across[0] - pad &&
		fixed <= across[1] + pad &&
		Math.max(start, end) >= along[0] - pad &&
		Math.min(start, end) <= along[1] + pad
	);
}

type PaintPriority = (link: BusLink) => number;

interface Span {
	paintLink: BusLink;
	link: BusLink;
	vertical: boolean;
	fixed: number;
	start: number;
	end: number;
	destination: boolean;
	junction: boolean;
}

function* directionalSpans(
	runs: Run[],
	cross: Run[],
	highlighted?: Set<BusLink>,
	priority?: PaintPriority,
): Generator<Span> {
	for (const [fixed, track] of Map.groupBy(runs, (run) => run.fixed)) {
		const stops = trackStops(track, cross, fixed);
		for (let i = 1; i < stops.length; i++) {
			const low = stops[i - 1];
			const high = stops[i];
			if (low === undefined || high === undefined) continue;
			const owners = track.filter(
				(run) => covers(run, low) && covers(run, high) && (!highlighted || highlighted.has(run.link)),
			);
			const span = owners.find((run) => run.link.returning) ?? owners[0];
			if (!span) continue;
			const forward = span.end > span.start;
			if (owners.some((run) => run.end > run.start !== forward)) continue;
			const start = forward ? low : high;
			const end = forward ? high : low;
			const destination =
				!span.vertical &&
				owners.some((run) => {
					const port = run.link.points.at(-1);
					return port?.x === end && port.y === fixed;
				});
			// A run joining or leaving a continuing track is a branch, unlike a plain crossing.
			const junction =
				track.some((run) => run.start === start || run.end === start) &&
				track.some((run) => covers(run, start) && run.start !== start && run.end !== start);

			const paintLink = priority
				? owners.reduce((best, run) => (priority(run.link) > priority(best) ? run.link : best), span.link)
				: span.link;
			yield {
				paintLink,
				link: span.link,
				vertical: span.vertical,
				fixed,
				start,
				end,
				destination,
				junction,
			};
		}
	}
}

interface Candidate extends Arrow {
	priority: number;
}

// Distances are screen pixels. Anchor cues to the route, never to viewport
// edges, so moving the camera doesn't move arrows along the bus.
function placeArrows(
	span: Span,
	zoom: number,
	active: boolean,
	view: ArrowViewport | undefined,
	candidates: Candidate[],
) {
	const { link, vertical, fixed, start, end, destination, junction } = span;
	if (view && (vertical ? fixed < view.left || fixed > view.right : fixed < view.top || fixed > view.bottom)) return;
	const size = arrowScale(zoom);
	const sign = Math.sign(end - start);
	const length = Math.abs(end - start) * zoom;
	// Award a shared location to a receiving port first, then a return or branch.
	const priority = destination ? 3 : link.returning ? 2 : Number(junction);
	// Include the port radius, arrow outline and room for trace motion.
	const margin = 10 * zoom + (active ? 10 : 9) * size;
	const minimum = Math.max(2 * margin, active ? 38 : priority ? 52 : 95);
	const opacity = fade((zoom - 0.28) / 0.24) * fade((length - minimum) / (active ? 6 : 42));
	if (!opacity) return;
	const pitch = (210 + 35 * zoom) * (link.returning ? 0.68 : vertical ? 0.9 : 1);
	const inset = Math.min(length / 2, Math.max(margin + 4, 48 * size));
	const anchor = destination ? length - inset : junction ? inset : length / 2;
	const angle = vertical ? 90 * sign : sign > 0 ? 0 : 180;
	// Restrict even very long runs to the pitch intervals inside the viewport.
	const first = view ? ((vertical ? view.top : view.left) - start) * zoom * sign : 0;
	const last = view ? ((vertical ? view.bottom : view.right) - start) * zoom * sign : length;
	const low = Math.max(margin, Math.min(first, last));
	const high = Math.min(length - margin, Math.max(first, last));
	for (let i = Math.ceil((low - anchor) / pitch); i <= (high - anchor) / pitch; i++) {
		const distance = anchor + i * pitch;
		const at = start + (sign * distance) / zoom;
		const room = Math.min(distance, length - distance) - margin;
		const alpha = i === 0 ? opacity : opacity * fade(room / 48);
		if (alpha > 0)
			candidates.push({
				x: vertical ? fixed : at,
				y: vertical ? at : fixed,
				angle,
				link: span.paintLink,
				opacity: alpha,
				priority: i === 0 ? priority : 0,
			});
	}
}

export function busArrows(
	links: BusLink[],
	zoom: number,
	active: boolean,
	view?: ArrowViewport,
	context = links,
	priority?: PaintPriority,
) {
	if (zoom <= 0.28) return [];
	const highlighted = active ? new Set(links) : undefined;
	const horizontal: Run[] = [];
	const vertical: Run[] = [];
	// Keep nearby obstacles even if the highlighted route is only a subset.
	const pad = (270 + 35 * zoom) / zoom;
	for (const link of context) {
		for (const run of link.segments) {
			if (view && !nearView(run, view, pad)) continue;
			(run.vertical ? vertical : horizontal).push({ ...run, link });
		}
	}
	const candidates: Candidate[] = [];
	for (const span of directionalSpans(horizontal, vertical, highlighted, priority))
		placeArrows(span, zoom, active, view, candidates);
	for (const span of directionalSpans(vertical, horizontal, highlighted, priority))
		placeArrows(span, zoom, active, view, candidates);
	const arrows: Arrow[] = [];
	const clearance = Math.max(36 * arrowScale(zoom), 72 - 32 * zoom);
	candidates.sort((a, b) => b.priority - a.priority || b.opacity - a.opacity);
	for (const candidate of candidates) {
		if (arrows.some((a) => Math.hypot(a.x - candidate.x, a.y - candidate.y) * zoom < clearance)) continue;
		arrows.push(candidate);
	}
	return arrows;
}
