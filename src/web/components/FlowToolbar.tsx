import { useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import type { useFlowNavigation } from "../hooks/useFlowNavigation";
import { type flowStatusSegments, lineModes, type LineMode } from "../lib/flow-colors";
import { dependencyScopes, type DependencyScope } from "../lib/flow-graph";
import type { FlowLayout } from "../lib/flow-layout";
import ActionsMenu, { type MenuAction } from "./ActionsMenu";
import { StackedBar } from "./charts/StackedBar";
import FlowActions from "./FlowActions";
import { Button, SegmentedControl, SelectPopover, IconButton, ExpandIcon, CloseIcon } from "./ui";

interface Options {
	group: string;
	scope: DependencyScope;
	done: string;
	mini: boolean;
	fullscreen: boolean;
	overviewMode: LineMode;
	focusMode: LineMode;
}

export function useFlowOptions() {
	const [options, setOptions] = useState<Options>({
		group: "none",
		scope: "filtered",
		done: "dim",
		mini: false,
		fullscreen: false,
		overviewMode: "default",
		focusMode: "relationship",
	});
	function update(change: Partial<Options>) {
		setOptions((current) => ({ ...current, ...change }));
	}
	return { ...options, update };
}

interface Props {
	options: ReturnType<typeof useFlowOptions>;
	navigation: ReturnType<typeof useFlowNavigation>["controls"];
	layout: FlowLayout;
	counts: ReturnType<typeof flowStatusSegments>;
	hasCompleted: boolean;
	hasExternal: boolean;
	actions: MenuAction[];
	viewActions: MenuAction[];
	resetView: () => void;
}

export default function FlowToolbar({
	options,
	navigation,
	layout,
	counts,
	hasCompleted,
	hasExternal,
	actions,
	viewActions,
	resetView,
}: Props) {
	const { t } = useI18n();
	const { focus, updateFocus, dismiss, previous, next } = navigation;
	const { fullscreen, group, done, mini, update } = options;
	const lineMode = focus ? options.focusMode : options.overviewMode;
	const setLineMode = (mode: LineMode) => update(focus ? { focusMode: mode } : { overviewMode: mode });
	const choices: readonly LineMode[] = focus ? ["relationship", ...lineModes] : lineModes;
	const mapped = layout.columns.length > 0;
	const groups: [string, string][] = [
		["none", t("common.none")],
		["milestone", t("common.milestone")],
		["assignee", t("common.assignee")],
		["label", t("common.labels")],
		["priority", t("common.priority")],
		["parent", t("common.parent")],
	];
	const groupLabel = groups.find(([key]) => key === group)?.[1];
	function historyButton(visit: (() => void) | undefined, label: string, arrow: string) {
		if (!mapped || !visit) return null;
		return (
			<Button size="sm" variant="quiet" aria-label={label} title={label} onClick={visit}>
				{arrow}
			</Button>
		);
	}
	function viewOption(label: string, pressed: boolean, onClick: () => void, mode?: LineMode | DependencyScope) {
		const padding = mode ? "px-1.5 py-1" : "px-2.5 py-1.5";
		return (
			<button
				key={mode}
				type="button"
				className={`focus-ring flex w-full items-center justify-between rounded-control text-[13px] hover:bg-hover ${padding}`}
				aria-label={label}
				aria-pressed={pressed}
				onClick={onClick}
			>
				{label}
				{pressed && <span aria-hidden>✓</span>}
			</button>
		);
	}
	function changeScope(scope: DependencyScope) {
		if (scope === options.scope) return;
		update({ scope });
		resetView();
	}
	const screenLabel = t(fullscreen ? "flow.exitFullscreen" : "flow.fullscreen");
	return (
		<div
			data-focused={!!focus}
			className="flow-actions panel-gutter flex items-center gap-2 border-b border-line py-1.5"
		>
			<div className="flow-choices flex min-w-0 items-center gap-1">
				{historyButton(previous, t("common.back"), "←")}
				{historyButton(next, t("common.next"), "→")}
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
							onChange={(direction) => updateFocus({ direction })}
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
							onChange={(depth) => updateFocus({ depth: Number(depth) })}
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
						title={t("flow.group") + " · " + groupLabel}
						value={group}
						choices={groups.map(([value, label]) => ({ value, label }))}
						onChange={(value) => {
							update({ group: value });
							resetView();
						}}
					>
						<span className="flow-filter-name">{t("flow.group")}</span>
						<span className="truncate text-ink-3">{groupLabel}</span>
					</SelectPopover>
				)}
			</div>

			{(mapped || hasExternal || hasCompleted || viewActions.length > 0) && (
				<FlowActions actions={viewActions}>
					{hasExternal && !focus && (
						<div className="mb-1 border-b border-line p-1" role="group" aria-label={t("flow.scope")}>
							<div className="px-1.5 py-1 text-xs text-ink-2">{t("flow.scope")}</div>
							{dependencyScopes.map((scope) =>
								viewOption(t(`flow.scope.${scope}`), scope === options.scope, () => changeScope(scope), scope),
							)}
						</div>
					)}
					{(layout.links.length > 0 || focus) && (
						<div className="mb-1 border-b border-line p-1" role="group" aria-label={t("flow.lineColor")}>
							<div className="px-1.5 py-1 text-xs text-ink-2">{t("flow.lineColor")}</div>
							{choices.map((mode) =>
								viewOption(t(`flow.lines.${mode}`), mode === lineMode, () => setLineMode(mode), mode),
							)}
						</div>
					)}
					{hasCompleted && (
						<div className="mb-1 border-b border-line p-2">
							<div className="mb-1 text-xs text-ink-2">{t("stats.completed")}</div>
							<SegmentedControl
								size="sm"
								label={t("stats.completed")}
								value={done}
								options={(["hide", "show", "dim"] as const).map((value) => ({ value, label: t(`flow.${value}`) }))}
								onChange={(value) => {
									update({ done: value });
									resetView();
								}}
							/>
						</div>
					)}
					{mapped && viewOption(t("flow.map"), mini, () => update({ mini: !mini }))}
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
				<IconButton label={screenLabel} title={screenLabel} onClick={() => update({ fullscreen: !fullscreen })}>
					{fullscreen ? <CloseIcon /> : <ExpandIcon />}
				</IconButton>
			</div>
		</div>
	);
}
