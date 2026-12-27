import type { ReactNode, Ref } from "react";
import { useI18n } from "../contexts/I18nContext";
import type { FlowCard, FlowGraph } from "../lib/flow-graph";
import { taskLinkLabel } from "../lib/task-links";
import { SubtasksIcon, describeSubtasks } from "./SubtaskControls";
import { ChevronDownIcon, ChevronRightIcon } from "./ui";
import TaskLink from "./TaskLink";

interface Props {
	card: FlowCard;
	graph: FlowGraph;
	horizontal?: (key: string, ids?: Set<string>) => Set<string> | undefined;
	records: Map<string, FlowCard>;
	relationship?: "parent" | "child" | "nested";
	concealed: boolean;
	mapped: boolean;
	detailed: boolean;
	selected: boolean;
	onPath: boolean;
	completed: string;
	expanded: boolean;
	indicators: ReactNode;
	onHover: (id?: string) => void;
	onInspect: (title: string, ids: Iterable<string>, event: React.MouseEvent) => void;
	onSelect: () => void;
	project?: string;
	reason?: string;
	onToggle?: () => void;
	linkRef: Ref<HTMLAnchorElement>;
}
export default function FlowTaskCard({
	card,
	graph,
	horizontal,
	records,
	concealed,
	relationship,
	mapped,
	detailed,
	selected,
	onPath,
	completed,
	expanded,
	indicators,
	onHover,
	onInspect,
	onSelect,
	project,
	reason,
	onToggle,
	linkRef,
}: Props) {
	const { t, tPlural } = useI18n();
	const { id, node, task, state } = card;
	const kids = graph.children.get(id) ?? [];
	const doneCount = kids.filter((key) => records.get(key)?.state === "done").length;
	function port(side: "left" | "right") {
		const all = side === "left" ? graph.parents.get(id) : graph.dependents.get(id);
		const ids = horizontal ? horizontal(id, all) : all;
		if (!ids?.size) return null;
		const name = t(side === "left" ? "common.dependencies" : "taskDetails.dependents");
		return (
			<button
				type="button"
				className="flow-port focus-ring"
				data-side={side}
				title={name + " · " + [...ids].join(", ")}
				aria-label={name + " · " + id}
				onMouseEnter={() => onHover(id)}
				onMouseLeave={() => onHover(undefined)}
				onClick={(event) => onInspect(name, ids, event)}
			>
				{ids.size}
			</button>
		);
	}
	const label = state === "ready" ? t("tasks.ready") : state === "waiting" ? t("flow.waiting") : task?.status;

	const parent = relationship && task && graph.hierarchy.parentOf(task);
	const badge =
		relationship === "parent" ? t("common.parent") : parent ? t("flow.subtaskOf", { id: parent.id }) : undefined;
	const title = task?.title ?? t("flow.ambiguous");

	return (
		<div
			className="flow-item"
			data-flow-id={id}
			key={id}
			style={{ visibility: concealed ? "hidden" : undefined }}
			data-relationship={relationship}
			data-dim={completed === "dim" && state === "done" && !selected}
		>
			{task ? (
				<TaskLink
					task={task}
					overviewProject={project}
					draggable={false}
					className="flow-card focus-ring"
					aria-label={badge ? badge + " · " + taskLinkLabel(task, t) : taskLinkLabel(task, t)}
					title={[title, reason, task.assignee.join(", ")].filter(Boolean).join(" · ")}
					aria-current={selected ? "true" : undefined}
					data-status={state}
					data-path={onPath}
					ref={linkRef}
					onClick={(event) => {
						if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) {
							event.preventDefault();
							onSelect();
						}
					}}
				>
					<span className="flex items-center gap-1.5 text-[11px] text-ink-2">
						<span className="flow-dot" data-status={state} />
						<span className="flow-id mr-auto truncate font-mono">{id}</span>
						{id.length < 8 && <span className="flow-state truncate">{label}</span>}
						<span className="flow-indicators">{indicators}</span>
					</span>
					<span className="flow-title line-clamp-2">{title}</span>
					{node?.outsideScope && (
						<span className="flow-outside truncate text-[11px] text-you">{t("flow.outside")}</span>
					)}
					{node?.step === null && <span className="flow-needs text-xs text-ink-3">{reason}</span>}
					{node && node.step !== null && node.blockers.length > 0 && !mapped && (
						<span className="flow-needs text-xs text-ink-3">
							{t("taskDetails.blockedBy", { ids: node.blockers.join(", ") })}
						</span>
					)}
					{detailed && (
						<span className="flow-meta truncate text-ink-2">
							{[task?.assignee.join(", "), task?.milestone, task?.labels[0]].filter(Boolean).join(" · ")}
						</span>
					)}
				</TaskLink>
			) : (
				<span className="flow-card">
					<span className="font-mono text-xs text-ink-2">{id}</span>
					{title}
				</span>
			)}
			{mapped && port("left")}
			{mapped && port("right")}
			{relationship !== "parent" && !!kids.length && (
				<div className="flow-branch">
					<button
						type="button"
						className="focus-ring"
						title={describeSubtasks({ total: kids.length, completed: doneCount }, t, tPlural)}
						aria-label={t("taskDetails.subtasks") + " · " + id}
						onClick={(event) => onInspect(t("taskDetails.subtasks"), kids, event)}
					>
						<SubtasksIcon />
						{kids.length}
					</button>
					{onToggle && (
						<button
							type="button"
							className="focus-ring"
							aria-expanded={expanded}
							title={t(expanded ? "taskDetails.collapse" : "taskDetails.expand")}
							onClick={onToggle}
						>
							{expanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
						</button>
					)}
				</div>
			)}
		</div>
	);
}
