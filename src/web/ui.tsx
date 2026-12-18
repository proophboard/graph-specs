import { memo, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Trash2, X } from "lucide-react";
import { TYPE_HUES, TYPE_SHADES } from "../shared/palette";
import { LucideByName, useIconNames } from "./icons";

/** Modal dialog on the native <dialog> element: focus trap, Escape and inert background come for free. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // click on the backdrop
      }}
    >
      <div className="dialog-inner">
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmDialog(props: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** Disables the confirm button, e.g. when deleting is not allowed. */
  blocked?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={props.title} onClose={props.onClose}>
      {props.children}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={props.onClose}>
          <X size={18} aria-hidden /> Cancel
        </button>
        <button
          type="button"
          className={`btn ${props.danger ? "danger" : "primary"}`}
          disabled={props.blocked || props.busy}
          onClick={props.onConfirm}
        >
          {props.danger ? <Trash2 size={18} aria-hidden /> : <Check size={18} aria-hidden />} {props.confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

/** Drop-down menu button. Closes on outside click and Escape. */
export function MenuButton({
  label,
  icon,
  children,
}: {
  label: string;
  icon: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        type="button"
        className="btn ghost icon"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
      </button>
      {open && (
        <div className="menu" role="menu">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({
  icon,
  label,
  checked,
  onSelect,
}: {
  icon?: ReactNode;
  label: string;
  checked?: boolean;
  onSelect: () => void;
}) {
  return (
    <button type="button" role="menuitemradio" aria-checked={checked} onClick={onSelect}>
      {icon}
      {label}
      {checked && <Check className="check" size={16} aria-hidden />}
    </button>
  );
}

/** Two-step palette picker: hue row → shade popover on click. */
export const ColorPicker = memo(function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const [openHue, setOpenHue] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const selectedHue = value.includes("-") ? value.slice(0, value.lastIndexOf("-")) : "";

  // Close popover on outside click or Escape.
  useEffect(() => {
    if (!openHue) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpenHue(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpenHue(null); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openHue]);

  return (
    <div className="color-picker" ref={wrap} role="group" aria-label="Color">
      {/* Hue row — shows selected shade for the active hue, 500 for all others */}
      <div className="swatches">
        {TYPE_HUES.map((hue) => {
          const isSelected = selectedHue === hue;
          const representative = isSelected ? value : `${hue}-500`;
          return (
            <button
              key={hue}
              type="button"
              className="swatch"
              style={{ "--sw": `var(--type-${representative})` } as React.CSSProperties}
              title={hue}
              aria-label={hue}
              aria-pressed={isSelected}
              aria-expanded={openHue === hue}
              onClick={() => setOpenHue((h) => h === hue ? null : hue)}
            />
          );
        })}
      </div>
      {/* Shade popover */}
      {openHue && (
        <div className="shade-popover" role="group" aria-label={`${openHue} shades`}>
          {TYPE_SHADES.map((shade) => {
            const token = `${openHue}-${shade}`;
            return (
              <button
                key={shade}
                type="button"
                className="swatch shade-swatch"
                style={{ "--sw": `var(--type-${token})` } as React.CSSProperties}
                title={token}
                aria-label={token}
                aria-pressed={value === token}
                onClick={() => { onChange(token); setOpenHue(null); }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
});

const ICON_LIMIT = 240;

/** Searchable icon grid. Shows the first matches only, so the DOM stays small. */
export function IconPicker({ value, onChange }: { value: string; onChange: (icon: string) => void }) {
  const names = useIconNames();
  const [query, setQuery] = useState("");
  const matches = (() => {
    if (!names) return [];
    const q = query.trim().toLowerCase().replace(/[\s-]+/g, "");
    return (q === "" ? names : names.filter((n) => n.toLowerCase().includes(q))).slice(0, ICON_LIMIT);
  })();
  return (
    <div className="field">
      <input
        className="input"
        type="search"
        placeholder="Search icons"
        aria-label="Search icons"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {matches.length === 0 ? (
        <p className="muted">No icon matches "{query}".</p>
      ) : (
        <div className="icon-grid" role="group" aria-label="Icon">
          {matches.map((name) => (
            <button
              key={name}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={value === name}
              onClick={() => onChange(name)}
            >
              <LucideByName name={name} size={18} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
