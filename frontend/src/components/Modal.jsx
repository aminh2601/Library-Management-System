import React from "react";
import { X } from "lucide-react";

export function Modal({ open, title, onClose, children }) {
  const dialog = React.useRef(null);
  React.useLayoutEffect(() => {
    if (!open) return;
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      className="modal-backdrop"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 18 }}>{title}</h3>
          <button type="button" className="btn-ghost btn-sm" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
