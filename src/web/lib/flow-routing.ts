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
export function rounded(points: Point[]) {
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

// Focus reserves a centered slot for the inspection and clear gutters on both sides.
export interface ExpandedCard {
	id: string;
	width: number;
	height: number;
}

export function routeBus(
	edges: Edge[],
	positions: Map<string, Point>,
	columns: { x: number; width: number; cards: { id: string }[] }[],
	rank: Map<string, number>,
	gap: number,
	expanded?: ExpandedCard,
) {
	const links: BusLink[] = [];
	const rows = columns.map((column) => column.cards.map(({ id }) => positions.get(id)?.y ?? 0));
	const index = expanded && rank.get(expanded.id);
	const anchor = expanded && positions.get(expanded.id);
	const inset = expanded ? (CARD_WIDTH - expanded.width) / 2 : 0;
	const middle = (anchor?.y ?? 0) + CARD_HEIGHT / 2;
	const above = middle - (expanded?.height ?? 0) / 2 - 12;
	const below = middle + (expanded?.height ?? 0) / 2 + 12;
	for (const { from, to } of edges) {
		const a = positions.get(from);
		const b = positions.get(to);
		const first = rank.get(from);
		const last = rank.get(to);
		if (!a || !b || first === undefined || last === undefined) continue;
		let y = a.y + CARD_HEIGHT / 2;
		const target = b.y + CARD_HEIGHT / 2;
		const points = [{ x: a.x + CARD_WIDTH - (expanded?.id === from ? inset : 0), y }];
		const turn = (x: number, next: number) => {
			if (next === y) return;
			points.push({ x, y }, { x, y: next });
			y = next;
		};
		if (first >= last) {
			const exit = columns[first];
			const crosses = index !== undefined && last <= index && index <= first;
			turn(exit ? exit.x + exit.width - 6 : a.x + CARD_WIDTH + 22, crosses && above < 10 ? below : 10);
			turn((columns[last]?.x ?? 0) + 6, target);
		} else {
			for (let i = first + 1; i <= last; i++) {
				const x = columns[i]?.x ?? 0;
				// A long link can go straight through empty space or share the nearest gutter.
				if (i === last) turn(x, target);
				else if (i === index && y > above && y < below) turn(x, above >= 0 && y < middle ? above : below);
				else {
					const obstacle = rows[i]?.find((top) => y >= top - 6 && y <= top + CARD_HEIGHT + 6);
					if (obstacle !== undefined) turn(x, obstacle + CARD_HEIGHT + gap / 2);
				}
			}
		}
		points.push({ x: b.x + (expanded?.id === to ? inset : 0), y: target });
		links.push({ from, to, points, returning: first >= last, ...rounded(points) });
	}
	return links;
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

function visibleRuns(links: BusLink[], view?: ArrowViewport, pad = 0) {
	const horizontal: Run[] = [];
	const vertical: Run[] = [];
	for (const link of links) {
		for (const run of link.segments) {
			if (view && !nearView(run, view, pad)) continue;
			(run.vertical ? vertical : horizontal).push({ ...run, link });
		}
	}
	return { horizontal, vertical };
}

// An intersection can carry two through routes AND a rounded turn.
// Only bridge uninterrupted crossings, regardless of which route is hovered.
export function busCrossings(links: BusLink[], view: ArrowViewport) {
	const { horizontal, vertical } = visibleRuns(links, view);
	const turns = new Set<string>();
	for (const link of links) {
		for (const point of link.points.slice(1, -1)) turns.add(`${point.x}:${point.y}`);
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
			const destination = owners.some((run) => {
				const port = run.link.points.at(-1);
				return span.vertical ? port?.y === end && port.x === fixed : port?.x === end && port.y === fixed;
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
	// Short family stems have no side port. Give them one cue, even when tracing.
	if (vertical && destination && length < 95 * size) {
		const inset = Math.min(length / 2, 9 * size);
		candidates.push({
			x: fixed,
			y: end - (sign * inset) / zoom,
			angle: sign * 90,
			link: span.paintLink,
			opacity: fade((zoom - 0.28) / 0.24),
			priority: 3,
		});
		return;
	}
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
	// Keep nearby obstacles even if the highlighted route is only a subset.
	const { horizontal, vertical } = visibleRuns(context, view, (270 + 35 * zoom) / zoom);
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
