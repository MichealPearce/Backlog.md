import { createLaneMilestoneResolver } from "../../core/milestone-lanes.ts";
import type { TaskListItem } from "../../core/task-detail.ts";
import { buildTaskFlow, type FlowNode } from "../../core/task-flow.ts";
import type { Milestone, Task } from "../../types";
import { canonicalTaskId } from "../../utils/task-id.ts";
import { createTaskHierarchy, findTopLevelTasks } from "../../utils/task-subtasks.ts";
import { isTerminalStatus } from "../../utils/terminal-status.ts";

export interface FlowCard {
	id: string;
	node?: FlowNode;
	task?: Task;
	milestone: string;
	state: "ready" | "active" | "waiting" | "done";
}

export interface Focus {
	id: string;
	direction: string;
	depth: number;
}

export function flowRecords(
	tasks: Task[],
	visibleTasks: Task[],
	statuses: string[],
	milestones: Milestone[],
	archived: Milestone[],
	priorities?: string[],
) {
	const visible = new Set(visibleTasks.map((t) => t.id));
	const items = tasks.filter((t): t is TaskListItem => "flow" in t && Boolean(t.flow));
	const { nodes, recommendedId } = buildTaskFlow(items, visible, priorities);
	const byId = new Map(items.map((t) => [t.id, t]));
	const resolve = createLaneMilestoneResolver(milestones, archived);
	const cards: FlowCard[] = nodes.map((node) => ({
		id: node.id,
		node,
		task: node.ambiguous ? undefined : byId.get(node.id),
		milestone: resolve(node.milestone),
		state: node.step !== 0 ? "waiting" : node.started ? "active" : "ready",
	}));
	const completed: FlowCard[] = [];
	const counts = new Map<string, number>();
	for (const task of tasks) {
		const key = canonicalTaskId(task.id);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	for (const task of visibleTasks) {
		if (isTerminalStatus(task.status, statuses) && counts.get(canonicalTaskId(task.id)) === 1) {
			completed.push({ id: task.id, task, milestone: resolve(task.milestone), state: "done" });
		}
	}
	return { cards, completed, recommendedId };
}

function trace(start: string, edges: Map<string, Set<string>>, depth: number) {
	const visited = new Map([[start, 0]]);
	const expanded = new Set<string>();
	let frontier = [start];
	for (let level = 0; level < depth && frontier.length; level++) {
		const next: string[] = [];
		for (const id of frontier) {
			expanded.add(id);
			for (const other of edges.get(id) ?? []) {
				if (visited.has(other)) continue;
				visited.set(other, level + 1);
				next.push(other);
			}
		}
		frontier = next;
	}
	return { visited, expanded };
}

export const dependencyScopes = ["filtered", "direct", "full"] as const;
export type DependencyScope = (typeof dependencyScopes)[number];

// Limit only the overview. Focus and readiness still use the full prerequisite chain.
export function scopeRecords(records: FlowCard[], scope: DependencyScope) {
	const hidden = new Set<string>();
	for (const card of records) {
		if (card.node?.outsideScope) hidden.add(card.id);
	}
	const hasExternal = hidden.size > 0;
	const matching = hasExternal ? records.filter((card) => !hidden.has(card.id)) : records;
	if (scope === "full") hidden.clear();
	if (hasExternal && scope === "direct") {
		for (const card of matching) {
			for (const id of card.node?.blockers ?? []) hidden.delete(id);
		}
	}
	const shown =
		scope === "filtered" ? matching : hidden.size ? records.filter((card) => !hidden.has(card.id)) : records;
	return { shown, matching, hidden, hasExternal };
}

export function flowGraph(cards: FlowCard[], folded: Set<string>, hidden?: ReadonlySet<string>) {
	const tasks = cards.flatMap((card) => (card.task ? [card.task] : []));
	const hierarchy = createTaskHierarchy(tasks);
	const roots = findTopLevelTasks(tasks, hierarchy);
	const owner = new Map<string, string>();
	const rootOf = new Map<string, string>();
	const children = new Map<string, string[]>();
	// Walk from the same roots as list view. A folded parent represents its entire branch.
	for (const root of roots) {
		const queue = [root];
		for (const task of queue) {
			if (rootOf.has(task.id)) continue;
			rootOf.set(task.id, root.id);
			const kids = hierarchy.subtasksOf(task).filter((child) => !rootOf.has(child.id));
			if (kids.length)
				children.set(
					task.id,
					kids.map((child) => child.id),
				);
			for (const child of kids) {
				const representative = owner.get(task.id) ?? (folded.has(task.id) ? task.id : undefined);
				if (representative) owner.set(child.id, representative);
				queue.push(child);
			}
		}
	}
	const cardsByOpenId = new Set(cards.filter((c) => c.node).map((c) => c.id));
	const ids = new Map(cards.map((c) => [canonicalTaskId(c.id), c.id]));
	const hiddenParents = new Map<string, Set<string>>();
	const parents = new Map<string, Set<string>>();
	const dependents = new Map<string, Set<string>>();
	for (const card of cards) {
		const to = owner.get(card.id) ?? card.id;
		const sources = new Set(card.node?.blockers);
		// Done records have no readiness metadata. Add only visible historical links.
		for (const ref of card.task?.dependencies ?? []) {
			const id = ids.get(canonicalTaskId(ref));
			if (id && (!card.node || !cardsByOpenId.has(id))) sources.add(id);
		}
		for (const source of sources) {
			if (hidden?.has(source)) {
				if (!hiddenParents.has(to)) hiddenParents.set(to, new Set());
				hiddenParents.get(to)?.add(source);
				continue;
			}
			const from = owner.get(source) ?? source;
			if (from === to) continue;
			if (!parents.has(to)) parents.set(to, new Set());
			if (!dependents.has(from)) dependents.set(from, new Set());
			parents.get(to)?.add(from);
			dependents.get(from)?.add(to);
		}
	}
	const visible = cards.filter((card) => !owner.has(card.id));
	return {
		hierarchy,
		visible,
		visibleById: new Map(visible.map((card) => [card.id, card])),
		owner,
		rootOf,
		children,
		parents,
		hiddenParents,
		dependents,
		path: (id: string, focus?: Focus) => {
			const depth = focus?.depth ?? Number.POSITIVE_INFINITY;
			const up = trace(id, parents, focus?.direction === "down" ? 0 : depth);
			const down = trace(id, dependents, focus?.direction === "up" ? 0 : depth);
			const levels = new Map(down.visited);
			for (const [key, distance] of up.visited) levels.set(key, -distance);
			return {
				levels,
				// An edge is in scope only if the walk followed it from the selected task.
				includesLink: ({ from, to }: { from: string; to: string }) => up.expanded.has(to) || down.expanded.has(from),
			};
		},
	};
}
export type FlowGraph = ReturnType<typeof flowGraph>;
