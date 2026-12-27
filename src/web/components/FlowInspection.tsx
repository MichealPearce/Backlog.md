import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Task } from "../../types";
import { BrowserAccessProvider, useBrowserAccess } from "../contexts/BrowserAccessContext";
import { useI18n } from "../contexts/I18nContext";
import { CARD_HEIGHT, CARD_WIDTH, type ExpandedCard } from "../lib/flow-routing";
import TaskTags from "./TaskTags";
import OpenQuestionsMark from "./OpenQuestionsMark";
import StoredDate from "./StoredDate";
import TaskLink from "./TaskLink";
import { Button } from "./ui";

interface Props {
	task: Task;
	project?: string;
	state: string;
	zoom: number;
	milestone?: string;
	target: () => HTMLElement | undefined;
	onBounds: React.Dispatch<React.SetStateAction<ExpandedCard | undefined>>;
	parents?: Set<string>;
	dependents?: Set<string>;
	dateFormat?: string;
	hasSubtasks: boolean;
	onInspect: (label: string, ids: Iterable<string>, event: React.MouseEvent) => void;
	onSelect: (id: string) => void;
	dismiss: () => void;
}

export default function FlowInspection(props: Props) {
	const card = <Details {...props} />;
	return props.project ? <BrowserAccessProvider projectId={props.project}>{card}</BrowserAccessProvider> : card;
}

function Details({
	task,
	project,
	state,
	zoom,
	milestone,
	target,
	onBounds,
	parents,
	dependents,
	dateFormat,
	hasSubtasks,
	onInspect,
	onSelect,
	dismiss,
}: Props) {
	const { t } = useI18n();
	const { apiClient } = useBrowserAccess();
	const panel = useRef<HTMLElement>(null);
	const [record, setRecord] = useState<Task | null>();
	useEffect(() => {
		if (!task.rowSummary) return;
		let active = true;
		apiClient.fetchTask(task.id).then(
			(result) => {
				if (active) setRecord(result);
			},
			() => {
				if (active) setRecord(null);
			},
		);
		return () => {
			active = false;
		};
	}, [apiClient, task.id, task.rowSummary]);
	const body = task.rowSummary ? record : task;
	const criteria = body?.acceptanceCriteriaItems ?? [];
	useLayoutEffect(() => {
		const box = panel.current;
		const link = target();
		if (!box || !link) return;
		if (!box.offsetWidth && (box.contains(document.activeElement) || document.activeElement === document.body)) {
			link.focus({ preventScroll: true });
		} else if (box.offsetWidth && (document.activeElement === link || document.activeElement === document.body)) {
			box.focus({ preventScroll: true });
		}
	});
	// Keep the detail card in the scrollable canvas. Its position is relative to
	// the compact slot, so panning needs no scroll handler or route recalculation.
	useLayoutEffect(() => {
		const box = panel.current;
		const link = target();
		const view = link?.closest<HTMLElement>(".flow-scroll");
		if (!box || !view || !link || !box.offsetWidth) return;
		const place = () => {
			const rect = link.getBoundingClientRect();
			const bounds = view.getBoundingClientRect();
			const header = view.querySelector(".flow-head")?.clientHeight ?? 0;
			const x = rect.left - bounds.left + view.scrollLeft;
			const y = rect.top - bounds.top + view.scrollTop;
			// At the default inspection zoom the detail contents render at their native size.
			const scale = zoom / 1.5;
			box.style.zoom = String(scale);
			box.style.width = Math.min(hasSubtasks ? 378 : 345, Math.max(240, view.clientWidth - 28)) + "px";
			box.style.maxHeight = Math.max(180, Math.min(540, view.clientHeight - header - 16)) + "px";
			const width = box.offsetWidth / 1.5;
			const height = box.offsetHeight / 1.5;
			const left = Math.max((CARD_WIDTH - width) / 2, 12 - x / zoom);
			const top = Math.max((CARD_HEIGHT - height) / 2, 6 - (y - header) / zoom);
			const portY = CARD_HEIGHT / 2 - top;
			box.style.setProperty("--port-y", portY * 1.5 + "px");
			box.style.left = (x + left * zoom) / scale + "px";
			box.style.top = (y + top * zoom) / scale + "px";
			if (!link.closest(".flow-node")) return;
			onBounds((previous) =>
				previous?.id === task.id &&
				previous.left === left &&
				previous.top === top &&
				previous.width === width &&
				previous.height === height
					? previous
					: { id: task.id, left, top, width, height, portY },
			);
		};
		place();
		const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : undefined;
		observer?.observe(view);
		observer?.observe(box);
		return () => observer?.disconnect();
	});
	function port(side: "left" | "right", label: string, ids?: Set<string>) {
		if (!ids?.size) return null;
		return (
			<button
				type="button"
				className="flow-port focus-ring"
				data-side={side}
				title={label}
				aria-label={label + " · " + task.id}
				onClick={(event) => {
					const [first] = ids;
					if (ids.size === 1 && first) onSelect(first);
					else onInspect(label, ids, event);
				}}
			>
				{ids.size}
			</button>
		);
	}
	return (
		<article
			data-flow-id={task.id}
			ref={panel}
			tabIndex={-1}
			aria-label={task.title}
			className="flow-inspection"
			aria-current="true"
		>
			{port("left", t("common.dependencies"), parents)}
			{port("right", t("taskDetails.dependents"), dependents)}
			<header className="flex items-center gap-2 px-4 pt-3 pb-2 text-xs text-ink-2">
				<i className="flow-dot" data-status={state} />
				<span className="font-mono font-semibold text-accent-strong">{task.id}</span>
				<span className="mr-auto truncate">{task.status}</span>
				<TaskLink
					task={task}
					overviewProject={project}
					title={t("taskDetails.openSidePanel")}
					className="focus-ring text-accent-strong font-medium"
				>
					{t("overview.open")}
				</TaskLink>
				<Button size="sm" variant="quiet" aria-label={t("common.close")} onClick={dismiss}>
					×
				</Button>
			</header>
			<div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 text-[13px] leading-5">
				<h3 className="text-base font-semibold">{task.title}</h3>
				<p className="text-xs text-ink-2 mt-1">
					{[task.priority, ...task.assignee, milestone].filter(Boolean).join(" · ")}
				</p>
				{body === undefined && <p>{t("common.loading")}</p>}
				{body === null && <p>{t("app.taskOpenFailed", { taskId: task.id })}</p>}
				{body?.description && <p className="mt-3 whitespace-pre-wrap">{body.description}</p>}
				{criteria.length > 0 && (
					<>
						<h4 className="mt-4 mb-1 flex justify-between text-xs font-medium text-ink-2">
							{t("taskDetails.acceptanceCriteria")}
							<span>
								{criteria.filter((c) => c.checked).length}/{criteria.length}
							</span>
						</h4>
						<ul>
							{criteria.map((item) => (
								<li key={item.index} className="flex items-start gap-2 py-0.5">
									<input type="checkbox" checked={item.checked} readOnly disabled className="mt-1" />
									{item.text}
								</li>
							))}
						</ul>
					</>
				)}
				<div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line-soft pt-3 text-xs text-ink-2 empty:hidden">
					<TaskTags task={task} />
					<OpenQuestionsMark task={body ?? task} />
					{task.dueDate && (
						<span className="w-full">
							{t("common.duePrefix")} <StoredDate value={task.dueDate} dateFormat={dateFormat} />
						</span>
					)}
				</div>
			</div>
		</article>
	);
}
