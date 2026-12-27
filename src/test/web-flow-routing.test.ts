import { expect, it } from "bun:test";
import { busArrows, busCrossings, type ExpandedCard, routeBus, sharedLinks } from "../web/lib/flow-routing";

type Positions = Record<string, [x: number, y: number]>;

function buildRoutes(cards: Positions, edges: [string, string][], expanded?: ExpandedCard) {
	const positions = new Map(Object.entries(cards).map(([id, [x, y]]) => [id, { x, y }] as const));
	const byX = Map.groupBy([...positions], ([, point]) => point.x);
	const ranks = new Map<string, number>();
	const columns = [...byX]
		.sort(([a], [b]) => a - b)
		.map(([x, entries], rank) => {
			for (const [id] of entries) ranks.set(id, rank);
			return { x: x - 30, width: 254, cards: entries.map(([id]) => ({ id })) };
		});
	const links = edges.map(([from, to]) => ({ from, to }));
	return routeBus(links, positions, columns, ranks, 32, expanded);
}

// Three columns, with a short row in the middle and two links sharing its gutter.
const grid: Positions = { a: [30, 158], b: [284, 158], c: [538, 158], d: [538, 310] };
const card = { id: "b", width: 230, height: 280 };

it("detours shared routes around the expanded footprint without moving either port or changing the overview", () => {
	const edges: [string, string][] = [
		["a", "c"],
		["a", "d"],
		["a", "b"],
		["b", "c"],
		["b", "d"],
	];
	const original = buildRoutes(grid, edges);
	const before = structuredClone(original);
	const routed = buildRoutes(grid, edges, card);
	expect(original).toEqual(before);
	expect(routed[2]?.points.at(-1)).toEqual({ x: 266, y: 200 });
	for (const link of routed.slice(3)) expect(link.points[0]).toEqual({ x: 496, y: 200 });
	const bypass = routed.slice(0, 2);
	expect(sharedLinks(bypass, { x: 380, y: 258 }, 1)).toHaveLength(0);
	expect(sharedLinks(bypass, { x: 380, y: 352 }, 1)).toHaveLength(2);
	expect(busArrows(bypass, 1.5, true).some((arrow) => arrow.y === 352 && arrow.angle === 0)).toBe(true);
});

it("shares the upper gutter for links crossing above the focus center", () => {
	const [route] = buildRoutes({ ...grid, a: [30, 128] }, [["a", "c"]], card);
	expect(route?.segments.some((s) => !s.vertical && s.fixed === 48 && s.start < 380 && s.end > 380)).toBe(true);
	expect(route?.points.at(-1)).toEqual({ x: 538, y: 200 });
});

it("uses the lower bus when a backward route would cross the top of an expanded card", () => {
	const [result] = buildRoutes({ ...grid, b: [284, 108] }, [["c", "a"]], { ...card, height: 300 });
	expect(result?.returning).toBe(true);
	expect(result?.segments.some((s) => !s.vertical && s.fixed === 312 && s.start > s.end)).toBe(true);
	expect(result?.segments.some((s) => !s.vertical && s.fixed === 10 && s.start > 380 && s.end < 380)).toBe(false);
});

it("places a single direction cue near a shared destination and keeps it stable while panning", () => {
	const links = buildRoutes({ a: [0, 0], b: [370, 0] }, [
		["a", "b"],
		["a", "b"],
	]);
	const arrows = busArrows(links, 1, false);
	expect(arrows).toHaveLength(1);
	expect(arrows[0]?.x).toBeGreaterThan(282);
	expect(arrows[0]?.x).toBeLessThan(350);
	const viewport = { left: 290, right: 400, top: 0, bottom: 100 };
	expect(busArrows(links, 1, false, viewport)).toEqual(arrows);
	expect(busArrows(links, 1, false, { ...viewport, top: 101, bottom: 200 })).toHaveLength(0);
});

