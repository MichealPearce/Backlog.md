import { expect, it } from "bun:test";
import { busArrows, busCrossings, routeBus, sharedLinks } from "../web/lib/flow-routing";

// Three columns, with a short row in the middle and two links sharing its gutter.
const positions = new Map([
	["a", { x: 30, y: 158 }],
	["b", { x: 284, y: 158 }],
	["c", { x: 538, y: 158 }],
	["d", { x: 538, y: 310 }],
]);
const columns = [["a"], ["b"], ["c", "d"]].map((ids, i) => ({
	x: i * 254,
	width: 254,
	cards: ids.map((id) => ({ id })),
}));
const ranks = new Map([
	["a", 0],
	["b", 1],
	["c", 2],
	["d", 2],
]);
const card = { id: "b", width: 230, height: 280 };

it("detours shared routes around the expanded footprint without moving either port or changing the overview", () => {
	const edges = [
		{ from: "a", to: "c" },
		{ from: "a", to: "d" },
		{ from: "a", to: "b" },
		{ from: "b", to: "c" },
		{ from: "b", to: "d" },
	];
	const original = routeBus(edges, positions, columns, ranks, 32);
	const before = structuredClone(original);
	const routed = routeBus(edges, positions, columns, ranks, 32, card);
	expect(original).toEqual(before);
	expect(routed[2]?.points.at(-1)).toEqual({ x: 266, y: 200 });
	for (const link of routed.slice(3)) expect(link.points[0]).toEqual({ x: 496, y: 200 });
	const bypass = routed.slice(0, 2);
	expect(sharedLinks(bypass, { x: 380, y: 258 }, 1)).toHaveLength(0);
	expect(sharedLinks(bypass, { x: 380, y: 352 }, 1)).toHaveLength(2);
	expect(busArrows(bypass, 1.5, true).some((arrow) => arrow.y === 352 && arrow.angle === 0)).toBe(true);
});

it("shares the upper gutter for links crossing above the focus center", () => {
	const offset = new Map(positions).set("a", { x: 30, y: 128 });
	const [route] = routeBus([{ from: "a", to: "c" }], offset, columns, ranks, 32, card);
	expect(route?.segments.some((s) => !s.vertical && s.fixed === 48 && s.start < 380 && s.end > 380)).toBe(true);
	expect(route?.points.at(-1)).toEqual({ x: 538, y: 200 });
});

it("uses the lower bus when a backward route would cross the top of an expanded card", () => {
	const raised = new Map(positions).set("b", { x: 284, y: 108 });
	const [result] = routeBus([{ from: "c", to: "a" }], raised, columns, ranks, 32, { ...card, height: 300 });
	expect(result?.returning).toBe(true);
	expect(result?.segments.some((s) => !s.vertical && s.fixed === 312 && s.start > s.end)).toBe(true);
	expect(result?.segments.some((s) => !s.vertical && s.fixed === 10 && s.start > 380 && s.end < 380)).toBe(false);
});

it("places a single direction cue near a shared destination and keeps it stable while panning", () => {
	const links = routeBus(
		[
			{ from: "a", to: "b" },
			{ from: "a", to: "b" },
		],
		new Map([
			["a", { x: 0, y: 0 }],
			["b", { x: 370, y: 0 }],
		]),
		columns,
		ranks,
		32,
	);
	const arrows = busArrows(links, 1, false);
	expect(arrows).toHaveLength(1);
	expect(arrows[0]?.x).toBeGreaterThan(282);
	expect(arrows[0]?.x).toBeLessThan(350);
	const viewport = { left: 290, right: 400, top: 0, bottom: 100 };
	expect(busArrows(links, 1, false, viewport)).toEqual(arrows);
	expect(busArrows(links, 1, false, { ...viewport, top: 101, bottom: 200 })).toHaveLength(0);
});

it("keeps arrows clear of bus crossings and nearby parallel arrows", () => {
	const links = routeBus(
		[
			{ from: "a", to: "b" },
			{ from: "c", to: "d" },
		],
		new Map([
			["a", { x: 0, y: 100 }],
			["b", { x: 500, y: 100 }],
			["c", { x: 0, y: 110 }],
			["d", { x: 500, y: 110 }],
		]),
		columns,
		new Map([
			["a", 0],
			["b", 1],
			["c", 0],
			["d", 1],
		]),
		32,
	);
	const crossing = routeBus(
		[{ from: "a", to: "b" }],
		new Map([
			["a", { x: 0, y: 0 }],
			["b", { x: 500, y: 220 }],
		]),
		[
			{ x: 0, width: 347, cards: [] },
			{ x: 347, width: 200, cards: [] },
		],
		ranks,
		32,
	);
	const cues = busArrows([...links, ...crossing], 1, false);
	expect(cues.length).toBeGreaterThan(0);
	for (const [index, a] of cues.entries()) {
		expect(Math.hypot(a.x - 347, a.y - 142)).toBeGreaterThan(12);
		for (const b of cues.slice(index + 1)) {
			expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(30);
		}
	}
	const backward = routeBus(
		[{ from: "b", to: "a" }],
		new Map([
			["b", { x: 500, y: 100 }],
			["a", { x: 0, y: 100 }],
		]),
		columns,
		ranks,
		32,
	);
	expect(busArrows(backward, 1, false).some((a) => a.angle === 180)).toBe(true);
});

