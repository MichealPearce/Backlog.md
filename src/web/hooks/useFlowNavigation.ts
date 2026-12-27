import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FlowCard, Focus } from "../lib/flow-graph";
import type { CameraPosition, useFlowCamera } from "./useFlowCamera";
import { useFlowTransition } from "./useFlowTransition";

export function useFlowNavigation(
	byId: Map<string, FlowCard>,
	camera: ReturnType<typeof useFlowCamera>,
	reveal: (id: string) => void,
	closeRelations: () => void,
	hidden: ReadonlySet<string>,
) {
	const [history, setHistory] = useState<{ ids: string[]; cursor: number }>({ ids: [], cursor: -1 });
	const { ids, cursor } = history;
	const selectedId = ids[cursor];
	const [hover, setHover] = useState<string>();
	const links = useRef(new Map<string, HTMLAnchorElement>());
	const [inspection, setInspection] = useState<
		Focus & {
			origin: CameraPosition;
			initialId: string;
			previousHistory: typeof history;
		}
	>();
	const captureTransition = useFlowTransition(camera.viewport, inspection?.id);
	const inspected = inspection && byId.get(inspection.id);
	const focus = inspected && inspection;
	const returnTo = useRef<string | undefined>(undefined);
	const pending = useRef<string | undefined>(undefined);

	function dismiss() {
		if (!inspection) return;
		captureTransition();
		setInspection(undefined);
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
		{ index, focus = !!inspection, returnId }: { index?: number; focus?: boolean; returnId?: string } = {},
	) {
		const card = byId.get(id);
		if (!card || (focus && !card.task)) return;
		if (focus && id !== inspection?.id) captureTransition();
		if (index !== undefined) setHistory({ ids, cursor: index });
		else if (id !== selectedId) setHistory({ ids: [...ids.slice(0, cursor + 1), id], cursor: cursor + 1 });
		closeRelations();
		if (focus) {
			setHover(undefined);
			setInspection(
				inspection
					? { ...inspection, id }
					: {
							id,
							origin: camera.position(),
							initialId: returnId ?? id,
							previousHistory: history,
							direction: "both",
							depth: 1,
						},
			);
			return;
		}
		reveal(id);
		pending.current = id;
	}
	function resetView() {
		closeRelations();
		setInspection(undefined);
		camera.jump({ zoom: 1, left: 0, top: 0 });
	}

	function updateFocus(change: Partial<Pick<Focus, "direction" | "depth">>) {
		if (focus) setInspection({ ...focus, ...change });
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
