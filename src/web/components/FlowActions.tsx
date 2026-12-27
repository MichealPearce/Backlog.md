import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import { type MenuAction } from "./ActionsMenu";
import { Button, ChevronDownIcon, POPOVER_ITEM, POPOVER_MENU, usePresence } from "./ui";

interface Props {
	children: ReactNode;
	actions: MenuAction[];
}

export default function FlowActions({ children, actions }: Props) {
	const { t } = useI18n();
	const [open, setOpen] = useState(false);
	const wrapper = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const id = useId();
	const panel = usePresence<HTMLDivElement>(open, 140);
	useEffect(() => {
		if (!open) return;
		const outside = (event: Event) => {
			if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
		};
		document.addEventListener("pointerdown", outside);
		document.addEventListener("focusin", outside);
		return () => {
			document.removeEventListener("pointerdown", outside);
			document.removeEventListener("focusin", outside);
		};
	}, [open]);
	function close() {
		setOpen(false);
		trigger.current?.focus();
	}
	return (
		<div
			className="flow-view relative shrink-0"
			ref={wrapper}
			onKeyDown={(event) => {
				if (open && event.key === "Escape") {
					event.stopPropagation();
					close();
				}
			}}
		>
			<Button ref={trigger} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
				{t("flow.view")} <ChevronDownIcon />
			</Button>
			{panel.isPresent && (
				<div
					ref={panel.ref}
					id={id}
					data-state={panel.state}
					className={`absolute top-full mt-1 w-56 max-h-[50dvh] ${POPOVER_MENU}`}
				>
					{children}
					{actions.map(({ label, onSelect }) => (
						<button
							key={label}
							type="button"
							className={`${POPOVER_ITEM} focus-ring`}
							onClick={() => {
								close();
								onSelect();
							}}
						>
							{label}
						</button>
					))}
				</div>
			)}
		</div>
	);
}
