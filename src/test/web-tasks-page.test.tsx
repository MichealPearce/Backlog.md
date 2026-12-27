import { taskRow } from "../server/task-rows.ts";
import { afterEach, describe, expect, it } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { toTaskDetail, withReadiness } from "../core/task-detail.ts";
import type { Milestone, Task } from "../types/index.ts";
import MilestonesPage from "../web/components/MilestonesPage.tsx";
import TasksPage from "../web/components/TasksPage.tsx";
import { statusColors } from "../web/lib/flow-colors";
import { layoutFocus } from "../web/lib/flow-focus";
import { flowGraph, flowRecords } from "../web/lib/flow-graph";
import { busArrows, rounded } from "../web/lib/flow-routing";
import { apiClient } from "../web/lib/api.ts";
import type { TaskLayout } from "../web/lib/task-view.ts";
import { pinTimeZone } from "./pin-timezone.ts";
import { comboboxValue, findCombobox, readComboboxChoices, selectComboboxOption } from "./react-dom-input.ts";
import { ORDER_FIXTURE_PRIORITIES, ORDER_FIXTURE_TASKS } from "./task-list-order-fixture.ts";

const STATUSES = ["To Do", "In Progress", "Done"];
const TYPES = ["Bug", "Docs", "Enhancement"];
const MILESTONES: Milestone[] = [
	{ id: "m-1", title: "Release 1", description: "", rawContent: "" },
	{ id: "m-2", title: "Release 2", description: "", rawContent: "" },
];

const createTask = (overrides: Partial<Task>): Task => ({
	id: "task-1",
	title: "Task",
	status: "To Do",
	assignee: [],
	labels: [],
	dependencies: [],
	createdDate: "2026-01-01",
	...overrides,
});

// Every filter keeps a different set of these tasks, so a filter one layout ignores changes what it shows.
const TASKS: Task[] = [
	createTask({
		id: "task-101",
		title: "Fix login bug",
		assignee: ["alice"],
		labels: ["bug"],
		milestone: "m-1",
		priority: "high",
		type: "Bug",
	}),
	createTask({
		id: "task-102",
		title: "Write docs",
		status: "In Progress",
		assignee: ["bob"],
		labels: ["docs"],
		milestone: "m-2",
		priority: "medium",
		type: "Docs",
	}),
	createTask({
		id: "task-103",
		title: "Improve board",
		status: "In Progress",
		assignee: ["alice"],
		labels: ["enhancement"],
		milestone: "m-1",
		priority: "low",
		type: "Enhancement",
	}),
	createTask({ id: "task-104", title: "Triage unassigned issue", status: "Done", labels: ["bug"], priority: "medium" }),
];

interface PageOptions {
	tasks?: Task[];
	statuses?: string[];
	priorities?: string[];
	types?: string[];
	isLoading?: boolean;
	dateFormat?: string;
	onRefreshData?: () => Promise<void>;
	onTasksUpdated?: (tasks: Task[], requestTask: Task) => void;
	onOpenTask?: (task: Task) => void;
}

let activeRoot: Root | null = null;

const renderPage = (path: string, options: PageOptions = {}): HTMLElement => {
	const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
		url: `http://localhost${path}`,
	});
	(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
	globalThis.window = dom.window as unknown as Window & typeof globalThis;
	globalThis.document = dom.window.document as unknown as Document;
	globalThis.navigator = dom.window.navigator as unknown as Navigator;
	globalThis.localStorage = dom.window.localStorage as unknown as Storage;

	const container = document.getElementById("root") as HTMLElement;
	activeRoot = createRoot(container);
	renderTaskRoutes(options);
	return container;
};

const renderTaskRoutes = (options: PageOptions) => {
	const page = (layout: TaskLayout) => (
		<TasksPage
			layout={layout}
			tasks={options.tasks ?? TASKS}
			statuses={options.statuses ?? STATUSES}
			availableLabels={["Bug", "docs", "enhancement"]}
			milestones={MILESTONES.map((milestone) => milestone.id)}
			milestoneEntities={MILESTONES}
			archivedMilestones={[]}
			availablePriorities={options.priorities}
			availableTypes={options.types ?? TYPES}
			isLoading={options.isLoading ?? false}
			hideEmptyColumns={false}
			dateFormat={options.dateFormat}
			onOpenTask={options.onOpenTask ?? (() => {})}
			onNewTask={() => {}}
			onRefreshData={options.onRefreshData ?? (async () => {})}
			onTasksUpdated={options.onTasksUpdated ?? (() => {})}
		/>
	);
	act(() => {
		activeRoot?.render(
			<BrowserRouter>
				<Routes>
					<Route path="/tasks" element={page("list")} />
					<Route path="/board" element={page("board")} />
					<Route path="/flow" element={page("flow")} />
					<Route path="/milestones" element={
						<MilestonesPage
							tasks={options.tasks ?? TASKS}
							statuses={options.statuses ?? STATUSES}
							milestoneEntities={MILESTONES}
							archivedMilestones={[]}
						/>
					} />
				</Routes>
			</BrowserRouter>,
		);
	});
};

afterEach(() => {
	if (activeRoot) {
		act(() => {
			activeRoot?.unmount();
		});
		activeRoot = null;
	}
});

const click = async (element: Element) => {
	await act(async () => {
		element.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
		await Promise.resolve();
	});
};

const setSelectValue = async (select: HTMLElement, value: string) => {
	await selectComboboxOption(select, value);
};

const typeInto = async (input: HTMLInputElement, value: string) => {
	await act(async () => {
		Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set?.call(input, value);
		input.dispatchEvent(new window.Event("input", { bubbles: true }));
		await Promise.resolve();
	});
};

const WAIT_FOR_TIMEOUT_MS = 4000;

const waitFor = async (predicate: () => boolean) => {
	const deadline = Date.now() + WAIT_FOR_TIMEOUT_MS;
	while (!predicate()) {
		if (Date.now() >= deadline) throw new Error(`Timed out after ${WAIT_FOR_TIMEOUT_MS}ms waiting for ${predicate}`);
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 5));
		});
	}
};

const button = (container: HTMLElement, name: string): HTMLButtonElement => {
	const match = Array.from(container.querySelectorAll("button")).find(
		(element) => element.getAttribute("aria-label") === name || element.textContent?.trim() === name,
	);
	expect(match).toBeTruthy();
	return match as HTMLButtonElement;
};

const layoutLink = (container: HTMLElement, name: "List" | "Board" | "Flow"): HTMLAnchorElement => {
	const link = Array.from(container.querySelectorAll("nav[aria-label='Layout'] a")).find(
		(element) => element.textContent?.trim() === name,
	);
	expect(link).toBeTruthy();
	return link as HTMLAnchorElement;
};

const select = (container: HTMLElement, name: string): HTMLButtonElement => findCombobox(container, name);

const idOf = (openLabel: string | null): string => openLabel?.match(/^Open ([^:]+):/)?.[1] ?? "";

/** The task IDs the list shows, group by group, after opening every closed group. */
const listedTaskIds = async (container: HTMLElement): Promise<string[]> => {
	for (const header of Array.from(container.querySelectorAll("h3 button[aria-expanded='false']"))) {
		await click(header);
	}
	return Array.from(container.querySelectorAll("li a[aria-label^='Open ']"), (title) =>
		idOf(title.getAttribute("aria-label")),
	);
};

/** The task IDs of the cards on the board, column by column: each card's title is the link that opens it. */
const boardTaskIds = (container: HTMLElement): string[] =>
	Array.from(container.querySelectorAll("[role='group'] h4 a[aria-label^='Open ']"), (title) =>
		idOf(title.getAttribute("aria-label")),
	);

/** The row of a task in the list, or its card on the board, found through the title link that opens it. */
const listRow = (container: HTMLElement, id: string) => container.querySelector(`li a[aria-label^='Open ${id}:']`)?.closest("li");
const boardCard = (container: HTMLElement, id: string) =>
	container.querySelector(`[role='group'] h4 a[aria-label^='Open ${id}:']`)?.closest("[aria-selected]");

/** The open-questions mark inside a row or a card, found by its name. */
const openQuestionsMark = (scope: Element | null | undefined) =>
	Array.from(scope?.querySelectorAll("[role='img']") ?? []).find((mark) =>
		/open questions?$/.test(mark.getAttribute("aria-label") ?? ""),
	);

/** The elements of a row or a card that the Tab key stops on. */
const tabStops = (scope: Element | null | undefined) =>
	scope?.querySelectorAll("a[href], button, input, select, textarea, [tabindex]").length;

const answerAll = (task: Task): Task => ({
	...task,
	questions: task.questions?.map((question) => ({ ...question, answers: [{ body: "Done", createdDate: "2026-03-02" }] })),
});

const search = () => new URLSearchParams(window.location.search);

