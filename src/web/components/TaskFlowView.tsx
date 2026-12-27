import FlowLegend from "./FlowLegend";
import { flowLegend, flowStatusSegments } from "../lib/flow-colors";
import { useFlowNavigation } from "../hooks/useFlowNavigation";
import { useFlowRelations } from "../hooks/useFlowRelations";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FlowNode } from "../../core/task-flow.ts";
import type { Task, Milestone } from "../../types";
import { useI18n } from "../contexts/I18nContext";
import { layoutFocus } from "../lib/flow-focus";
import FlowInspection from "./FlowInspection";
import { useFlowCamera } from "../hooks/useFlowCamera";
import { flowRecords, flowGraph, scopeRecords, type FlowCard } from "../lib/flow-graph";
import { RIBBON, isHorizontalGroup, layoutFlow } from "../lib/flow-layout";
import { CARD_HEIGHT, CARD_WIDTH, type ExpandedCard } from "../lib/flow-routing";
import AcceptanceCriteriaProgress from "./AcceptanceCriteriaProgress";
import type { MenuAction } from "./ActionsMenu";
import FlowMinimap from "./FlowMinimap";
import FlowPorts from "./FlowPorts";
import { useFlowOptions } from "../hooks/useFlowOptions";
import FlowToolbar from "./FlowToolbar";
import FlowTaskCard from "./FlowTaskCard";
import { FlowMap } from "./FlowMap";
import OpenQuestionsMark from "./OpenQuestionsMark";
import PriorityBars from "./PriorityBars";
import TaskLink from "./TaskLink";
import { Button } from "./ui";

