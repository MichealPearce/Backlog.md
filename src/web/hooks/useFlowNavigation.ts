import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FlowCard, Focus } from "../lib/flow-graph";
import type { CameraPosition, useFlowCamera } from "./useFlowCamera";
import type { useFlowOptions } from "./useFlowOptions";
import { useFlowTransition } from "./useFlowTransition";

const emptyHistory = { ids: [] as string[], cursor: -1 };
const startPosition = { zoom: 1, left: 0, top: 0 };

export function useFlowNavigation(
	byId: Map<string, FlowCard>,
	camera: ReturnType<typeof useFlowCamera>,
	reveal: (id: string) => void,
	closeRelations: () => void,
	hidden: ReadonlySet<string>,
	{ focus: inspection, setFocus }: Pick<ReturnType<typeof useFlowOptions>, "focus" | "setFocus">,
) {
	const focus = inspection && byId.get(inspection.id)?.task ? inspection : undefined;
	const inspected = focus && byId.get(focus.id);
	const [history, setHistory] = useState(() => (focus ? { ids: [focus.id], cursor: 0 } : emptyHistory));
	const { ids, cursor } = history;
	const selectedId = ids[cursor];
	const [hover, setHover] = useState<string>();
	const links = useRef(new Map<string, HTMLAnchorElement>());
	const [overview, setOverview] = useState<{
		origin: CameraPosition;
		initialId: string;
		previousHistory: typeof history;
	}>();
	const captureTransition = useFlowTransition(camera.viewport, focus?.id);
	const returnTo = useRef<string | undefined>(undefined);
	const pending = useRef<string | undefined>(undefined);

	function dismiss() {
		if (!inspection) return;
		captureTransition();
		setFocus();
		setOverview(undefined);
		setHover(undefined);
		returnTo.current = overview?.initialId ?? inspection.id;
		setHistory(overview?.previousHistory ?? emptyHistory);
		camera.jump(overview?.origin ?? startPosition);
	}
	useLayoutEffect(() => {
		if (inspection && !focus && overview) dismiss();
		if (!inspection && returnTo.current) {
			links.current.get(returnTo.current)?.focus({ preventScroll: true });
			returnTo.current = undefined;
		}
	});
	useEffect(() => {
		const link = pending.current && links.current.get(pending.current);
		if (!link) return;
		pending.current = undefined;
		link.focus({ preventScroll: true });
		link.scrollIntoView?.({ block: "nearest", inline: "nearest" });
	});

	function show(
		id: string,
		{ index, focus: enterFocus = !!focus, returnId }: { index?: number; focus?: boolean; returnId?: string } = {},
	) {
		const card = byId.get(id);
		if (!card || (enterFocus && !card.task)) return;
		if (enterFocus && id !== focus?.id) captureTransition();
		if (index !== undefined) setHistory({ ids, cursor: index });
		else if (id !== selectedId) setHistory({ ids: [...ids.slice(0, cursor + 1), id], cursor: cursor + 1 });
		closeRelations();
		if (enterFocus) {
			setHover(undefined);
			if (!focus) {
				setOverview({ origin: camera.position(), initialId: returnId ?? id, previousHistory: history });
			}
			setFocus(focus ? { ...focus, id } : { id, direction: "both", depth: 1 });
			return;
		}
		reveal(id);
		pending.current = id;
	}
	function resetView(clearHistory = false) {
		closeRelations();
		setOverview(undefined);
		if (clearHistory) setHistory(emptyHistory);
		setHover(undefined);
		pending.current = undefined;
		returnTo.current = undefined;
		camera.jump(startPosition);
	}

	function updateFocus(change: Partial<Pick<Focus, "direction" | "depth">>) {
		if (focus) setFocus({ ...focus, ...change });
	}
	const canVisit = (id: string) => byId.has(id) && (!!focus || !hidden.has(id));
	const previous = ids.findLastIndex((id, i) => i < cursor && canVisit(id));
	const next = ids.findIndex((id, i) => i > cursor && canVisit(id));
	function visit(index: number) {
		const id = ids[index];
		return id ? () => show(id, { index }) : undefined;
	}
	return {
		selectedId,
		originZoom: focus ? (overview?.origin.zoom ?? 1) : undefined,
		inspected,
		links,
		hover,
		setHover,
		show,
		resetView,
		pin: returnTo.current ?? pending.current,
		controls: { focus, updateFocus, dismiss, previous: visit(previous), next: visit(next) },
	};
}