describe("Tasks page layouts", () => {
	it("switches between List and Board without losing the filters, and remembers the layout", async () => {
		const query = "?type=Bug&label=bug&lane=milestone";
		const container = renderPage(`/tasks${query}`);
		expect(await listedTaskIds(container)).toEqual(["task-101"]);
		expect(localStorage.getItem("backlog.tasks.layout")).toBe("list");

		await click(layoutLink(container, "Board"));
		expect(window.location.pathname).toBe("/board");
		expect(window.location.search).toBe(query);
		expect(layoutLink(container, "Board").getAttribute("aria-current")).toBe("page");
		expect(boardTaskIds(container)).toEqual(["task-101"]);
		expect(localStorage.getItem("backlog.tasks.layout")).toBe("board");

		await click(layoutLink(container, "List"));
		expect(window.location.pathname).toBe("/tasks");
		expect(window.location.search).toBe(query);
	});

	it("limits overview dependencies to the selected scope without changing readiness or counts", async () => {
		const tasks = [
			createTask({ id: "task-1", title: "Start", milestone: "m-1" }),
			createTask({ id: "task-2", title: "Prepare", milestone: "m-1", dependencies: ["task-1"] }),
			createTask({ id: "task-3", title: "Build", milestone: "m-2", dependencies: ["task-2"] }),
			createTask({ id: "task-4", title: "Ship", milestone: "m-2", dependencies: ["task-2", "task-3"] }),
		];
		const page = renderPage("/flow?milestone=m-2", {
			tasks: withReadiness(tasks, { tasks, statuses: STATUSES, archivedTasks: [] }).map(taskRow),
		});
		const ids = () => [...page.querySelectorAll<HTMLElement>(".flow-item")].map((e) => e.dataset.flowId).sort();
		const counts = () => page.querySelector(".flow-counts [role=img]")?.getAttribute("aria-label");
		const rings = () => [...page.querySelectorAll(".flow-ring")].map((e) => e.textContent);
		expect(ids()).toEqual(["task-3", "task-4"]);
		expect(counts()).toContain("Waiting: 2");
		expect(page.querySelector<HTMLElement>(".flow-column")?.title).toBe("Step 0");
		expect(page.querySelectorAll(".flow-column")).toHaveLength(2);
		expect(button(page, "Dependencies · task-3").textContent).toBe("+1");
		expect(button(page, "Dependencies · task-4").textContent).toBe("1+1");
		await click(button(page, "Dependencies · task-3"));
		const outside = page.querySelector<HTMLButtonElement>(".flow-relations > button")!;
		expect(outside.textContent).toContain("Prepare");
		const fetchTask = apiClient.fetchTask;
		apiClient.fetchTask = async (id) => toTaskDetail(tasks.find((task) => task.id === id)!, { tasks, statuses: STATUSES, archivedTasks: [] });
		try {
			await click(outside);
			const detail = page.querySelector(".flow-inspection")!;
			expect(detail.getAttribute("data-flow-id")).toBe("task-2");
			expect(detail.textContent).toContain("Outside filter");
			await act(async () => { detail.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
			expect(ids()).toEqual(["task-3", "task-4"]);
		} finally {
			apiClient.fetchTask = fetchTask;
		}
		await click(button(page, "View"));
		expect(button(page, "Filtered only").getAttribute("aria-pressed")).toBe("true");
		await click(button(page, "Direct blockers"));
		expect(search().get("scope")).toBe("direct");
		expect(ids()).toEqual(["task-2", "task-3", "task-4"]);
		expect(button(page, "Dependencies · task-2").textContent).toBe("+1");
		expect(rings()).toEqual(["1", "1"]);
		await click(button(page, "Full chain"));
		expect(ids()).toEqual(["task-1", "task-2", "task-3", "task-4"]);
		expect(counts()).toContain("Waiting: 2");
		expect(counts()).not.toContain("Ready");
		expect(rings()).toEqual(["1", "1"]);
		expect(page.querySelector(".flow-port[data-hidden]")).toBeNull();
		await click(button(page, "Filtered only"));
		expect(ids()).toEqual(["task-3", "task-4"]);
		expect(window.location.search).toBe("?milestone=m-2");
	});

	it("traces an outside blocker in milestone Flow and selects the newly ready task when the blocker finishes", async () => {
		const start = createTask({
			id: "task-1", title: "Prepare", milestone: "m-1", status: "In Progress",
			priority: "now", assignee: ["@alice", "@bob"],
			questions: [{ index: 1, body: "Which version?", createdDate: "2026-01-02", answers: [] }],
			acceptanceCriteriaItems: [
				{ index: 1, text: "Build", checked: true },
				{ index: 2, text: "Test", checked: false },
			],
		});
		const finish = createTask({ id: "task-2", title: "Ship", milestone: "m-2", dependencies: [start.id] });
		const data = (tasks: Task[]) => ({
			tasks: withReadiness(tasks, { tasks, archivedTasks: [], statuses: STATUSES }).map(taskRow),
			priorities: ["now", "later"],
		});
		const container = renderPage("/tasks?milestone=m-2", data([start, finish]));
		await click(layoutLink(container, "Flow"));
		expect(window.location.search).toBe("?milestone=m-2");
		await click(button(container, "View"));
		await click(button(container, "Full chain"));
		await click(button(container, "View"));
		expect(container.textContent).toContain("Outside filter");
		const ship = () => container.querySelector<HTMLAnchorElement>('a[aria-label="Open task-2: Ship"]');
		const target = ship();
		if (!target) throw new Error("Missing dependent");
		const blocker = container.querySelector('a[aria-label="Open task-1: Prepare"]');
		expect(blocker?.querySelector('[role="progressbar"]')?.textContent).toBe("1/2");
		expect(blocker?.querySelector('[aria-label="now priority"]')).toBeTruthy();
		expect(blocker?.querySelector('[aria-label="1 open question"]')).toBeTruthy();
		expect(blocker?.getAttribute("title")).toContain("@alice, @bob");
		expect(target.querySelector('[role="progressbar"]')).toBeNull();
		await click(container.querySelector('[aria-label="Dependencies · task-2"]')!);
		await click(button(container, "task-1 · Prepare"));
		expect(search().has("task")).toBe(false);
		expect(blocker?.getAttribute("aria-current")).toBe("true");
		const fetchTask = apiClient.fetchTask;
		apiClient.fetchTask = async (id) => toTaskDetail(id === start.id ? start : finish, { tasks: [start, finish], archivedTasks: [], statuses: STATUSES });
		try {
			await click(target);
			expect(search().has("task")).toBe(false);
			expect(container.querySelector(".flow-inspection")?.textContent).toContain("Ship");
			expect(container.querySelector(".flow-inspection section")).toBeNull();
			await click(container.querySelector('.flow-inspection [data-side="left"]')!);
			expect(container.querySelector(".flow-inspection")?.textContent).toContain("Build");
			await click(container.querySelector('.flow-inspection [data-side="right"]')!);
			expect(container.querySelector(".flow-inspection a")?.textContent).toBe("Open");
			await click(container.querySelector(".flow-inspection a")!);
		} finally {
			apiClient.fetchTask = fetchTask;
		}
		expect(window.location.pathname).toBe("/flow");
		expect(search().get("task")).toBe(finish.id);
		expect(search().get("milestone")).toBe("m-2");
		expect(container.querySelector(".flow-inspection")?.getAttribute("data-flow-id")).toBe(finish.id);
		await act(async () => { window.history.back(); });
		await waitFor(() => !search().has("task"));
		renderTaskRoutes(data([{ ...start, status: "Done" }, finish]));
		expect(container.textContent).not.toContain("Prepare");
		expect(ship()?.getAttribute("aria-current")).toBe("true");
	});

	function renderFlow(tasks: Task[]) {
		const ready = withReadiness(tasks, { tasks, archivedTasks: [], statuses: STATUSES });
		const page = renderPage("/flow", { tasks: ready });
		const card = (title: string) => page.querySelector<HTMLAnchorElement>(`a[aria-label$=": ${title}"]`);
		const box = (title: string) => card(title)!.closest<HTMLElement>(".flow-node")!.style;
		const edges = () => [...page.querySelectorAll<SVGPathElement>("path[data-from]")]
			.map(({ dataset }) => `${dataset.from}>${dataset.to}`).sort();
		const escape = () => act(async () => {
			page.querySelector(".flow-inspection")!.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		});
		return { page, card, box, edges, escape };
	}

	it("restores a shared Flow focus and resets only Flow settings", async () => {
		const tasks = [
			createTask({ id: "task-1", title: "Prepare", milestone: "m-1" }),
			createTask({ id: "task-2", title: "Ship", milestone: "m-2", dependencies: ["task-1"] }),
		];
		const filters = "?milestone=m-2&view=compact";
		const page = renderPage("/flow" + filters + "&scope=full&group=priority&done=show&focus=task-2&direction=up&depth=all", {
			tasks: withReadiness(tasks, { tasks, statuses: STATUSES, archivedTasks: [] }),
		});
		expect(page.querySelector(".flow-inspection")?.getAttribute("data-flow-id")).toBe("task-2");
		expect(comboboxValue(select(page, "Depth"))).toBe("Infinity");
		expect(comboboxValue(select(page, "Direction"))).toBe("up");
		await setSelectValue(select(page, "Depth"), "2");
		await setSelectValue(select(page, "Direction"), "both");
		expect(search().get("depth")).toBe("2");
		expect(search().has("direction")).toBe(false);
		await click(button(page, "task-2 ×"));
		expect(window.location.search).toBe(filters + "&scope=full&group=priority&done=show");
		expect(comboboxValue(select(page, "Group by"))).toBe("priority");
		await setSelectValue(select(page, "Group by"), "assignee");
		expect(search().get("group")).toBe("assignee");
		await click(button(page, "View"));
		await click(button(page, "Reset view"));
		expect(window.location.search).toBe(filters);
		expect(comboboxValue(select(page, "Group by"))).toBe("none");
		expect(page.querySelectorAll(".flow-item")).toHaveLength(1);
	});

	it("keeps Flow focus through visibility changes unless the focused task is hidden", async () => {
		const { page, card } = renderFlow([
			createTask({ id: "task-1", title: "Prepare", status: "Done" }),
			createTask({ id: "task-2", title: "Ship", dependencies: ["task-1"] }),
		]);
		await click(card("Ship")!);
		await setSelectValue(select(page, "Depth"), "2");
		await setSelectValue(select(page, "Direction"), "up");
		await click(button(page, "View"));
		for (const mode of ["Show", "Hide", "Dim"]) {
			await click(button(page, mode));
			expect(page.querySelector(".flow-inspection")?.getAttribute("data-flow-id")).toBe("task-2");
			expect(search().get("depth")).toBe("2");
			expect(search().get("direction")).toBe("up");
			expect(!!card("Prepare")).toBe(mode !== "Hide");
		}
		await click(button(page, "View"));
		await click(card("Prepare")!);
		expect(search().get("focus")).toBe("task-1");
		await click(button(page, "View"));
		await click(button(page, "Hide"));
		expect(page.querySelector(".flow-inspection")).toBeNull();
		expect(window.location.search).toBe("?done=hide");
	});

	it("groups Flow horizontally in workflow order with local steps and cross-status dependencies", async () => {
		const { page, box, edges } = renderFlow([
			createTask({ id: "task-1", title: "Prepare", status: "In Progress" }),
			createTask({ id: "task-2", title: "Build", dependencies: ["task-1"] }),
			createTask({ id: "task-3", title: "Ship", dependencies: ["task-2"] }),
			createTask({ id: "task-4", title: "Review", status: "Done" }),
		]);
		expect(page.querySelector(".task-flow")?.getAttribute("data-lines")).toBe("status");
		await setSelectValue(select(page, "Group by"), "status");
		expect(search().get("group")).toBe("status");
		expect([...page.querySelectorAll(".flow-head .flow-ribbon-label")].map(el => el.lastElementChild?.textContent)).toEqual(STATUSES);
		expect([...page.querySelectorAll<HTMLElement>(".flow-column")].map(el => el.title)).toEqual(["Step 0", "Step 1", "Step 0", "Step 0"]);
		expect(box("Build").top).toBe(box("Prepare").top);
		expect(edges()).toEqual(["task-1>task-2", "task-2>task-3"]);
	});

	it("remembers display preferences across Flow visits without adding them to the link", async () => {
		const { page } = renderFlow([
			createTask({ id: "task-1", title: "Prepare" }),
			createTask({ id: "task-2", title: "Ship", dependencies: ["task-1"] }),
		]);
		await click(button(page, "View"));
		await click(button(page, "Readiness"));
		await click(button(page, "Minimap"));
		await click(button(page, "View"));
		await click(page.querySelector(".flow-legend [aria-expanded]")!);
		expect(window.location.search).toBe("");
		async function revisit() {
			await click(layoutLink(page, "List"));
			await click(layoutLink(page, "Flow"));
			return [
				page.querySelector(".task-flow")?.getAttribute("data-lines"),
				page.querySelector(".flow-legend")?.getAttribute("data-open"),
				!!page.querySelector(".flow-mini"),
			];
		}
		expect(await revisit()).toEqual(["readiness", "true", true]);
		await click(button(page, "View"));
		await click(button(page, "Reset view"));
		expect(await revisit()).toEqual(["status", "false", false]);
	});

	it("colors a chain through a status change, then restores the overview colors after focus", async () => {
		const { page, card, escape } = renderFlow([
			createTask({ id: "TASK-1", title: "Start", status: "In Progress" }),
			createTask({ id: "TASK-2", title: "Middle", dependencies: ["TASK-1"] }),
			createTask({ id: "TASK-3", title: "Split", dependencies: ["TASK-2"] }),
			createTask({ id: "TASK-4", title: "East", dependencies: ["TASK-3"] }),
			createTask({ id: "TASK-5", title: "West", dependencies: ["TASK-3"] }),
		]);
		const route = (id: number) => page.querySelector(`path[data-to="TASK-${id}"]`)!;
		const color = (id: number) => route(id).getAttribute("stroke");
		const routes = () => [...page.querySelectorAll("path[data-from]")].map((path) => path.getAttribute("d")).sort();
		const initial = routes();
		await click(button(page, "View"));
		await click(button(page, "Readiness"));
		const blocked = color(3);
		expect(color(2)).toBe(statusColors.active);
		expect(blocked).toBeTruthy();
		expect(blocked).not.toBe(statusColors.active);
		await click(button(page, "Dependency chain"));
		expect(color(2)).toBe(color(3));
		expect(color(4)).not.toBe(color(5));
		expect(routes()).toEqual(initial);
		await click(button(page, "View"));
		await click(page.querySelector(".flow-legend [aria-expanded]")!);
		const swatches = [...page.querySelectorAll<HTMLElement>(".flow-legend-entry .flow-swatch")].map((s) => s.style.background);
		for (const id of [2, 3, 4, 5]) expect(swatches).toContain(color(id)!);
		const chain = [...page.querySelectorAll(".flow-legend-entry")].find((item) => item.textContent?.includes("TASK-1"))!;
		await click(chain);
		expect(chain.getAttribute("aria-pressed")).toBe("true");
		const opacity = (id: number) => Number(route(id).getAttribute("opacity"));
		expect(opacity(2)).toBe(opacity(3));
		expect(opacity(4)).toBeGreaterThan(0);
		expect(opacity(4)).toBeLessThan(opacity(2));
		await click(chain);
		expect(chain.getAttribute("aria-pressed")).toBe("false");
		await click(chain);
		await click(card("Middle")!);
		expect(page.querySelector(".flow-legend-entry[aria-pressed=true]")).toBeNull();
		expect(page.querySelector(".flow-legend")?.textContent).toContain("Dependencies");
		expect(color(2)).toBe(blocked);
		expect(color(3)).toBe(statusColors.done);
		await escape();
		expect(color(2)).toBe(color(3));
		expect(routes()).toEqual(initial);
	});

	it("keeps a crossing dependency visible between offscreen tasks while panning Flow", async () => {
		const tasks = Array.from({ length: 16 }, (_, i) =>
			createTask({
				id: `TASK-${i + 1}`,
				title: `Step ${i + 1}`,
				dependencies: i === 0 ? [] : i === 15 ? ["TASK-15", "TASK-2"] : [`TASK-${i}`],
			}),
		);
		const { page } = renderFlow(tasks);
		const view = page.querySelector<HTMLElement>(".flow-scroll")!;
		const map = page.querySelector<HTMLElement>(".flow-lines")!.parentElement!;
		const route = () => map.querySelector('path[data-from="TASK-2"][data-to="TASK-16"]')?.getAttribute("d");
		const initial = route();
		expect(initial).toBeTruthy();
		const rect = view.getBoundingClientRect();
		view.getBoundingClientRect = () => ({ ...rect, left: 0, top: 0, width: 640, height: 480 });
		async function pan(offset: number) {
			map.getBoundingClientRect = () => ({ ...rect, left: -offset, top: 0 });
			await act(async () => {
				view.dispatchEvent(new window.Event("scroll"));
			});
		}
		await pan(1500);
		expect(map.querySelector('[data-flow-id="TASK-2"]')).toBeNull();
		expect(map.querySelector('[data-flow-id="TASK-16"]')).toBeNull();
		expect(route()).toBe(initial);
		await pan(0);
		expect(map.querySelector('[data-flow-id="TASK-2"]')).toBeTruthy();
		expect(route()).toBe(initial);
	});

	it("draws only edges traversed in the selected direction and depth, preserving the full triangle on Escape", async () => {
		const { page, card, edges, escape } = renderFlow([
			createTask({ id: "task-1", title: "Reserve" }),
			createTask({ id: "task-2", title: "Release", dependencies: ["task-1"] }),
			createTask({ id: "task-3", title: "Quote", dependencies: ["task-1", "task-2"] }),
		]);
		const all = ["task-1>task-2", "task-1>task-3", "task-2>task-3"];
		expect(edges()).toEqual(all);
		await click(card("Release")!);
		expect(edges()).toEqual(["task-1>task-2", "task-2>task-3"]);
		await setSelectValue(select(page, "Depth"), "2");
		expect(edges()).toEqual(["task-1>task-2", "task-2>task-3"]);
		await setSelectValue(select(page, "Direction"), "up");
		expect(edges()).toEqual(["task-1>task-2"]);
		await click(card("Reserve")!);
		await setSelectValue(select(page, "Direction"), "down");
		expect(edges()).toEqual(all);
		await setSelectValue(select(page, "Depth"), "1");
		expect(edges()).toEqual(["task-1>task-2", "task-1>task-3"]);
		await escape();
		expect(edges()).toEqual(all);
	});

	const breakfast = [
		createTask({ id: "TASK-1", title: "Breakfast", dependencies: ["TASK-2", "TASK-3", "TASK-4"] }),
		createTask({ id: "TASK-2", title: "Seat", parentTaskId: "TASK-1" }),
		createTask({ id: "TASK-3", title: "Eat", parentTaskId: "TASK-1" }),
		createTask({ id: "TASK-4", title: "Kitchen" }),
	];

	it("draws one arrow on a short family link from either focus direction", () => {
		const ready = withReadiness(breakfast, { tasks: breakfast, archivedTasks: [], statuses: STATUSES });
		const { cards } = flowRecords(ready, ready, STATUSES, [], []);
		const graph = flowGraph(cards, new Set());
		const focus = (id: string) => layoutFocus(graph, { id, direction: "both", depth: 1 }, 210).layout.links;
		const family = focus("TASK-1").filter((edge) => edge.from !== "TASK-4");
		const straight = family.find((edge) => edge.from === "TASK-2")!;
		expect(straight.segments).toHaveLength(1);
		expect(straight.segments[0]?.vertical).toBe(true);
		expect(family.find((edge) => edge.from === "TASK-3")?.points.at(-1)).toEqual(straight.points.at(-1));
		for (const link of [straight, ...focus("TASK-2")]) {
			expect(link.line).toBe(rounded(link.points).line);
			for (const zoom of [0.7, 1, 1.5, 2]) {
				for (const traced of [false, true]) {
					expect(busArrows([link], zoom, traced).map((a) => a.angle)).toEqual([-90]);
				}
			}
		}
	});

	it("counts blocking children only on their vertical branch", async () => {
		const { page, card, edges } = renderFlow(breakfast);
		await click(card("Breakfast")!);
		expect(page.querySelector(".flow-family-links")).toBeNull();
		expect(page.querySelector(".flow-inspection .flow-port")?.textContent).toBe("1");
		expect(edges()).toEqual(["TASK-2>TASK-1", "TASK-3>TASK-1", "TASK-4>TASK-1"]);
		await click(card("Seat")!);
		expect(page.querySelector(".flow-stem")).toBeNull();
		expect(page.querySelector(".flow-inspection .flow-port")).toBeNull();
		expect(edges()).toEqual(["TASK-2>TASK-1"]);
	});

	it("shows a sibling dependency in focus even when neither child depends on the parent", async () => {
		const { page, card, box, edges } = renderFlow([
			createTask({ id: "TASK-1", title: "Calculate prices" }),
			createTask({ id: "TASK-2", title: "Round", parentTaskId: "TASK-1", dependencies: ["TASK-3"] }),
			createTask({ id: "TASK-3", title: "Discount", parentTaskId: "TASK-1" }),
		]);
		await click(card("Calculate prices")!);
		expect(parseFloat(box("Discount").left)).toBeLessThan(parseFloat(box("Round").left));
		expect(box("Discount").top).toBe(box("Round").top);
		const parent = box("Calculate prices");
		expect(parseFloat(box("Round").top)).toBeGreaterThan(parseFloat(parent.top) + parseFloat(parent.height));
		expect(page.querySelector(".flow-family-links")).toBeTruthy();
		expect(edges()).toEqual(["TASK-3>TASK-2"]);
		expect(page.querySelector(".flow-inspection .flow-port")).toBeNull();
		await setSelectValue(select(page, "Direction"), "up");
		expect(edges()).toEqual(["TASK-3>TASK-2"]);
	});

	it("keeps normal cards and distinct hierarchy branches for mixed sibling chains", async () => {
		const { page, card, box, edges } = renderFlow([
			createTask({ id: "TASK-1", title: "Ticketing" }),
			createTask({ id: "TASK-2", title: "Prices", parentTaskId: "TASK-1", dependencies: ["TASK-3"] }),
			createTask({ id: "TASK-3", title: "Products" }),
			createTask({ id: "TASK-4", title: "Quote", dependencies: ["TASK-2"] }),
			createTask({ id: "TASK-5", title: "Base", parentTaskId: "TASK-2" }),
			createTask({ id: "TASK-6", title: "Tax", parentTaskId: "TASK-2", dependencies: ["TASK-5"] }),
			createTask({ id: "TASK-7", title: "Fee", parentTaskId: "TASK-2", dependencies: ["TASK-5"] }),
			createTask({ id: "TASK-8", title: "Total", parentTaskId: "TASK-2", dependencies: ["TASK-6", "TASK-7"] }),
			createTask({ id: "TASK-9", title: "Currency", parentTaskId: "TASK-2" }),
		]);
		await click(card("Prices")!);
		const normal = box("Products");
		for (const name of ["Ticketing", "Base", "Tax", "Fee", "Total", "Currency"]) {
			expect(box(name).width).toBe(normal.width);
			expect(box(name).height).toBe(normal.height);
		}
		expect(page.querySelector(".flow-stem")).toBeTruthy();
		expect(page.querySelectorAll(".flow-family-links path")).toHaveLength(4);
		expect(box("Base").left).toBe(box("Currency").left);
		expect(box("Tax").left).toBe(box("Fee").left);
		expect(parseFloat(box("Tax").left)).toBeGreaterThan(parseFloat(box("Base").left));
		expect(parseFloat(box("Total").left)).toBeGreaterThan(parseFloat(box("Tax").left));
		expect(Math.abs(parseFloat(box("Tax").top) - parseFloat(box("Fee").top))).toBeGreaterThan(parseFloat(normal.height));
		expect(edges()).toEqual(["TASK-2>TASK-4", "TASK-3>TASK-2", "TASK-5>TASK-6", "TASK-5>TASK-7", "TASK-6>TASK-8", "TASK-7>TASK-8"]);
		expect(page.querySelector('[data-from="TASK-9"], [data-to="TASK-9"]')).toBeNull();
	});

	it("places the family vertically and dependencies horizontally, restoring the overview on Escape", async () => {
		const { page, card, box, edges, escape } = renderFlow([
			createTask({ id: "TASK-1", title: "Parent" }),
			createTask({ id: "TASK-2", title: "First", parentTaskId: "TASK-1" }),
			createTask({ id: "TASK-3", title: "Second", parentTaskId: "TASK-1" }),
			createTask({ id: "TASK-4", title: "Other", dependencies: ["TASK-1"] }),
			createTask({ id: "TASK-5", title: "Nested", parentTaskId: "TASK-2" }),
		]);
		const positions = () => [...page.querySelectorAll<HTMLElement>(".flow-node")].map(node => [node.style.left, node.style.top]);
		const before = positions();
		await click(card("Parent")!);
		expect(box("First").left).toBe(box("Parent").left);
		expect(parseFloat(box("First").top)).toBeGreaterThan(parseFloat(box("Parent").top));
		expect(parseFloat(box("Other").left)).toBeGreaterThan(parseFloat(box("Parent").left));
		expect(edges()).toEqual(["TASK-1>TASK-4"]);
		expect(card("First")!.textContent).not.toContain("Subtask of TASK-1");
		expect(card("First")!.getAttribute("aria-label")).toContain("Subtask of TASK-1");
		expect(page.querySelectorAll('[data-relationship="child"]')).toHaveLength(2);
		expect(card("Other")!.closest(".flow-item")?.hasAttribute("data-relationship")).toBe(false);
		const axes = () => [...page.querySelectorAll(".flow-axis")].map(axis => axis.textContent);
		expect(axes()).toContain("Subtasks 2");
		expect(axes()).not.toContain("Parent");
		expect(page.querySelector(".flow-inspection")?.textContent).not.toContain("Subtasks");
		expect(card("Other")!.closest(".flow-item")?.getAttribute("data-dim")).toBe("false");
		await setSelectValue(select(page, "Direction"), "up");
		expect(card("Other")).toBeNull();
		await click(card("First")!);
		expect(card("Nested")!.closest(".flow-item")?.getAttribute("data-relationship")).toBe("child");
		expect(parseFloat(box("Parent").top)).toBeLessThan(parseFloat(box("First").top));
		expect(edges()).toEqual([]);
		expect(axes()).toContain("Parent");
		expect(axes()).toContain("Subtasks 1");
		expect(card("Parent")!.textContent).not.toContain("↰");
		expect(card("Parent")!.closest(".flow-item")?.querySelector(".flow-branch")).toBeNull();
		expect(box("Parent").height).toBe(box("Nested").height);
		expect(card("Parent")!.getAttribute("aria-label")).toContain("Parent ·");
		await escape();
		expect(positions()).toEqual(before);
	});

	it("explores folded dependencies and completed work without changing the readiness snapshot", async () => {
		const { page, card, box, escape } = renderFlow([
			createTask({ title: "Setup", status: "Done", milestone: "m-1" }),
			createTask({ id: "task-2", title: "Delivery", milestone: "m-2", labels: ["payments"], dueDate: "2026-12-30" }),
			createTask({ id: "task-2.1", title: "Implement", parentTaskId: "task-2", dependencies: ["task-1"] }),
			createTask({ id: "task-3", title: "Publish", dependencies: ["task-2.1"], milestone: "m-2" }),
		]);
		expect(card("Setup")?.closest(".flow-item")?.getAttribute("data-dim")).toBe("true");
		await click(button(page, "View"));
		await click(button(page, "Hide"));
		expect(card("Setup")).toBeNull();
		await click(button(page, "Show"));
		await click(button(page, "View"));
		await setSelectValue(select(page, "Group by"), "milestone");
		expect(card("Setup")).toBeTruthy();
		expect(page.textContent).toContain("No milestone");
		await click(button(page, "View"));
		await click(button(page, "Collapse all"));
		expect(card("Implement")).toBeNull();
		const coordinates = (title: string) => [box(title).left, box(title).top];
		const concealed = (title: string) => card(title)?.closest<HTMLElement>(".flow-item")?.style.visibility === "hidden";
		const before = coordinates("Publish");
		expect(before.every(Boolean)).toBe(true);
		expect([...page.querySelectorAll("button")].some((item) => item.textContent === "Focus")).toBe(false);
		await click(button(page, "Full screen"));
		await click(card("Delivery")!);
		expect(concealed("Delivery")).toBe(true);
		expect(page.querySelector(".flow-inspection h3")?.textContent).toBe("Delivery");
		expect(page.querySelector(".flow-inspection")?.textContent).toContain("payments");
		expect([...page.querySelectorAll(".flow-axis")].map(axis => axis.textContent)).toContain("Subtasks 1");
		expect(page.querySelector(".flow-inspection")?.textContent).toContain("Due");
		expect(card("Implement")).toBeTruthy();
		expect(card("Publish")).toBeNull();
		await click(card("Implement")!);
		expect(card("Setup")).toBeTruthy();
		expect(card("Publish")).toBeTruthy();
		await setSelectValue(select(page, "Direction"), "up");
		expect(card("Publish")).toBeNull();
		await click(card("Setup")!);
		await setSelectValue(select(page, "Direction"), "both");
		expect(card("Publish")).toBeNull();
		await setSelectValue(select(page, "Depth"), "2");
		expect(card("Publish")).toBeTruthy();
		await escape();
		expect(page.querySelector(".flow-inspection")).toBeNull();
		expect(page.querySelector('[aria-label="Direction"]')).toBeNull();
		await act(async () => {
			button(page, "Exit full screen").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		});
		expect(button(page, "Full screen")).toBeTruthy();
		expect(concealed("Delivery")).toBe(false);
		expect(card("Implement")).toBeNull();
		expect(coordinates("Publish")).toEqual(before);
		await click(button(page, "View"));
		await click(button(page, "Expand one level"));
		expect(card("Implement")).toBeTruthy();
		expect(page.querySelector(".flow-counts [role=img]")?.getAttribute("aria-label")).toContain("Ready: 2");
	});

	it("does not attribute progress or an assignee to an ambiguous Flow task", () => {
		const tasks = [createTask({
			id: "TASK-1",
			assignee: ["@alice"],
			acceptanceCriteriaItems: [{ index: 1, text: "Build", checked: true }],
		})];
		const page = renderPage("/flow", {
			tasks: withReadiness(tasks, { tasks, archivedTasks: [], statuses: STATUSES, ambiguousIds: new Set(["TASK-1"]) }),
		});
		expect(page.textContent).toContain("Ambiguous task ID");
		expect(page.querySelector('[role="progressbar"]')).toBeNull();
		expect(page.textContent).not.toContain("@alice");
	});

	it("keeps the Flow milestone picker available to recover from no matches without clearing other filters", async () => {
		const page = renderPage("/flow?assignee=alice", {
			tasks: withReadiness(TASKS, { tasks: TASKS, archivedTasks: [], statuses: STATUSES }),
		});
		await click(page.querySelector<HTMLButtonElement>("button[aria-controls='task-filters']")!);
		const milestone = () => select(page, "Filter by milestone");
		await setSelectValue(milestone(), "__none");

		expect(milestone().closest("[hidden]")).toBeNull();
		expect(comboboxValue(milestone())).toBe("__none");
		expect(page.textContent).toContain("No tasks match these filters");
		expect(page.textContent).not.toContain("No open tasks");

		await setSelectValue(milestone(), "");
		expect(search().has("milestone")).toBe(false);
		expect(search().get("assignee")).toBe("alice");
		expect(page.textContent).toContain("Fix login bug");
		expect(page.textContent).not.toContain("Write docs");
	});

	it("keeps Ready in the Flow filter panel and carries it between layouts with the milestone", async () => {
		const tasks = [
			createTask({ title: "Build", milestone: "m-1" }),
			createTask({ id: "task-2", title: "Ship", milestone: "m-1", dependencies: ["task-1"] }),
		];
		const page = renderPage("/tasks?milestone=m-1&ready=true", {
			tasks: withReadiness(tasks, { tasks, archivedTasks: [], statuses: STATUSES }),
		});
		await click(layoutLink(page, "Flow"));
		const filter = page.querySelector<HTMLButtonElement>("button[aria-controls='task-filters']")!;
		expect(filter.textContent).toContain("2 active");
		expect(page.textContent).not.toContain("Ship");
		await click(filter);
		const ready = button(page, "Ready");
		expect(ready.closest("#task-filters")).toBeTruthy();
		expect(ready.getAttribute("aria-pressed")).toBe("true");
		await click(ready);
		expect(page.textContent).toContain("Ship");
		expect(search().has("ready")).toBe(false);
		expect(search().get("milestone")).toBe("m-1");
		await click(ready);
		await click(layoutLink(page, "Board"));
		expect(button(page, "Ready").getAttribute("aria-pressed")).toBe("true");
		expect(boardTaskIds(page)).toEqual(["task-1"]);
	});

	it("filters both layouts by readiness and keeps the other filters when Ready is toggled", async () => {
		const tasks = [
			...TASKS,
			createTask({ id: "task-105", priority: "medium", dependencies: ["task-103"] }),
			createTask({ id: "task-106", priority: "medium", dependencies: ["task-104"] }),
		];
		const pageOptions = (records: Task[]) => ({
			tasks: withReadiness(records, { tasks: records, archivedTasks: [], statuses: STATUSES }),
		});
		const options = pageOptions(tasks);
		const list = renderPage("/tasks?priority=medium&lane=none", options);
		const ready = button(list, "Ready");

		expect(ready.getAttribute("aria-pressed")).toBe("false");
		expect(await listedTaskIds(list)).toEqual(["task-105", "task-106", "task-102", "task-104"]);
		await click(ready);
		expect(ready.getAttribute("aria-pressed")).toBe("true");
		expect(search().get("ready")).toBe("true");
		expect(await listedTaskIds(list)).toEqual(["task-106"]);

		await click(layoutLink(list, "Board"));
		expect(boardTaskIds(list)).toEqual(["task-106"]);
		const bookmark = window.location.pathname + window.location.search;
		act(() => activeRoot?.unmount());
		const board = renderPage(bookmark, options);
		expect(button(board, "Ready").getAttribute("aria-pressed")).toBe("true");
		expect(boardTaskIds(board)).toEqual(["task-106"]);

		// An update to a dependency outside the priority filter makes its waiting task ready.
		renderTaskRoutes(pageOptions(tasks.map((task) => task.id === "task-103" ? { ...task, status: "Done" } : task)));
		expect(boardTaskIds(board)).toEqual(["task-105", "task-106"]);

		await click(button(board, "Ready"));
		expect(search().has("ready")).toBe(false);
		expect(search().get("priority")).toBe("medium");
		expect(boardTaskIds(board)).toEqual(["task-105", "task-106", "task-102", "task-104"]);
		await click(button(board, "Ready"));
		await click(button(board, "Clear filters"));
		expect(window.location.search).toBe("?lane=none");
		expect(boardTaskIds(board)).toHaveLength(tasks.length);
	});

	it("restores the layout and the filters from a URL opened afresh", async () => {
		const board = renderPage("/board?assignee=alice&priority=high");
		expect(boardTaskIds(board)).toEqual(["task-101"]);
		const filterButton = board.querySelector("button[aria-controls='task-filters']") as HTMLButtonElement;
		expect(filterButton.textContent).toBe("Filter2 active");
		await click(filterButton);
		expect(comboboxValue(select(board, "Filter by assignee"))).toBe("alice");
		expect(comboboxValue(select(board, "Filter by priority"))).toBe("high");
		act(() => activeRoot?.unmount());

		const list = renderPage("/tasks?status=In%20Progress");
		expect(await listedTaskIds(list)).toEqual(["task-102", "task-103"]);
		await click(list.querySelector("button[aria-controls='task-filters']") as HTMLButtonElement);
		expect(list.querySelector("button[aria-controls='task-filters-status']")?.textContent).toContain("In Progress");
	});

	const filterCases: Array<[filter: string, query: string, expected: string[]]> = [
		["status", "status=In%20Progress", ["task-102", "task-103"]],
		["excluded status", "excludeStatus=In%20Progress", ["task-101", "task-104"]],
		["assignee", "assignee=alice", ["task-101", "task-103"]],
		["unassigned", "assignee=__unassigned__", ["task-104"]],
		["label in its configured casing", "label=Bug", ["task-101", "task-104"]],
		["type", "type=Docs", ["task-102"]],
		["priority", "priority=medium", ["task-102", "task-104"]],
		["milestone", "milestone=m-1", ["task-101", "task-103"]],
		["no milestone", "milestone=__none", ["task-104"]],
	];

	const expectSameTasksInBothLayouts = async (query: string, expected: string[], tasks?: Task[]) => {
		const container = renderPage(`/tasks?${query}`, { tasks });
		expect((await listedTaskIds(container)).sort()).toEqual(expected);

		await click(layoutLink(container, "Board"));
		expect(boardTaskIds(container).sort()).toEqual(expected);
		return container;
	};

	it.each(filterCases)("shows the same tasks in both layouts for the %s filter", async (_filter, query, expected) => {
		await expectSameTasksInBothLayouts(query, expected);
	});

	// Labels and assignees that once made the board and the list disagree.
	const MATCHING_TASKS: Task[] = [
		createTask({ id: "task-201", title: "Labelled bug", labels: ["bug"], assignee: ["@Alex"] }),
		createTask({ id: "task-202", title: "Labelled docs", status: "In Progress", labels: ["docs"], assignee: ["@alex"] }),
		createTask({ id: "task-203", title: "Labelled support", status: "Done", labels: ["support"], assignee: ["@alexa"] }),
		createTask({ id: "task-204", title: "Labelled otherwise", status: "Done", labels: ["frontend"] }),
	];

	it("requires every repeated label in both layouts", async () => {
		await expectSameTasksInBothLayouts(
			"label=bug&label=docs&label=support",
			["task-205"],
			[...MATCHING_TASKS, createTask({ id: "task-205", title: "All labels", labels: ["docs", "support", "bug"] })],
		);
	});

	it("matches an assignee in any letter case, but only the whole name, in both layouts", async () => {
		const container = await expectSameTasksInBothLayouts("assignee=%40Alex", ["task-201", "task-202"], MATCHING_TASKS);

		// One option per name: @Alex and @alex select the same tasks, @alexa is another person.
		await click(container.querySelector("button[aria-controls='task-filters']") as HTMLButtonElement);
		const assignee = select(container, "Filter by assignee");
		expect(readComboboxChoices(assignee).map((option) => option.label)).toEqual([
			"All",
			"Unassigned",
			"@Alex",
			"@alexa",
		]);
		expect(comboboxValue(assignee)).toBe("@Alex");
	});

	it.each(["published", "live"])("searches %s descriptions in both layouts", async (mode) => {
		const fetchTasks = apiClient.fetchTasks;
		const tasks = mode === "live" ? ORDER_FIXTURE_TASKS.map(taskRow) : ORDER_FIXTURE_TASKS;
		apiClient.fetchTasks = async (options) =>
			ORDER_FIXTURE_TASKS.filter(task => options?.search && task.description?.includes(options.search)).map(taskRow);
		try {
		const container = renderPage("/tasks", { tasks, priorities: ORDER_FIXTURE_PRIORITIES });
		const field = container.querySelector("input[aria-label='Search tasks']") as HTMLInputElement;

		// Only the descriptions of the To Do tasks say "orchard"; a search of titles alone would find nothing.
		await typeInto(field, "orchard");
		expect(search().get("search")).toBe("orchard");
		expect(await listedTaskIds(container)).toEqual(["TASK-3", "TASK-1", "TASK-6", "TASK-5"]);

		await click(layoutLink(container, "Board"));
		expect(boardTaskIds(container).sort()).toEqual(["TASK-1", "TASK-3", "TASK-5", "TASK-6"]);
		} finally {
			apiClient.fetchTasks = fetchTasks;
		}
	});

	it("writes the configured spelling of filter values once the configuration is known", async () => {
		const container = renderPage(
			"/board?type=customer%20request&priority=VeRy%20HiGh&status=in%20progress&label=bug&label=docs&excludeStatus=done",
			{ types: ["Bug", "Customer Request"], priorities: ["Very High", "High", "Medium", "Low"] },
		);

		await waitFor(() => search().get("type") === "Customer Request");
		expect(search().get("priority")).toBe("very high");
		expect(search().getAll("status")).toEqual(["In Progress"]);
		expect(search().getAll("label")).toEqual(["bug", "docs"]);
		expect(search().getAll("excludeStatus")).toEqual(["Done"]);
		await click(container.querySelector("button[aria-controls='task-filters']") as HTMLButtonElement);
		const priority = select(container, "Filter by priority");
		expect(readComboboxChoices(priority).map((option) => option.label)).toEqual([
			"All",
			"Very High",
			"High",
			"Medium",
			"Low",
		]);
		expect(comboboxValue(priority)).toBe("very high");
	});

	it("drops filter values that are not configured", async () => {
		const container = renderPage("/board?type=unsupported&priority=urgent&view=compact");

		await waitFor(() => window.location.search === "?view=compact");
		expect(boardTaskIds(container).sort()).toEqual(["task-101", "task-102", "task-103", "task-104"]);
	});

	it("says when the filters match nothing, in both layouts and with milestone lanes", async () => {
		const container = renderPage("/tasks?search=zzqqxx&lane=milestone");
		expect(container.textContent).toContain("No tasks match these filters");

		await click(layoutLink(container, "Board"));
		expect(container.textContent).toContain("No tasks match these filters");
		expect(boardTaskIds(container)).toEqual([]);
	});

	it("clears every filter and the search but keeps the lanes and unrelated parameters", async () => {
		const container = renderPage(
			"/board?assignee=alice&label=bug&priority=high&type=Bug&search=login&lane=milestone&view=compact",
		);
		expect(boardTaskIds(container)).toEqual(["task-101"]);

		await click(button(container, "Clear filters"));

		expect(window.location.search).toBe("?lane=milestone&view=compact");
		expect(boardTaskIds(container).sort()).toEqual(["task-101", "task-102", "task-103", "task-104"]);
	});

	it("shows each task needing feedback once and removes it when the last answer arrives", async () => {
		const question = { index: 1, body: "Which date?", createdDate: "2026-03-01", answers: [] };
		const task = createTask({ id: "task-115", questions: [question, { ...question, index: 2 }] });
		const other = createTask({ id: "task-116" });
		const container = renderPage("/tasks?needsFeedback=true", { tasks: [task, other] });

		expect(await listedTaskIds(container)).toEqual([task.id]);
		await click(container.querySelector('a[href^="/board"]')!);
		expect(window.location.search).toBe("?needsFeedback=true");
		expect(boardTaskIds(container)).toEqual([task.id]);
		renderTaskRoutes({ tasks: [{ ...task, questions: task.questions?.map(q => ({ ...q, answers: [{ body: "Today", createdDate: "2026-03-02" }] })) }, other] });
		expect(boardTaskIds(container)).toEqual([]);
		await click(button(container, "Clear filters"));
		expect(boardTaskIds(container).sort()).toEqual([task.id, other.id]);
	});

	it("marks the row and the card of a task waiting for an answer until its last question is answered", async () => {
		const question = { index: 1, body: "Which date?", createdDate: "2026-03-01", answers: [] };
		const waiting = createTask({ id: "task-115", title: "Pick a date", questions: [question, { ...question, index: 2 }] });
		const other = createTask({ id: "task-116", title: "Ship it" });
		const container = renderPage("/tasks", { tasks: [waiting, other] });

		const rows = [listRow(container, waiting.id), listRow(container, other.id)];
		expect(rows.map((row) => openQuestionsMark(row)?.getAttribute("aria-label"))).toEqual([
			"2 open questions",
			undefined,
		]);
		expect(tabStops(rows[0])).toBe(tabStops(rows[1]));

		await click(layoutLink(container, "Board"));
		const cards = [boardCard(container, waiting.id), boardCard(container, other.id)];
		expect(cards.map((card) => openQuestionsMark(card)?.getAttribute("aria-label"))).toEqual([
			"2 open questions",
			undefined,
		]);
		expect(tabStops(cards[0])).toBe(tabStops(cards[1]));
		// The title link is how the keyboard reaches a card, so its name says what the mark shows.
		expect(cards.map((card) => card?.querySelector("h4 a")?.getAttribute("aria-label"))).toEqual([
			"Open task-115: Pick a date. 2 open questions",
			"Open task-116: Ship it",
		]);

		renderTaskRoutes({ tasks: [answerAll(waiting), other] });
		expect(openQuestionsMark(boardCard(container, waiting.id))).toBeUndefined();
		await click(layoutLink(container, "List"));
		expect(openQuestionsMark(listRow(container, waiting.id))).toBeUndefined();
	});

	it("shows the newest open question of each Needs feedback row and how many more are open", async () => {
		const asked = (index: number, body: string) => ({ index, body, createdDate: "2026-03-01", answers: [] });
		// Listed out of number order, with Q2 answered: Q3 is the newest open question, the one the task lists first.
		const waiting = createTask({
			id: "task-115",
			questions: [
				asked(1, "Which date?"),
				asked(3, "Which time zone?"),
				{ ...asked(2, "Which year?"), answers: [{ body: "2026", createdDate: "2026-03-02" }] },
			],
		});
		const single = createTask({ id: "task-117", questions: [asked(1, "Who reviews it?")] });
		const container = renderPage("/tasks?needsFeedback=true", {
			tasks: [waiting, single, createTask({ id: "task-116" })],
		});

		const rowText = (id: string) => listRow(container, id)?.textContent ?? "";
		expect(rowText(waiting.id)).toContain("Q3 Which time zone? and 1 more");
		expect(rowText(waiting.id)).not.toContain("Which date?");
		expect(rowText(single.id)).toContain("Q1 Who reviews it?");
		expect(rowText(single.id)).not.toContain("more");

		// Under the same filter a card keeps only its mark, and the full list has no question line.
		await click(layoutLink(container, "Board"));
		expect(openQuestionsMark(boardCard(container, waiting.id))).toBeTruthy();
		expect(boardCard(container, waiting.id)?.textContent).not.toContain("Which time zone?");
		await click(layoutLink(container, "List"));
		await click(button(container, "Clear filters"));
		expect(rowText(waiting.id)).not.toContain("Which time zone?");
		expect(openQuestionsMark(listRow(container, waiting.id))).toBeTruthy();
	});

	it("writes the choices of the filter panel to the URL", async () => {
		const container = renderPage("/tasks");
		const filterButton = container.querySelector("button[aria-controls='task-filters']") as HTMLButtonElement;
		expect(filterButton.getAttribute("aria-expanded")).toBe("false");
		await click(filterButton);

		await setSelectValue(select(container, "Filter by type"), "Docs");
		expect(search().get("type")).toBe("Docs");
		expect(await listedTaskIds(container)).toEqual(["task-102"]);
		expect(filterButton.textContent).toBe("Filter1 active");
		await setSelectValue(select(container, "Filter by type"), "");

		const choose = async (menu: string, option: string) => {
			const toggle = container.querySelector(`button[aria-controls='task-filters-${menu}']`) as HTMLButtonElement;
			if (toggle.getAttribute("aria-expanded") === "false") await click(toggle);
			const checkbox = Array.from(container.querySelectorAll(`#task-filters-${menu} label`))
				.find((label) => label.textContent?.trim() === option)
				?.querySelector("input");
			expect(checkbox).toBeTruthy();
			await click(checkbox as HTMLInputElement);
		};
		await choose("status", "To Do");
		await choose("status", "Done");
		expect(search().getAll("status")).toEqual(["To Do", "Done"]);
		expect(await listedTaskIds(container)).toEqual(["task-101", "task-104"]);

		await choose("labels", "Bug");
		await choose("labels", "enhancement");
		expect(search().getAll("label")).toEqual(["Bug", "enhancement"]);
		expect(container.querySelector("button[aria-controls='task-filters-labels']")?.textContent).toContain("2 selected");
		await click(button(container, "Clear label filter"));
		expect(search().has("label")).toBe(false);
	});
});

describe("Tasks page list", () => {
	const groupHeaders = (container: HTMLElement) =>
		Array.from(container.querySelectorAll("h3 button"), (header) => ({
			name: header.textContent ?? "",
			open: header.getAttribute("aria-expanded"),
		}));

	it("groups tasks by status in workflow order and keeps the order of `backlog task list` in each group", async () => {
		const container = renderPage("/tasks", { tasks: ORDER_FIXTURE_TASKS, priorities: ORDER_FIXTURE_PRIORITIES });

		// The final status starts closed: its header shows the count and no row is drawn.
		expect(groupHeaders(container)).toEqual([
			{ name: "To Do4", open: "true" },
			{ name: "In Progress1", open: "true" },
			{ name: "Done1", open: "false" },
		]);
		expect(container.textContent).not.toContain("Delta");

		// The same sections and order as `backlog task list --plain` prints for this fixture.
		expect(await listedTaskIds(container)).toEqual(["TASK-3", "TASK-1", "TASK-6", "TASK-5", "TASK-2", "TASK-4"]);
		expect(groupHeaders(container)[2]?.open).toBe("true");
	});

	it("opens the final status group when the Status filter selects it", () => {
		const container = renderPage("/tasks?status=Done", {
			tasks: ORDER_FIXTURE_TASKS,
			priorities: ORDER_FIXTURE_PRIORITIES,
		});

		expect(groupHeaders(container)).toEqual([{ name: "Done1", open: "true" }]);
		expect(container.querySelector("li a[aria-label^='Open TASK-4:']")).toBeTruthy();
	});

	it("names the status and priority marks of a row and shows the branch of a task from another branch", () => {
		const container = renderPage("/tasks", {
			tasks: [
				createTask({ id: "TASK-1", title: "Ranked", status: "In Progress", priority: "now" }),
				createTask({ id: "TASK-2", title: "Elsewhere", branch: "feature/login" }),
			],
			priorities: ORDER_FIXTURE_PRIORITIES,
		});
		const row = (id: string) =>
			container.querySelector(`li a[aria-label^='Open ${id}:']`)?.closest("li") as HTMLElement;
		const markNames = (id: string) =>
			Array.from(row(id).querySelectorAll("[role='img']"), (mark) => mark.getAttribute("aria-label"));

		expect(markNames("TASK-1")).toEqual(["now priority", "In Progress"]);
		expect(markNames("TASK-2")).toEqual(["No priority", "To Do"]);
		expect(row("TASK-2").textContent).toContain("Branch: feature/login");
	});
});

describe("Tasks page board", () => {
	// The cleanup preview renders stored timestamps in the viewer's timezone, so pin one.
	pinTimeZone("Asia/Tokyo");

	it("publishes every returned reorder task without a foreground refresh", async () => {
		const originalReorderTask = apiClient.reorderTask.bind(apiClient);
		const [sourceTask, siblingTask] = TASKS;
		if (!sourceTask || !siblingTask) throw new Error("Expected source and sibling tasks");
		const movedTask: Task = { ...sourceTask, status: "In Progress", ordinal: 2000 };
		const rebalancedSibling: Task = { ...siblingTask, ordinal: 3000 };
		let refreshes = 0;
		const publishedTasks: Task[] = [];
		apiClient.reorderTask = async () => ({
			success: true,
			task: movedTask,
			changedTasks: [rebalancedSibling, movedTask],
		});

		try {
			const container = renderPage("/board", {
				onRefreshData: async () => {
					refreshes += 1;
				},
				onTasksUpdated: (changedTasks) => publishedTasks.push(...changedTasks),
			});
			const targetColumn = Array.from(container.querySelectorAll("h3"))
				.find((heading) => heading.textContent === "In Progress")
				?.closest("[role='group']");
			const dropEvent = new window.Event("drop", { bubbles: true, cancelable: true });
			Object.defineProperty(dropEvent, "dataTransfer", {
				value: {
					getData: (type: string) => (type === "text/plain" ? movedTask.id : type === "text/status" ? "To Do" : ""),
				},
			});

			await act(async () => {
				targetColumn?.dispatchEvent(dropEvent);
				await Promise.resolve();
			});
			await waitFor(() => publishedTasks.length === 2);

			expect(publishedTasks).toEqual([rebalancedSibling, movedTask]);
			expect(refreshes).toBe(0);
		} finally {
			apiClient.reorderTask = originalReorderTask;
		}
	});

	it("shows only the milestone lanes that keep tasks under the active filters", async () => {
		const container = renderPage("/board?lane=milestone");
		expect(container.querySelector("[role='group'][aria-label='Release 1']")).toBeTruthy();
		expect(container.querySelector("[role='group'][aria-label='Release 2']")).toBeTruthy();

		await click(container.querySelector("button[aria-controls='task-filters']") as HTMLButtonElement);
		await setSelectValue(select(container, "Filter by assignee"), "alice");

		expect(boardTaskIds(container).sort()).toEqual(["task-101", "task-103"]);
		expect(container.querySelector("[role='group'][aria-label='Release 2']")).toBeNull();
	});

	it("shows the cards of a collapsed lane once a filter leaves it as the only lane", async () => {
		const container = renderPage("/board?lane=milestone");
		const releaseOne = container.querySelector("[role='group'][aria-label='Release 1']") as HTMLElement;
		await click(releaseOne.querySelector("button[aria-expanded='true']") as HTMLButtonElement);
		expect(boardTaskIds(container)).not.toContain("task-101");

		await click(container.querySelector("button[aria-controls='task-filters']") as HTMLButtonElement);
		await setSelectValue(select(container, "Filter by milestone"), "m-1");

		expect(boardTaskIds(container).sort()).toEqual(["task-101", "task-103"]);
	});

	it("lets milestone lanes be turned off when no task has a milestone", async () => {
		const container = renderPage("/board?lane=milestone", {
			tasks: [createTask({ id: "task-1" }), createTask({ id: "task-2", status: "Done" })],
		});
		const lanes = button(container, "Milestone lanes");
		expect(lanes.getAttribute("aria-pressed")).toBe("true");
		expect(lanes.disabled).toBe(false);

		await click(lanes);

		expect(search().has("lane")).toBe(false);
		expect(lanes.getAttribute("aria-pressed")).toBe("false");
		expect(lanes.disabled).toBe(true);
	});

	it("keeps the milestone filter when the lanes change", async () => {
		const container = renderPage("/board?milestone=m-1");

		await click(button(container, "Milestone lanes"));

		expect(search().get("lane")).toBe("milestone");
		expect(search().get("milestone")).toBe("m-1");
		expect(boardTaskIds(container).sort()).toEqual(["task-101", "task-103"]);
	});

	const milestoneToggle = (container: HTMLElement, name: string) => {
		const toggle = Array.from(container.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")).find(
			(element) => element.textContent?.startsWith(name),
		);
		if (!toggle) throw new Error(`Missing milestone toggle: ${name}`);
		return toggle;
	};

	it("groups only finished milestones using the configured final status and keeps their cards accessible", async () => {
		const container = renderPage("/board?lane=milestone", {
			statuses: ["Open", "Done", "Closed"],
			tasks: [
				createTask({ id: "task-1", title: "Waiting for closure", milestone: "m-1", status: "DONE" }),
				createTask({ id: "task-2", title: "Ready to ship", milestone: "m-2", status: "CLOSED" }),
			],
		});
		const history = milestoneToggle(container, "Completed milestones");
		expect(history.getAttribute("aria-expanded")).toBe("false");
		expect(history.textContent).toContain("1");
		expect(boardTaskIds(container)).toEqual(["task-1"]);
		await click(history);
		expect(boardTaskIds(container)).toEqual(["task-1"]);
		const laneHeaders = Array.from(container.querySelectorAll("button[aria-expanded]"));
		for (const [milestone, progress] of [["Release 1", "0%"], ["Release 2", "100%"]] as const) {
			const header = laneHeaders.find((element) => element.textContent?.includes(milestone));
			expect(header?.textContent).toContain(progress);
		}
		await click(milestoneToggle(container, "Release 2"));
		expect(boardTaskIds(container)).toEqual(["task-1", "task-2"]);
	});

	const milestoneCards = [
		createTask({ id: "task-1", title: "Email receipts", milestone: "m-1", status: "Done" }),
		createTask({ id: "task-2", title: "Email labels", milestone: "m-2", status: "Done" }),
		createTask({ id: "task-3", title: "Test refunds", milestone: "m-2" }),
	];

	it("reveals search results across closed lanes without changing milestone progress or normal folds", async () => {
		const container = renderPage("/board?lane=milestone", { tasks: milestoneCards });
		await click(milestoneToggle(container, "Release 2"));
		const field = container.querySelector("input[aria-label='Search tasks']") as HTMLInputElement;
		await typeInto(field, "Email");
		expect(boardTaskIds(container)).toEqual(["task-2", "task-1"]);
		expect(milestoneToggle(container, "Release 2").textContent).toContain("50%");
		await click(milestoneToggle(container, "Completed milestones"));
		await typeInto(field, "receipts");
		expect(boardTaskIds(container)).toEqual(["task-1"]);
		await typeInto(field, "");
		expect(milestoneToggle(container, "Completed milestones").getAttribute("aria-expanded")).toBe("false");
		expect(milestoneToggle(container, "Release 2").getAttribute("aria-expanded")).toBe("false");
	});

	it("keeps whole-milestone progress in search and opens the linked board with its name and cards", async () => {
		const container = renderPage("/milestones", { tasks: milestoneCards });
		await typeInto(container.querySelector("input[aria-label='Search tasks']") as HTMLInputElement, "Email");
		expect(container.textContent).toContain("50%");
		expect(container.textContent).not.toContain("Test refunds");
		const link = container.querySelector("a[href='/board?lane=milestone&milestone=m-1']");
		expect(link).toBeTruthy();
		await click(link as HTMLAnchorElement);
		expect(milestoneToggle(container, "Release 1").getAttribute("aria-expanded")).toBe("true");
		expect(boardTaskIds(container)).toEqual(["task-1"]);
		expect(container.textContent).not.toContain("Completed milestones");
	});

	it("keeps a just-finished lane in place until the next visit and opens a reopened milestone on a live update", async () => {
		const container = renderPage("/board?lane=milestone", { tasks: milestoneCards });
		const activeHeader = milestoneToggle(container, "Release 2");
		const finished = milestoneCards.map((task) => ({ ...task, status: "Done" }));
		renderTaskRoutes({ tasks: finished });
		expect(milestoneToggle(container, "Release 2")).toBe(activeHeader);
		expect(activeHeader.textContent).toContain("100%");
		expect(boardTaskIds(container)).toContain("task-3");

		await click(layoutLink(container, "List"));
		await click(layoutLink(container, "Board"));
		expect(milestoneToggle(container, "Completed milestones").textContent).toContain("2");
		expect(boardTaskIds(container)).toEqual([]);
		// A keyboard user had inspected the completed milestone, then closed it before the live update.
		const closedHeader = milestoneToggle(container, "Release 2");
		closedHeader.focus();
		await click(closedHeader);
		await click(closedHeader);
		renderTaskRoutes({ tasks: milestoneCards });
		expect(boardTaskIds(container)).toEqual(["task-3", "task-2"]);
		expect(document.activeElement).toBe(milestoneToggle(container, "Release 2"));
		expect(milestoneToggle(container, "Completed milestones").textContent).toContain("1");
	});

	it("offers cleanup on the final configured status in both layouts when it is not named Done", async () => {
		const options = {
			statuses: ["To Do", "Review", "Closed"],
			tasks: [createTask({ id: "task-200", title: "Closed task", status: "Closed" })],
		};
		const board = renderPage("/board", options);
		expect(board.querySelectorAll("button[aria-label='Clean up old tasks']")).toHaveLength(1);

		await click(layoutLink(board, "List"));
		expect(board.querySelectorAll("button[aria-label='Clean up old tasks']")).toHaveLength(1);
		act(() => activeRoot?.unmount());

		// Without the final status on screen there is nothing to clean up.
		const reviewOnly = renderPage("/tasks?status=Review", options);
		expect(reviewOnly.querySelector("button[aria-label='Clean up old tasks']")).toBeNull();
	});

	it("uses the configured date format in the cleanup preview", async () => {
		const originalGetCleanupPreview = apiClient.getCleanupPreview.bind(apiClient);
		apiClient.getCleanupPreview = async (age) => {
			expect(age).toBe(1);
			return {
				count: 1,
				tasks: [{ id: "task-200", title: "Closed task", createdDate: "2026-02-09 06:01" }],
			};
		};

		try {
			const container = renderPage("/board", {
				statuses: ["To Do", "Review", "Closed"],
				tasks: [createTask({ id: "task-200", title: "Closed task", status: "Closed" })],
				dateFormat: "dd/mm/yyyy",
			});

			await click(button(container, "Clean up old tasks"));
			await click(button(container, "1 day"));

			await waitFor(() => (container.textContent ?? "").includes("09/02/2026 15:01"));
			expect(container.textContent).not.toContain("2026-02-09 06:01");
			const renderedDate = Array.from(container.querySelectorAll("span[title]")).find(
				(element) => element.textContent === "09/02/2026 15:01",
			);
			expect(renderedDate?.getAttribute("title")).toBe("09/02/2026 06:01 (UTC)");
		} finally {
			apiClient.getCleanupPreview = originalGetCleanupPreview;
		}
	});
});

describe("List task links", () => {
	it.each([
		["Ctrl", { ctrlKey: true }],
		["Cmd", { metaKey: true }],
	] as const)("leaves a %s-click on a title link and on its row to the browser", (_key, modifier) => {
		const opened: string[] = [];
		const container = renderPage("/tasks", { onOpenTask: (task) => opened.push(task.id) });
		const title = container.querySelector("li a[aria-label^='Open task-101:']") as HTMLAnchorElement;
		const row = title.closest("li > div") as HTMLElement;
		// A listener on the window runs after the app's own handlers: it records whether the app took the click, then
		// stops jsdom from trying to follow the link, which it cannot do.
		const preventedByApp: boolean[] = [];
		window.addEventListener("click", (event) => {
			preventedByApp.push(event.defaultPrevented);
			event.preventDefault();
		});

		for (const target of [title, row]) {
			act(() => {
				target.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, ...modifier }));
			});
		}

		expect(preventedByApp).toEqual([false, false]);
		expect(opened).toEqual([]);
		expect(window.location.pathname).toBe("/tasks");
	});

	it("switches between Active, Completed, and Archived task state tabs on the list page", async () => {
		const originalFetchTasks = apiClient.fetchTasks;
		const requestedStates: string[] = [];
		apiClient.fetchTasks = (async (options?: { state?: string }) => {
			requestedStates.push(options?.state ?? "active");
			if (options?.state === "completed") {
				return [createTask({ id: "task-201", title: "Shipped auth flow", status: "Done", source: "archived" })];
			}
			if (options?.state === "archived") {
				return [createTask({ id: "task-202", title: "Parked spike idea", status: "To Do", source: "archived" })];
			}
			return TASKS;
		}) as typeof apiClient.fetchTasks;

		try {
			const container = renderPage("/tasks");
			expect(container.textContent).toContain("Fix login bug");

			await click(button(container, "Completed"));
			await waitFor(() => (container.textContent ?? "").includes("Shipped auth flow"));
			expect(window.location.search).toBe("?state=completed");
			expect(container.textContent).not.toContain("Parked spike idea");

			await click(button(container, "Archived"));
			await waitFor(() => (container.textContent ?? "").includes("Parked spike idea"));
			expect(window.location.search).toBe("?state=archived");
			expect(container.textContent).not.toContain("Shipped auth flow");
			expect(requestedStates).toEqual(["completed", "archived"]);
		} finally {
			apiClient.fetchTasks = originalFetchTasks;
		}
	});

	it("says what an empty Completed or Archived tab is missing instead of calling the project empty", async () => {
		const originalFetchTasks = apiClient.fetchTasks;
		apiClient.fetchTasks = (async () => []) as typeof apiClient.fetchTasks;

		try {
			const container = renderPage("/tasks", { tasks: [] });
			expect(container.textContent).toContain("No tasks yet");

			await click(button(container, "Completed"));
			await waitFor(() => (container.textContent ?? "").includes("off the board"));
			// The text names the cleanup by its button, the one that moves finished tasks to Completed.
			expect(container.textContent).toContain("Clean up old tasks");
			expect(container.textContent).not.toContain("No tasks yet");

			await click(button(container, "Archived"));
			await waitFor(() => (container.textContent ?? "").includes("No archived tasks"));
			expect(container.textContent).not.toContain("No tasks yet");
		} finally {
			apiClient.fetchTasks = originalFetchTasks;
		}
	});
});