it("keeps arrows clear of bus crossings and nearby parallel arrows", () => {
	const links = buildRoutes({ a: [0, 100], b: [500, 100], c: [0, 110], d: [500, 110] }, [
		["a", "b"],
		["c", "d"],
	]);
	const crossing = buildRoutes({ a: [0, 0], b: [377, 220] }, [["a", "b"]]);
	const cues = busArrows([...links, ...crossing], 1, false);
	expect(cues.length).toBeGreaterThan(0);
	for (const [index, a] of cues.entries()) {
		expect(Math.hypot(a.x - 347, a.y - 142)).toBeGreaterThan(12);
		for (const b of cues.slice(index + 1)) {
			expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(30);
		}
	}
	const backward = buildRoutes({ a: [0, 100], b: [500, 100] }, [["b", "a"]]);
	expect(busArrows(backward, 1, false).some((a) => a.angle === 180)).toBe(true);
});

it("suppresses opposing directions on a shared bus until a specific route is traced", () => {
	const routes = buildRoutes({ a: [30, 0], b: [30, 220], c: [284, 220], d: [284, 0] }, [
		["a", "c"],
		["b", "d"],
	]);
	expect(busArrows(routes, 1, false).some((a) => Math.abs(a.angle) === 90)).toBe(false);
	const trace = busArrows(routes.slice(0, 1), 1, true, undefined, routes);
	expect(trace.some((a) => a.angle === 90)).toBe(true);
	expect(trace.some((a) => a.angle === -90)).toBe(false);
});

it("fades short destination cues in across the compact zoom boundary", () => {
	const links = buildRoutes({ a: [0, 0], b: [300, 0] }, [["a", "b"]]);
	const alpha = (zoom: number) => busArrows(links, zoom, false)[0]?.opacity ?? 0;
	expect(alpha(0.69)).toBeGreaterThan(0);
	expect(alpha(0.71)).toBeGreaterThan(alpha(0.69));
	expect(alpha(0.71) - alpha(0.69)).toBeLessThan(0.1);
	expect(alpha(1)).toBe(1);
});

it("traces one complete route at a crossing without joining unrelated tasks", () => {
	const cards: Positions = { a: [30, 110], b: [30, 0], c: [538, 110], d: [284, 220] };
	const links = buildRoutes(cards, [
		["a", "c"],
		["b", "d"],
	]);
	const view = { left: 0, right: 800, top: 0, bottom: 500 };
	const crossings = busCrossings(links, view);
	expect(crossings).toHaveLength(1);
	// A third link can turn where both straight tracks continue (PORT-38.2).
	const turning = buildRoutes(cards, [["a", "d"]]);
	expect(busCrossings([...links, ...turning], view)).toHaveLength(0);
	expect(sharedLinks(links, { x: 254, y: 152 }, 5)).toEqual(links.slice(0, 1));
	expect(sharedLinks(links, { x: 254, y: 152.5 }, 5, links.slice(0, 1))).toEqual(links.slice(0, 1));
	expect(sharedLinks(links, { x: 254, y: 152 }, 5, links.slice(1))).toEqual(links.slice(1, 2));
	expect(sharedLinks(links, { x: 254, y: 155 }, 5)).toEqual(links.slice(1, 2));
	expect(sharedLinks(links, { x: 251, y: 152 }, 5)).toEqual(links.slice(0, 1));
});

it("keeps splits and merges traceable without bridging their rounded corners", () => {
	const links = buildRoutes({ a: [30, 110], b: [284, 0], c: [284, 220], d: [538, 110] }, [
		["a", "b"],
		["a", "c"],
		["b", "d"],
		["c", "d"],
	]);
	expect(busCrossings(links, { left: 0, right: 800, top: 0, bottom: 500 })).toHaveLength(0);
	expect(sharedLinks(links, { x: 520, y: 152 }, 5)).toEqual(links.slice(2));
	expect(sharedLinks(links, { x: 235, y: 152 }, 5)).toEqual(links.slice(0, 2));
	expect(sharedLinks(links, { x: 254, y: 90 }, 5)).toEqual(links.slice(0, 1));
});

it("colors a shared readiness arrow by its most restrictive route regardless of drawing order", () => {
	const [route] = buildRoutes(grid, [["a", "c"]]);
	if (!route) throw new Error("Expected a route");
	const active = { ...route, from: "active" };
	for (const links of [
		[active, route],
		[route, active],
	]) {
		const arrows = busArrows(links, 1.5, false, undefined, links, (link) => Number(link === active));
		expect(arrows.length).toBeGreaterThan(0);
		expect(arrows.every((arrow) => arrow.link === active)).toBe(true);
	}
});