it("suppresses opposing directions on a shared bus until a specific route is traced", () => {
	const routes = routeBus(
		[
			{ from: "a", to: "c" },
			{ from: "b", to: "d" },
		],
		new Map([
			["a", { x: 30, y: 0 }],
			["b", { x: 30, y: 220 }],
			["c", { x: 284, y: 220 }],
			["d", { x: 284, y: 0 }],
		]),
		columns,
		new Map([
			["a", 0],
			["b", 0],
			["c", 1],
			["d", 1],
		]),
		32,
	);
	expect(busArrows(routes, 1, false).some((a) => Math.abs(a.angle) === 90)).toBe(false);
	const trace = busArrows(routes.slice(0, 1), 1, true, undefined, routes);
	expect(trace.some((a) => a.angle === 90)).toBe(true);
	expect(trace.some((a) => a.angle === -90)).toBe(false);
});

it("fades short destination cues in across the compact zoom boundary", () => {
	const links = routeBus(
		[{ from: "a", to: "b" }],
		new Map([
			["a", { x: 0, y: 0 }],
			["b", { x: 300, y: 0 }],
		]),
		columns,
		ranks,
		32,
	);
	const alpha = (zoom: number) => busArrows(links, zoom, false)[0]?.opacity ?? 0;
	expect(alpha(0.69)).toBeGreaterThan(0);
	expect(alpha(0.71)).toBeGreaterThan(alpha(0.69));
	expect(alpha(0.71) - alpha(0.69)).toBeLessThan(0.1);
	expect(alpha(1)).toBe(1);
});

it("traces one complete route at a crossing without joining unrelated tasks", () => {
	const links = routeBus(
		[
			{ from: "a", to: "c" },
			{ from: "b", to: "d" },
		],
		new Map([
			["a", { x: 30, y: 110 }],
			["b", { x: 30, y: 0 }],
			["c", { x: 538, y: 110 }],
			["d", { x: 284, y: 220 }],
		]),
		columns,
		new Map([
			["a", 0],
			["b", 0],
			["c", 2],
			["d", 1],
		]),
		32,
	);
	const view = { left: 0, right: 800, top: 0, bottom: 500 };
	const crossings = busCrossings(links, view);
	expect(crossings).toHaveLength(1);
	// A third link can turn where both straight tracks continue (PORT-38.2).
	const turning = routeBus(
		[{ from: "a", to: "d" }],
		new Map([
			["a", { x: 30, y: 110 }],
			["d", { x: 284, y: 220 }],
		]),
		columns,
		new Map([
			["a", 0],
			["d", 1],
		]),
		32,
	);
	expect(busCrossings([...links, ...turning], view)).toHaveLength(0);
	expect(sharedLinks(links, { x: 254, y: 152 }, 5)).toEqual(links.slice(0, 1));
	expect(sharedLinks(links, { x: 254, y: 152.5 }, 5, links.slice(0, 1))).toEqual(links.slice(0, 1));
	expect(sharedLinks(links, { x: 254, y: 152 }, 5, links.slice(1))).toEqual(links.slice(1, 2));
	expect(sharedLinks(links, { x: 254, y: 155 }, 5)).toEqual(links.slice(1, 2));
	expect(sharedLinks(links, { x: 251, y: 152 }, 5)).toEqual(links.slice(0, 1));
});

it("keeps splits and merges traceable without bridging their rounded corners", () => {
	const points = new Map([
		["a", { x: 30, y: 110 }],
		["b", { x: 284, y: 0 }],
		["c", { x: 284, y: 220 }],
		["d", { x: 538, y: 110 }],
	]);
	const levels = new Map([
		["a", 0],
		["b", 1],
		["c", 1],
		["d", 2],
	]);
	const links = routeBus(
		[
			{ from: "a", to: "b" },
			{ from: "a", to: "c" },
			{ from: "b", to: "d" },
			{ from: "c", to: "d" },
		],
		points,
		columns,
		levels,
		32,
	);
	expect(busCrossings(links, { left: 0, right: 800, top: 0, bottom: 500 })).toHaveLength(0);
	expect(sharedLinks(links, { x: 520, y: 152 }, 5)).toEqual(links.slice(2));
	expect(sharedLinks(links, { x: 235, y: 152 }, 5)).toEqual(links.slice(0, 2));
	expect(sharedLinks(links, { x: 254, y: 90 }, 5)).toEqual(links.slice(0, 1));
});

it("colors a shared readiness arrow by its most restrictive route regardless of drawing order", () => {
	const [route] = routeBus([{ from: "a", to: "c" }], positions, columns, ranks, 32);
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
