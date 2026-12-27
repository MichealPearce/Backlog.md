import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAddressBarLocation } from "../contexts/AddressBarLocationContext";
import { type LineMode, lineModes } from "../lib/flow-colors";
import { type DependencyScope, dependencyScopes, type Focus } from "../lib/flow-graph";
import { taskRouteOf } from "../lib/task-links";

const storageKey = "backlog.flow.display";
const defaults = {
	mini: false,
	legendOpen: false,
	overviewMode: "status" as LineMode,
	focusMode: "relationship" as LineMode,
};
export const flowGroups = ["none", "milestone", "status", "assignee", "label", "priority", "parent"] as const;
const graphDefaults = { group: "none", scope: "filtered" as DependencyScope, done: "dim" };

export type GraphChange = Partial<typeof graphDefaults>;

function readDisplay() {
	try {
		const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
		return {
			mini: saved.mini === true,
			legendOpen: saved.legendOpen === true,
			overviewMode: lineModes.find((mode) => mode === saved.overviewMode) ?? defaults.overviewMode,
			focusMode: lineModes.find((mode) => mode === saved.focusMode) ?? defaults.focusMode,
		};
	} catch {
		return defaults;
	}
}

export function useFlowOptions(project?: string) {
	const beneathTask = taskRouteOf(useAddressBarLocation()) !== null;
	const [params, setParams] = useSearchParams();
	const [display, setDisplay] = useState(readDisplay);
	const [fullscreen, setFullscreen] = useState(false);
	// All tasks can show several independent maps on the same page.
	const prefix = project === undefined ? "" : `flow.${project}.`;
	const get = (key: string) => params.get(prefix + key);
	const group = flowGroups.find((value) => value === get("group")) ?? graphDefaults.group;
	const scope = dependencyScopes.find((value) => value === get("scope")) ?? graphDefaults.scope;
	const done = ["show", "hide"].find((value) => value === get("done")) ?? graphDefaults.done;
	const id = get("focus");
	const direction = get("direction");
	const depth = get("depth");
	const focus = useMemo(() => {
		if (!id) return;
		const levels = depth === "2" || depth === "3" ? Number(depth) : 1;
		return {
			id,
			direction: direction === "up" || direction === "down" ? direction : "both",
			depth: depth === "all" ? Number.POSITIVE_INFINITY : levels,
		};
	}, [id, direction, depth]);

	function write(graph: typeof graphDefaults, target?: Focus) {
		if (beneathTask) return;
		const next = new URLSearchParams(params);
		function put(key: string, value?: string) {
			if (value) next.set(prefix + key, value);
			else next.delete(prefix + key);
		}
		for (const key of ["group", "scope", "done"] as const) {
			put(key, graph[key] === graphDefaults[key] ? undefined : graph[key]);
		}
		put("focus", target?.id);
		put("direction", target?.direction === "both" ? undefined : target?.direction);
		const levels = target?.depth === Number.POSITIVE_INFINITY ? "all" : String(target?.depth ?? 1);
		put("depth", levels === "1" ? undefined : levels);
		if (next.toString() !== params.toString()) setParams(next, { replace: true });
	}

	function saveDisplay(next: typeof defaults) {
		setDisplay(next);
		try {
			if (next === defaults) localStorage.removeItem(storageKey);
			else localStorage.setItem(storageKey, JSON.stringify(next));
		} catch {
			// Storage can be disabled. Keep the controls usable for this visit.
		}
	}

	return {
		group,
		scope,
		done,
		focus,
		fullscreen,
		setFullscreen,
		...display,
		update: (change: Partial<typeof defaults>) => saveDisplay({ ...display, ...change }),
		changeGraph: (change: GraphChange, target?: Focus) => write({ group, scope, done, ...change }, target),
		setFocus: (target?: Focus) => write({ group, scope, done }, target),
		reset() {
			write(graphDefaults);
			saveDisplay(defaults);
			setFullscreen(false);
		},
	};
}
