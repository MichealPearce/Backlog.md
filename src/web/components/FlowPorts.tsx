import { useI18n } from "../contexts/I18nContext";
import type { useFlowRelations } from "../hooks/useFlowRelations";
import type { layoutFocus } from "../lib/flow-focus";
import type { FlowGraph } from "../lib/flow-graph";

interface Props {
	id: string;
	graph: FlowGraph;
	scene?: ReturnType<typeof layoutFocus>;
	inspect: ReturnType<typeof useFlowRelations>["inspect"];
	onHover?: (id?: string) => void;
	onSelect?: (id: string) => void;
}

export default function FlowPorts({ id, graph, scene, inspect, onHover, onSelect }: Props) {
	const { t } = useI18n();
	return (["left", "right"] as const).map((side) => {
		const all = side === "left" ? graph.parents.get(id) : graph.dependents.get(id);
		const visible = scene ? scene.horizontal(id, all) : all;
		const hidden = side === "left" && !scene ? graph.hiddenParents.get(id) : undefined;
		const targets = hidden ? new Set([...(visible ?? []), ...hidden]) : visible;
		if (!targets?.size) return null;
		const label = t(side === "left" ? "common.dependencies" : "taskDetails.dependents");
		const outside = hidden && t("flow.hiddenBlockers", { count: hidden.size });
		const title = outside ? label + " · " + outside : label;
		return (
			<button
				key={side}
				type="button"
				className="flow-port focus-ring"
				data-side={side}
				data-hidden={hidden?.size}
				title={onSelect ? label : title + " · " + [...targets].join(", ")}
				aria-label={label + " · " + id}
				aria-description={outside}
				onMouseEnter={onHover && (() => onHover(id))}
				onMouseLeave={onHover && (() => onHover(undefined))}
				onClick={(event) => {
					const [first] = targets;
					if (onSelect && targets.size === 1 && first) onSelect(first);
					else inspect(label, targets, event);
				}}
			>
				{visible?.size || null}
				{hidden && "+" + hidden.size}
			</button>
		);
	});
}