interface FlowProps {
	tasks: Task[];
	visibleTasks: Task[];
	statuses: string[];
	dateFormat?: string;
	milestones?: Milestone[];
	archived?: Milestone[];
	priorities?: string[];
	project?: string;
}
const emptyMilestones: Milestone[] = [];
function toggle(set: Set<string>, id: string) {
	const next = new Set(set);
	if (!next.delete(id)) next.add(id);
	return next;
}
export default function TaskFlowView({
	tasks,
	visibleTasks,
	statuses,
	dateFormat,
	milestones = emptyMilestones,
	archived = emptyMilestones,
	priorities,
	project,
}: FlowProps) {
	const { t, tPlural } = useI18n();
	const options = useFlowOptions(project);
	const { group, done, mini, fullscreen } = options;
	const camera = useFlowCamera();
	const { zoom, viewport } = camera;
	const [folded, setFolded] = useState(new Set<string>());
	const [closed, setClosed] = useState(new Set<string>());
	const { relations, setRelations, inspect, popup } = useFlowRelations();
	const sections = useRef(new Map<string, HTMLElement>());
	const { cards, completed, recommendedId } = useMemo(
		() => flowRecords(tasks, visibleTasks, statuses, milestones, archived, priorities),
		[tasks, visibleTasks, statuses, milestones, archived, priorities],
	);
	const records = useMemo(() => (done === "hide" ? cards : [...cards, ...completed]), [cards, completed, done]);
	const { shown, matching, hidden, hasExternal } = useMemo(
		() => scopeRecords(records, options.scope),
		[records, options.scope],
	);
	const byId = useMemo(() => new Map(records.map((card) => [card.id, card])), [records]);
	const navigation = useFlowNavigation(byId, camera, reveal, () => setRelations(undefined), hidden, options);
	const { selectedId, inspected, links, hover, setHover, show, controls } = navigation;
	const { focus, dismiss } = controls;
	const [obstacle, setObstacle] = useState<ExpandedCard>();
	const overviewGraph = useMemo(() => flowGraph(shown, folded, hidden), [shown, folded, hidden]);
	const overviewZoom = group === "none" ? 1 : (navigation.originZoom ?? zoom);
	const overview = useMemo(
		() => layoutFlow(overviewGraph, group, closed, recommendedId, overviewZoom, statuses),
		[overviewGraph, group, closed, recommendedId, overviewZoom, statuses],
	);
	const graph = useMemo(
		() => (focus && (folded.size || hidden.size) ? flowGraph(records, new Set()) : overviewGraph),
		[!!focus, folded, hidden, records, overviewGraph],
	);
	const expanded = zoom >= 0.7 && obstacle?.id === focus?.id ? obstacle : undefined;
	const detailHeight = zoom < 0.7 ? CARD_HEIGHT : (expanded?.height ?? 210);
	const scene = useMemo(
		() => (focus ? layoutFocus(graph, focus, detailHeight, expanded) : undefined),
		[graph, focus, detailHeight, expanded],
	);
	const layout = scene?.layout ?? overview;
	const lineMode = focus ? options.focusMode : options.overviewMode;
	const relatives = scene ? scene.children.length + Number(!!scene.parent) - scene.linked.size : 0;
	const legend = useMemo(
		() => flowLegend(lineMode, graph, layout, milestones, t, relatives),
		[lineMode, graph, layout, milestones, t, relatives],
	);
	const [locked, setLocked] = useState<string>();
	const [preview, setPreview] = useState<string>();
	const selectedKey = preview ?? locked;
	const entry = selectedKey === undefined ? undefined : legend.entries.get(selectedKey);
	function lock(key?: string) {
		setPreview(undefined);
		setLocked(key);
	}
	useLayoutEffect(() => {
		setPreview(undefined);
		setLocked(undefined);
	}, [lineMode, focus?.id]);
	const compact = !focus && project !== undefined && layout.independent.length > 0 && !graph.children.size;
	const available = [...layout.columns.flatMap((column) => column.cards), ...layout.stalled];
	if (!compact) available.push(...layout.independent);
	const current = selectedId && (graph.owner.get(selectedId) ?? selectedId);
	const selected =
		available.find((c) => c.id === current) ?? available.find((c) => c.id === recommendedId) ?? available[0];
	const traceId = hover ?? selected?.id ?? "";
	const path = useMemo(
		() => scene?.layout.positions ?? graph.path(traceId).levels,
		[scene, graph, traceId],
	);
	const direct = new Set(scene?.children);
	const family = new Set(direct);
	for (const id of family) {
		for (const child of graph.children.get(id) ?? []) family.add(child);
	}
	// A focus visit uses its own camera. Keep the overview's layout and history intact.
	const centered = useRef("");
	function frameFocus(fitAll: boolean) {
		const view = viewport.current;
		if (!scene || !view) return;
		const width = Math.min(layout.width, fitAll ? Infinity : 824);
		const height = Math.min(layout.height, fitAll ? Infinity : 710);
		const scale = Math.max(
			fitAll ? 0.05 : 1,
			Math.min(1.5, view.clientWidth / width, (view.clientHeight - 12) / height),
		);
		camera.jump({
			zoom: scale,
			left: (fitAll ? layout.width / 2 : scene.centerX) * scale - view.clientWidth / 2,
			top:
				(fitAll || layout.height * scale <= view.clientHeight ? layout.height / 2 : scene.middle) * scale -
				view.clientHeight / 2,
		});
	}
	useLayoutEffect(() => {
		if (!focus) {
			centered.current = "";
			return;
		}
		const key = [focus.id, focus.depth, focus.direction, done === "hide", obstacle?.id === focus.id].join(":");
		if (centered.current === key) return;
		centered.current = key;
		frameFocus(false);
	});
	const detail = zoom < 0.35 ? "overview" : zoom < 0.7 ? "compact" : zoom < 1.2 ? "standard" : "detail";
	const expandedId = detail === "compact" || detail === "overview" ? undefined : focus?.id;
	const counts = useMemo(() => flowStatusSegments(matching, t, "toolbar"), [matching, t]);
	const ready = counts.find(({ key }) => key === "ready")?.value ?? 0;
	const mapped = layout.columns.length > 0;
	const noMilestone = group === "milestone" && layout.bands.find((band) => !band.key);
	function reveal(id: string) {
		if (!available.some((card) => card.id === id)) {
			setFolded(new Set());
			setClosed(new Set());
		}
	}
	function resetView(clearHistory = false) {
		setClosed(new Set());
		navigation.resetView(clearHistory);
	}
	function indicators(task?: Task, density: "card" | "list" = "card") {
		if (!task) return null;
		return (
			<>
				{task.priority && <PriorityBars priority={task.priority} priorities={priorities} />}
				<AcceptanceCriteriaProgress task={task} density={density} />
				<OpenQuestionsMark task={task} />
			</>
		);
	}
	const rows = compact && (
		<ul className="divide-y divide-line-soft bg-surface">
			{layout.independent.map(
				({ id, task, state }) =>
					task && (
						<li key={id}>
							<TaskLink
								task={task}
								overviewProject={project}
								className="flex min-h-10 flex-wrap items-center gap-2 px-3.5 py-2 text-[13px] hover:bg-hover focus-ring"
							>
								<span className="flow-dot" data-status={state} />
								<span className="font-mono text-xs text-ink-2">{id}</span>
								<span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{task.title}</span>
								{ready > 1 && id === recommendedId && (
									<span className="text-xs text-accent-text">{t("flow.suggested")}</span>
								)}
								{indicators(task, "list")}
								<span className="text-xs text-ink-2">{state === "ready" ? t("tasks.ready") : task.status}</span>
							</TaskLink>
						</li>
					),
			)}
		</ul>
	);
	if (compact && !available.length && !mapped) return rows;
	const showReason = (node: FlowNode) => {
		const reasons = [];
		if (node.id === recommendedId) reasons.push(t("flow.suggested"));
		if (node.ambiguous) reasons.push(t("flow.ambiguous"));
		if (node.missing.length)
			reasons.push(
				tPlural(node.missing.length, "taskDetails.unknownDependencyOne", "taskDetails.unknownDependencyOther", {
					ids: node.missing.join(", "),
				}),
			);
		if (node.archived.length) reasons.push(t("flow.archived", { ids: node.archived.join(", ") }));
		if (node.step === null && !reasons.length) reasons.push(t("flow.stalled"));
		if (node.blockers.length) reasons.push(t("taskDetails.blockedBy", { ids: node.blockers.join(", ") }));
		if (node.immediateReadyIds.length) reasons.push(t("flow.unlocks", { ids: node.immediateReadyIds.join(", ") }));
		else if (node.downstreamCount) reasons.push(t("stats.downstreamHeld", { count: node.downstreamCount }));
		return reasons.join(" · ") || node.status;
	};
	function renderCard(card: FlowCard) {
		const mapped = layout.positions.has(card.id);
		return (
			<FlowTaskCard
				key={card.id}
				card={card}
				ports={
					(mapped || graph.hiddenParents.has(card.id)) && (
						<FlowPorts id={card.id} graph={graph} scene={scene} inspect={inspect} onHover={setHover} />
					)
				}
				relationship={
					card.id === scene?.parent
						? "parent"
						: direct.has(card.id)
							? "child"
							: family.has(card.id)
								? "nested"
								: undefined
				}
				graph={graph}
				records={byId}
				concealed={expandedId === card.id}
				mapped={mapped}
				detailed={zoom >= 1.2}
				selected={selected === card}
				onPath={path.has(card.id)}
				completed={done}
				expanded={!folded.has(card.id)}
				indicators={indicators(card.task)}
				onInspect={inspect}
				onSelect={() => show(card.id, { focus: true })}
				project={project}
				reason={card.node && showReason(card.node)}
				onToggle={focus ? undefined : () => setFolded(toggle(folded, card.id))}
				linkRef={(element) => {
					if (element) links.current.set(card.id, element);
					else links.current.delete(card.id);
				}}
			/>
		);
	}
	function section(label: string, items: FlowCard[]) {
		return (
			items.length > 0 && (
				<section
					className="panel-gutter py-3"
					ref={(element) => {
						if (element) sections.current.set(label, element);
						else sections.current.delete(label);
					}}
				>
					<h3 className="mb-2 text-xs font-medium text-ink-2">
						{label} <span className="rounded-chip bg-surface-2 px-1.5 font-mono">{items.length}</span>
					</h3>
					<div
						className="flow-cards"
						style={{
							zoom,
							gridTemplateColumns: `repeat(auto-fill, ${CARD_WIDTH}px)`,
							gridAutoRows: `minmax(${CARD_HEIGHT}px, auto)`,
						}}
					>
						{items.map(renderCard)}
					</div>
				</section>
			)
		);
	}
	function fit() {
		if (scene) return frameFocus(true);
		const view = viewport.current;
		if (!view) return;
		const header = view.querySelector(".flow-head")?.clientHeight ?? 0;
		const rows = group === "none" ? 0 : isHorizontalGroup(group) ? Number(!!noMilestone) : layout.bands.length;
		const fixed = rows * RIBBON;
		const scalable = layout.height - fixed / zoom;
		const remaining = view.clientHeight - header - fixed;
		const horizontal = view.clientWidth / layout.width;
		camera.animate(remaining > 0 ? Math.min(horizontal, remaining / scalable) : horizontal);
	}
	const jumps: [string, number][] = [
		[t("flow.independent"), layout.independent.length],
		[t("flow.unresolved"), layout.stalled.length],
	];
	const candidates = (focus ? matching : available).filter((card) => !card.node?.outsideScope && card.state === "ready");
	const nextReady = candidates.length
		? candidates[(candidates.findIndex((card) => card === selected) + 1) % candidates.length]
		: undefined;
	const actions: MenuAction[] = [];
	const viewActions: MenuAction[] = [];
	if (nextReady) actions.push({ label: t("flow.nextReady"), onSelect: () => show(nextReady.id) });
	if (!focus && graph.children.size) {
		if (folded.size) {
			viewActions.push({
				label: t("flow.expandLevel"),
				onSelect: () => setFolded(new Set([...folded].filter((id) => graph.owner.has(id)))),
			});
			viewActions.push({ label: t("flow.expandAll"), onSelect: () => setFolded(new Set()) });
		}
		if ([...graph.children.keys()].some((id) => !folded.has(id))) {
			viewActions.push({ label: t("flow.collapseAll"), onSelect: () => setFolded(new Set(graph.children.keys())) });
		}
	}
	viewActions.push({
		label: t("flow.reset"),
		onSelect: () => {
			options.reset();
			setFolded(new Set());
			lock();
			resetView(true);
		},
	});
	if (!focus && noMilestone && layout.bands.length > 1)
		actions.push({
			label: t("tasks.noMilestone") + " · " + noMilestone.cards.length,
			onSelect: () => {
				const view = viewport.current;
				const first = noMilestone.cards[0];
				if (!view || !first) return;
				view.scrollTop = noMilestone.start * zoom;
				view.scrollLeft = Math.max(0, (layout.positions.get(first.id)?.x ?? 0) * zoom - 30);
			},
		});
	if (!focus && mapped && !compact)
		for (const [name, total] of jumps) {
			if (total)
				actions.push({
					label: name + " · " + total,
					onSelect: () => {
						const view = viewport.current;
						const section = sections.current.get(name);
						if (!view || !section) return;
						view.scrollLeft = 0;
						section.scrollIntoView({ block: "start" });
					},
				});
		}
	return (
		<div
			className="task-flow flex grow flex-col"
			tabIndex={fullscreen ? -1 : undefined}
			data-fullscreen={fullscreen}
			data-lines={lineMode}
			data-detail={detail}
			data-project={project !== undefined}
			onKeyDown={(event) => {
				if (event.key !== "Escape") return;
				if (relations) setRelations(undefined);
				else if (entry) lock();
				else if (focus) dismiss();
				else if (fullscreen) options.setFullscreen(false);
				else return;
				event.stopPropagation();
			}}
		>
			<FlowToolbar
				options={options}
				navigation={controls}
				layout={layout}
				counts={counts}
				hasCompleted={completed.length > 0}
				hasExternal={hasExternal}
				actions={actions}
				viewActions={viewActions}
				changeGraph={(change) => {
					if (change.scope === options.scope) return;
					const hideFocus = change.done === "hide" && inspected?.state === "done";
					const target = hideFocus ? undefined : focus;
					options.changeGraph(change, target);
					if (!target) resetView();
				}}
			/>
			<div className="flow-stage">
				<div className="flow-scroll" tabIndex={inspected || fullscreen ? -1 : undefined} ref={viewport} {...camera.pan}>
					{mapped && (
						<FlowMap
							legend={legend}
							entry={entry}
							pin={navigation.pin ?? selected?.id}
							layout={layout}
							headers={{
								group: scene ? "none" : group,
								milestones,
								showProgress: group !== "status" && done !== "hide",
								toggle: (key) => setClosed(toggle(closed, key)),
							}}
							scene={scene}
							zoom={zoom}
							path={path}
							tracing={!!hover || selected?.id === current}
							renderCard={renderCard}
							inspect={(links, event) =>
								inspect(
									t("common.dependencies"),
									links.flatMap((link) => [link.from, link.to]),
									event,
								)
							}
						>
							{scene && inspected?.task && (
								<FlowInspection
									key={inspected.id}
									task={inspected.task}
									outsideScope={inspected.node?.outsideScope}
									onBounds={setObstacle}
									centerX={scene.centerX}
									middle={scene.middle}
									zoom={zoom}
									project={project}
									target={() => links.current.get(inspected.id)}
									state={inspected.state}
									milestone={
										milestones.find((m) => m.id === inspected.task?.milestone)?.title ?? inspected.task.milestone
									}
									ports={
										<FlowPorts id={inspected.id} graph={graph} scene={scene} inspect={inspect} onSelect={show} />
									}
									dateFormat={dateFormat}
									hasSubtasks={direct.size > 0}
									dismiss={dismiss}
								/>
							)}
						</FlowMap>
					)}
					{!compact && section(t(mapped ? "flow.independent" : "flow.now"), layout.independent)}
					{section(t("flow.unresolved"), layout.stalled)}
					{!records.length && (
						<p className="panel-gutter py-6 text-sm text-ink-2">
							{t(visibleTasks.length ? "flow.empty" : "tasks.noTasksMatch")}
						</p>
					)}
				</div>
				{legend.entries.size > 0 && (
					<FlowLegend
						open={options.legendOpen}
						setOpen={(legendOpen) => options.update({ legendOpen })}
						legend={legend}
						locked={locked}
						preview={setPreview}
						lock={lock}
					/>
				)}
				{mapped && (
					<div className="flow-zoom flex items-center gap-1">
						<Button size="sm" title={t("flow.zoomOut")} onClick={() => camera.animate(zoom / 1.25)}>
							−
						</Button>
						<Button size="sm" variant="quiet" className="min-w-14 tabular-nums" onClick={() => camera.animate(1)}>
							{Math.round(zoom * 100)}%
						</Button>
						<Button size="sm" title={t("flow.zoomIn")} onClick={() => camera.animate(zoom * 1.25)}>
							+
						</Button>
						<Button size="sm" onClick={fit}>
							{t("flow.fit")}
						</Button>
					</div>
				)}
				{mini && mapped && <FlowMinimap viewport={viewport} layout={layout} zoom={zoom} />}
				{relations && relations.ids.every((id) => byId.has(id)) && (
					<aside ref={popup} className="flow-relations">
						<div className="flex items-center justify-between px-2 font-medium">
							{relations.title}
							<Button size="sm" variant="quiet" aria-label={t("common.close")} onClick={() => setRelations(undefined)}>
								×
							</Button>
						</div>
						{relations.ids.map((id) => (
							<button
								type="button"
								className="block w-full rounded-control p-2 text-left hover:bg-hover focus-ring"
								key={id}
								onMouseEnter={() => setHover(id)}
								onMouseLeave={() => setHover(undefined)}
								onClick={() => {
									setHover(undefined);
									if (!focus && hidden.has(id)) {
										const origin = relations.anchor.closest<HTMLElement>("[data-flow-id]");
										show(id, { focus: true, returnId: origin?.dataset.flowId });
									} else show(id);
								}}
							>
								{id} · {byId.get(id)?.task?.title ?? t("flow.ambiguous")}
								{!focus && hidden.has(id) && (
									<span className="block text-xs text-you">{t("flow.outside")}</span>
								)}
							</button>
						))}
					</aside>
				)}
			</div>
			{compact && (
				<section className="border-t border-line">
					<h3 className="px-3.5 py-2 text-xs font-medium text-ink-2">{t("flow.independent")}</h3>
					{rows}
				</section>
			)}
		</div>
	);
}
