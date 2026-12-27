import { useI18n } from "../contexts/I18nContext";
import type { layoutFocus } from "../lib/flow-focus";
import { CARD_HEIGHT, CARD_WIDTH } from "../lib/flow-routing";

export default function FlowFocusGuides({ scene }: { scene: ReturnType<typeof layoutFocus> }) {
	const { t } = useI18n();
	const { layout, centerX, middle, half, children, parent } = scene;
	const { childTop, childColumns, linked } = scene;
	const parentLink = parent && linked.has(parent);
	const childLink = children.some((id) => linked.has(id));
	const base = middle + half;
	const fork = childColumns.length > 1 || childLink ? scene.fork : childTop;
	const parentTop = parent && layout.positions.get(parent)?.y;
	const familyAxis = (combined: boolean) => combined
		? { left: centerX + 10, width: "max-content" }
		: { left: centerX - CARD_WIDTH / 2, width: CARD_WIDTH };
	const labelY = (base + fork) / 2;
	return (
		<>
			{layout.columns.map((column) => {
				if (!column.step) return null;
				const incoming = column.step < 0;
				const adjacent = Math.abs(column.step) === 1;
				const first = layout.positions.get(column.cards[0]?.id ?? "");
				if (!first) return null;
				// Keep the count nearest the port on both sides.
				const length = Math.min(140, (incoming ? layout.height - middle : middle) - 18);
				const axis = adjacent
					? {
							left: centerX + (incoming ? -1 : 1) * (scene.cardWidth / 2 + 11),
							top: middle + (incoming ? 1 : -1) * (16 + length / 2),
							width: length,
							transform: `translate(-50%, -50%) rotate(${incoming ? -90 : 90}deg)`,
							justifyContent: "flex-end",
						}
					: { left: column.x, width: column.width, top: first.y - 26 };
				return (
					<div
						key={column.step}
						data-direction={incoming ? "up" : "down"}
						className="flow-axis"
						style={{ ...axis, height: 18 }}
					>
						<div className="truncate">{incoming ? t("common.dependencies") : t("taskDetails.dependents")}</div>
						<span>{column.cards.length}</span>
					</div>
				);
			})}
			{typeof parentTop === "number" && (
				<>
					<div className="flow-axis" style={{ ...familyAxis(!!parentLink), top: middle - half - 25, height: 18 }}>
						{t("common.parent")}
					</div>
					{!parentLink && (
						<>
							<div className="flow-stem" style={{ left: centerX, top: parentTop + CARD_HEIGHT, height: 5 }} />
							<div className="flow-stem" style={{ left: centerX, top: middle - half - 5, height: 5 }} />
						</>
					)}
				</>
			)}
			{children.length > 0 && (
				<div className="flow-axis" style={{ ...familyAxis(childLink), top: labelY - 9, height: 18 }}>
					{t("taskDetails.subtasks")} <span>{children.length}</span>
				</div>
			)}
			{children.some((id) => !linked.has(id)) && childTop > base && (
				<svg className="flow-family-links" aria-hidden="true" width={layout.width} height={layout.height}>
					{!childLink && <path d={`M${centerX} ${base} V${labelY - 11} M${centerX} ${labelY + 11} V${fork}`} />}
					{childColumns.map((column) => {
						const x = column.x + column.width / 2;
						const bend = Math.sign(x - centerX) * 7;
						let d = "";
						if (!linked.has(column.cards[0]?.id ?? "")) {
							d = bend ? `M${centerX} ${fork} H${x - bend} Q${x} ${fork} ${x} ${fork + 7}` : `M${x} ${fork}`;
						}
						for (const card of column.cards) {
							const position = layout.positions.get(card.id);
							if (!position) continue;
							if (!linked.has(card.id)) d += ` V${position.y}`;
							d += ` M${x} ${position.y + CARD_HEIGHT}`;
						}
						return <path key={x} d={d} />;
					})}
				</svg>
			)}
		</>
	);
}
