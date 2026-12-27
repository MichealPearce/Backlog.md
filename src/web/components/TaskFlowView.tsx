import FlowLegend from "./FlowLegend";
import { flowLegend, lineModes, statusColors, type LineMode } from "../lib/flow-colors";
import { useFlowTransition } from "../hooks/useFlowTransition";
import { useFlowRelations } from "../hooks/useFlowRelations";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FlowNode } from "../../core/task-flow.ts";
import type { Task, Milestone } from "../../types";
import { useI18n } from "../contexts/I18nContext";
import { StackedBar } from "./charts/StackedBar";
import { layoutFocus } from "../lib/flow-focus";
import FlowInspection from "./FlowInspection";
import { type CameraPosition, useFlowCamera } from "../hooks/useFlowCamera";
import { flowRecords, flowGraph, type FlowCard, type Focus } from "../lib/flow-graph";
import { RIBBON, layoutFlow } from "../lib/flow-layout";
import { CARD_HEIGHT, CARD_WIDTH, type ExpandedCard } from "../lib/flow-routing";
import AcceptanceCriteriaProgress from "./AcceptanceCriteriaProgress";
import ActionsMenu, { type MenuAction } from "./ActionsMenu";
import FlowActions from "./FlowActions";
import FlowTaskCard from "./FlowTaskCard";
import { FlowMap, FlowMinimap } from "./FlowMap";
import OpenQuestionsMark from "./OpenQuestionsMark";
import PriorityBars from "./PriorityBars";
import TaskLink from "./TaskLink";
import { Button, SelectPopover, IconButton, ExpandIcon, CloseIcon } from "./ui";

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
	const [fullscreen, setFullscreen] = useState(false);
	const camera = useFlowCamera();
	const { zoom, viewport } = camera;
	const [group, setGroup] = useState("none");
	const [done, setDone] = useState("dim");
	const [mini, setMini] = useState(false);
	const [folded, setFolded] = useState(new Set<string>());
	const [closed, setClosed] = useState(new Set<string>());
	const [history, setHistory] = useState<string[]>([]);
	const [cursor, setCursor] = useState(-1);
	const selectedId = history[cursor];
	function select(id: string) {
		if (id === selectedId) return;
		setHistory([...history.slice(0, cursor + 1), id]);
		setCursor(cursor + 1);
	}
	const { relations, setRelations, inspect, popup } = useFlowRelations();
	const [hover, setHover] = useState<string>();
	const sections = useRef(new Map<string, HTMLElement>());
	const links = useRef(new Map<string, HTMLAnchorElement>());
	const { cards, completed, recommendedId } = useMemo(
		() => flowRecords(tasks, visibleTasks, statuses, milestones, archived, priorities),
		[tasks, visibleTasks, statuses, milestones, archived, priorities],
	);
	const records = useMemo(() => (done === "hide" ? cards : [...cards, ...completed]), [cards, completed, done]);
	const byId = useMemo(() => new Map(records.map((card) => [card.id, card])), [records]);
	const [overviewMode, setOverviewMode] = useState<LineMode>("default");
	const [focusMode, setFocusMode] = useState<LineMode>("relationship");
	const [inspection, setInspection] = useState<
		Focus & {
			origin: CameraPosition;
			initialId: string;
			previousCursor: number;
			previousHistory: string[];
		}
	>();
	const captureTransition = useFlowTransition(viewport, inspection?.id);
	const inspected = inspection && byId.get(inspection.id);
	const focus = inspected && inspection;
	const [obstacle, setObstacle] = useState<ExpandedCard>();
	const overviewGraph = useMemo(() => flowGraph(records, folded), [records, folded]);
	const overviewZoom = focus?.origin.zoom ?? zoom;
	const overview = useMemo(
		() => layoutFlow(overviewGraph, group, closed, recommendedId, overviewZoom),
		[overviewGraph, group, closed, recommendedId, overviewZoom],
	);
	const graph = useMemo(
		() => (inspection && folded.size ? flowGraph(records, new Set()) : overviewGraph),
		[!!inspection, folded, records, overviewGraph],
	);
	const detailHeight = zoom < 0.7 ? CARD_HEIGHT : obstacle && obstacle.id === focus?.id ? obstacle.height : 210;
	const scene = useMemo(
		() => (focus ? layoutFocus(graph, focus, detailHeight) : undefined),
		[graph, focus, detailHeight],
	);
	const layout = scene?.layout ?? overview;
	const lineMode = scene ? focusMode : overviewMode;
	const choices: readonly LineMode[] = scene ? ["relationship", ...lineModes] : lineModes;
	const relatives = scene ? scene.children.length + Number(!!scene.parent) : 0;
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
	const returnTo = useRef<string | undefined>(undefined);
	const path = scene ? new Set(layout.positions.keys()) : graph.path(hover ?? selected?.id ?? "").ids;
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
		const key = [focus.id, focus.depth, focus.direction, obstacle?.id === focus.id].join(":");
		if (centered.current === key) return;
		centered.current = key;
		frameFocus(false);
	});
	const detail = zoom < 0.35 ? "overview" : zoom < 0.7 ? "compact" : zoom < 1.2 ? "standard" : "detail";
	const expandedId = detail === "compact" || detail === "overview" ? undefined : focus?.id;
	function expand(id: string, index?: number) {
		if (!byId.get(id)?.task) return;
		if (id !== inspection?.id) captureTransition();
		if (index === undefined) select(id);
		else setCursor(index);
		setRelations(undefined);
		setHover(undefined);
		setInspection(
			inspection
				? { ...inspection, id }
				: {
						id,
						origin: camera.position(),
						initialId: id,
						previousHistory: history,
						previousCursor: cursor,
						direction: "both",
						depth: 1,
					},
		);
	}
	function dismiss() {
		if (!inspection) return;
		captureTransition();
		setInspection(undefined);
		setCursor(inspection.previousCursor);
		setHover(undefined);
		returnTo.current = inspection.initialId;
		setHistory(inspection.previousHistory);
		camera.jump(inspection.origin);
	}
	useLayoutEffect(() => {
		if (inspection && !inspected) dismiss();
		if (!inspection && returnTo.current) {
			links.current.get(returnTo.current)?.focus({ preventScroll: true });
			returnTo.current = undefined;
		}
	}, [inspection, inspected]);
	const ready = cards.filter((c) => c.state === "ready");
	const active = cards.filter((c) => c.state === "active").length;
	const mapped = layout.columns.length > 0;
	const noMilestone = group === "milestone" && layout.bands.find((band) => !band.key);
	const pending = useRef<string | undefined>(undefined);
	useEffect(() => {
		const link = pending.current && links.current.get(pending.current);
		if (!link) return;
		pending.current = undefined;
		link.focus({ preventScroll: true });
		link.scrollIntoView?.({ block: "nearest", inline: "nearest" });
	});
	function show(id: string, index?: number) {
		if (!byId.has(id)) return;
		if (inspection) return expand(id, index);
		if (!available.some((card) => card.id === id)) {
			setFolded(new Set());
			setClosed(new Set());
		}

		setInspection(undefined);
		pending.current = id;
		if (index === undefined) select(id);
		else setCursor(index);
		setRelations(undefined);
	}
	function resetView() {
		setClosed(new Set());
		setRelations(undefined);
		setInspection(undefined);
		camera.start();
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
								{ready.length > 1 && id === recommendedId && (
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
		return (
			<FlowTaskCard
				key={card.id}
				card={card}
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
				concealed={!!focus && (expandedId === card.id || !path.has(card.id))}
				mapped={layout.positions.has(card.id)}
				detailed={zoom >= 1.2}
				selected={selected === card}
				onPath={path.has(card.id)}
				completed={done}
				expanded={!folded.has(card.id)}
				indicators={indicators(card.task)}
				onHover={setHover}
				onInspect={inspect}
				onSelect={() => expand(card.id)}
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
					style={{ visibility: focus && !items.some((c) => path.has(c.id)) ? "hidden" : undefined }}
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
		const rows = group === "none" ? 0 : group === "milestone" ? Number(!!noMilestone) : layout.bands.length;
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
	const groups: [string, string][] = [
		["none", t("common.none")],
		["milestone", t("common.milestone")],
		["assignee", t("common.assignee")],
		["label", t("common.labels")],
		["priority", t("common.priority")],
		["parent", t("common.parent")],
	];
	const candidates = (focus ? records : available).filter((card) => card.state === "ready");
	const nextReady = candidates.length
		? candidates[(candidates.findIndex((card) => card === selected) + 1) % candidates.length]
		: undefined;
	const previous = history.findLastIndex((id, i) => i < cursor && byId.has(id));
	const next = history.findIndex((id, i) => i > cursor && byId.has(id));
	function travel(index: number) {
		const id = history[index];
		if (id) show(id, index);
	}

	const counts = [
		{
			key: "done",
			color: statusColors.done,
			value: done === "hide" ? 0 : completed.length,
			label: t("stats.completed"),
		},
		{ key: "ready", color: statusColors.ready, value: ready.length, label: t("tasks.ready") },
		{ key: "active", color: statusColors.active, value: active, label: t("stats.inProgress") },
		{
			key: "waiting",
			color: statusColors.waiting,
			value: cards.length - ready.length - active,
			label: t("flow.waiting"),
		},
	].filter(({ value }) => value > 0);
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
	const screenLabel = t(fullscreen ? "flow.exitFullscreen" : "flow.fullscreen");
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
				else if (inspection) dismiss();
				else if (fullscreen) setFullscreen(false);
				else return;
				event.stopPropagation();
			}}
		>
			<div
				data-focused={!!focus}
				className="flow-actions panel-gutter flex items-center gap-2 border-b border-line py-1.5"
			>
				<div className="flow-choices flex min-w-0 items-center gap-1">
					{previous >= 0 && mapped && (
						<Button
							size="sm"
							variant="quiet"
							aria-label={t("common.back")}
							title={t("common.back")}
							onClick={() => travel(previous)}
						>
							←
						</Button>
					)}
					{next >= 0 && mapped && (
						<Button
							size="sm"
							variant="quiet"
							aria-label={t("common.next")}
							title={t("common.next")}
							onClick={() => travel(next)}
						>
							→
						</Button>
					)}
					{focus ? (
						<>
							<Button size="sm" title={t("common.close") + " (Esc)"} onClick={dismiss}>
								<span className="truncate">{focus.id} ×</span>
							</Button>
							<SelectPopover
								label={t("flow.direction")}
								title={t("flow.direction")}
								value={focus.direction}
								showCaret
								choices={[
									{ value: "both", label: t("common.all") },
									{ value: "up", label: t("common.dependencies") },
									{ value: "down", label: t("taskDetails.dependents") },
								]}
								onChange={(direction) => setInspection({ ...focus, direction })}
							/>
							<SelectPopover
								label={t("flow.depth")}
								title={t("flow.depth")}
								value={String(focus.depth)}
								showCaret
								choices={[1, 2, 3, Infinity].map((n) => ({
									value: String(n),
									label: n === Infinity ? t("common.all") : String(n),
								}))}
								onChange={(depth) => setInspection({ ...focus, depth: Number(depth) })}
							>
								<span>
									<span className="flow-depth-label">{t("flow.depth")} </span>
									{focus.depth === Infinity ? t("common.all") : focus.depth}
								</span>
							</SelectPopover>
						</>
					) : (
						<SelectPopover
							label={t("flow.group")}
							showCaret
							title={t("flow.group") + " · " + groups.find(([key]) => key === group)?.[1]}
							value={group}
							choices={groups.map(([value, label]) => ({ value, label }))}
							onChange={(value) => {
								setGroup(value);
								resetView();
							}}
						>
							<span className="flow-filter-name">{t("flow.group")}</span>
							<span className="truncate text-ink-3">{groups.find(([key]) => key === group)?.[1]}</span>
						</SelectPopover>
					)}
				</div>

				{(mapped || completed.length > 0 || viewActions.length > 0) && (
					<FlowActions actions={viewActions}>
						{(layout.links.length > 0 || scene) && (
							<div className="mb-1 border-b border-line p-1" role="group" aria-label={t("flow.lineColor")}>
								<div className="px-1.5 py-1 text-xs text-ink-2">{t("flow.lineColor")}</div>
								{choices.map((mode) => (
									<button
										key={mode}
										type="button"
										className="focus-ring flex w-full items-center justify-between rounded-control px-1.5 py-1 text-[13px] hover:bg-hover"
										aria-label={t(`flow.lines.${mode}`)}
										aria-pressed={mode === lineMode}
										onClick={() => (scene ? setFocusMode(mode) : setOverviewMode(mode))}
									>
										{t(`flow.lines.${mode}`)}
										{mode === lineMode && <span aria-hidden>✓</span>}
									</button>
								))}
							</div>
						)}
						{completed.length > 0 && (
							<div className="mb-1 border-b border-line p-2">
								<div className="mb-1 text-xs text-ink-2">{t("stats.completed")}</div>
								<div className="flex gap-1" role="group" aria-label={t("stats.completed")}>
									{(["hide", "show", "dim"] as const).map((value) => (
										<Button
											key={value}
											size="sm"
											className="flex-1"
											variant="quiet"
											active={value === done}
											aria-pressed={value === done}
											onClick={() => {
												setDone(value);
												resetView();
											}}
										>
											{t(`flow.${value}`)}
										</Button>
									))}
								</div>
							</div>
						)}
						{mapped && (
							<button
								type="button"
								className="focus-ring flex w-full items-center justify-between rounded-control px-2.5 py-1.5 text-[13px] hover:bg-hover"
								aria-pressed={mini}
								onClick={() => setMini(!mini)}
							>
								{t("flow.map")}
								{mini && <span aria-hidden>✓</span>}
							</button>
						)}
					</FlowActions>
				)}
				{!focus && counts.length > 0 && (
					<div className="flow-counts" aria-live="polite">
						<div
							className="mb-1.5 flex items-center justify-between gap-2 text-xs leading-none text-ink-2"
							aria-hidden="true"
						>
							{counts.map(({ key, value, label, color }) => (
								<span key={key} className="inline-flex items-center gap-1.5" title={label + " " + value}>
									<span className="size-2 shrink-0 rounded-[2px]" style={{ backgroundColor: color }} />
									<span className="flow-count-name">{label}</span>
									<span className="font-mono font-medium text-ink">{value}</span>
								</span>
							))}
						</div>
						<StackedBar segments={counts} heightClass="h-1.5" />
					</div>
				)}
				<div className="relative flex shrink-0 items-center gap-1">
					{actions.length > 0 && (
						<ActionsMenu
							label={t("common.moreActions")}
							actions={actions}
							menuClassName="absolute right-0 top-full mt-1 w-52 max-h-64"
						/>
					)}
					<IconButton label={screenLabel} title={screenLabel} onClick={() => setFullscreen(!fullscreen)}>
						{fullscreen ? <CloseIcon /> : <ExpandIcon />}
					</IconButton>
				</div>
			</div>
			<div className="flow-stage">
				<div className="flow-scroll" tabIndex={inspected || fullscreen ? -1 : undefined} ref={viewport} {...camera.pan}>
					{mapped && (
						<FlowMap
							legend={legend}
							entry={entry}
							pin={returnTo.current ?? pending.current ?? selected?.id}
							layout={layout}
							showProgress={done !== "hide"}
							group={scene ? "none" : group}
							scene={scene}
							milestones={milestones}
							zoom={zoom}
							path={path}

							obstacle={expandedId && obstacle?.id === expandedId ? obstacle : undefined}
							tracing={!!hover || selected?.id === current}
							toggle={(key) => setClosed(toggle(closed, key))}
							renderCard={renderCard}
							inspect={(links, event) =>
								inspect(
									t("common.dependencies"),
									links.flatMap((link) => [link.from, link.to]),
									event,
								)
							}
						/>
					)}
					{!compact && section(t(mapped ? "flow.independent" : "flow.now"), layout.independent)}
					{section(t("flow.unresolved"), layout.stalled)}
					{!records.length && (
						<p className="panel-gutter py-6 text-sm text-ink-2">
							{t(visibleTasks.length ? "flow.empty" : "tasks.noTasksMatch")}
						</p>
					)}
					{inspected?.task && (
						<FlowInspection
							key={inspected.id}
							task={inspected.task}
							onBounds={setObstacle}
							zoom={zoom}
							project={project}
							target={() => links.current.get(inspected.id)}
							state={inspected.state}
							milestone={milestones.find((m) => m.id === inspected.task?.milestone)?.title ?? inspected.task.milestone}
							parents={graph.parents.get(inspected.id)}
							dependents={graph.dependents.get(inspected.id)}
							dateFormat={dateFormat}
							hasSubtasks={direct.size > 0}
							onInspect={inspect}
							onSelect={show}
							dismiss={dismiss}
						/>
					)}
				</div>
				{legend.entries.size > 0 && (
					<FlowLegend legend={legend} locked={locked} preview={setPreview} lock={lock} />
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
				{mini && mapped && (
					<FlowMinimap visible={focus ? path : undefined} viewport={viewport} layout={layout} zoom={zoom} />
				)}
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
									show(id);
								}}
							>
								{id} · {byId.get(id)?.task?.title ?? t("flow.ambiguous")}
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
