import { useEffect, useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import type { FlowLegend as Legend } from "../lib/flow-colors";
import { ChevronDownIcon } from "./ui";

interface Props {
	legend: Legend;
	open: boolean;
	setOpen: (open: boolean) => void;
	locked?: string;
	preview: (key?: string) => void;
	lock: (key?: string) => void;
}

export default function FlowLegend({ legend, locked, preview, lock, open, setOpen }: Props) {
	const { t } = useI18n();
	const [search, setSearch] = useState("");
	const [limit, setLimit] = useState(40);
	useEffect(() => {
		setSearch("");
		setLimit(40);
	}, [legend.mode]);
	const selected = locked === undefined ? undefined : legend.entries.get(locked);
	const mode = t(`flow.lines.${legend.mode}`);
	const query = legend.entries.size <= 10 ? "" : search.trim().toLowerCase();
	const groups = open ? [...legend.entries.values()] : [];
	const entries = query ? groups.filter((entry) => entry.label.toLowerCase().includes(query)) : groups;
	return (
		<aside className="flow-legend" aria-label={t("flow.legend")} data-open={open}>
			<div className="flex items-center">
				<button
					type="button"
					className="focus-ring flex min-w-0 flex-1 items-center gap-2 rounded-control px-2 py-1 hover:bg-hover"
					aria-expanded={open}
					aria-label={t("flow.legend") + " · " + mode}
					onClick={() => {
						setOpen(!open);
						preview();
					}}
				>
					{selected ? (
						<span className="flow-swatch" style={{ background: selected.color }} />
					) : (
						<span className="flex gap-0.5" aria-hidden>
							{[...legend.entries.values()].slice(0, 4).map((entry) => (
								<span key={entry.key} className="h-3 w-1 rounded-sm" style={{ background: entry.color }} />
							))}
						</span>
					)}
					<span className="truncate">{open ? mode : (selected?.label ?? t("flow.legend"))}</span>
					<ChevronDownIcon />
				</button>
				{selected && (
					<button type="button" className="focus-ring px-2 py-1 text-accent-text hover:bg-hover" onClick={() => lock()}>
						{t("board.clearSelection")}
					</button>
				)}
			</div>
			{open && (
				<>
					{legend.entries.size > 10 && (
						<input
							className="m-1 rounded-control border border-line bg-surface px-2 py-1"
							type="search"
							aria-label={t("search.title")}
							placeholder={t("search.title")}
							value={search}
							onChange={(event) => {
								setSearch(event.target.value);
								setLimit(40);
								preview();
							}}
						/>
					)}
					<div className="min-h-0 overflow-y-auto overscroll-contain" key={query} onMouseLeave={() => preview()}>
						{entries.slice(0, limit).map((entry) => (
							<button
								key={entry.key}
								type="button"
								title={entry.label}
								className="flow-legend-entry focus-ring"
								aria-pressed={entry === selected}
								onMouseEnter={() => preview(entry.key)}
								onFocus={(event) => {
									if (event.currentTarget.matches(":focus-visible")) preview(entry.key);
								}}
								onBlur={() => preview()}
								onClick={() => lock(entry === selected ? undefined : entry.key)}
							>
								<span className="flow-swatch" style={{ background: entry.color }} />
								<span className="truncate">{entry.label}</span>
								<span className="ml-auto font-mono text-ink-2">{entry.count}</span>
							</button>
						))}
						{!entries.length && <div className="p-2 text-ink-2">{t("search.noResults")}</div>}
						{entries.length > limit && (
							<button
								type="button"
								className="flow-legend-entry focus-ring"
								onMouseEnter={() => preview()}
								onClick={() => setLimit(limit + 40)}
							>
								{t("stats.more")}
							</button>
						)}
					</div>
				</>
			)}
		</aside>
	);
}
