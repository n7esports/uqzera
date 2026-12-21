"use client";

import React, { useCallback, useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

interface ContextMenuProps {
  items: { label: string; onClick: () => void }[];
  children: React.ReactNode;
}

function ContextMenuComponent({ items, children }: ContextMenuProps) {
  const [visible, setVisible] = useState(false);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setPos({ x: e.clientX, y: e.clientY });
    setVisible(true);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const close = () => setVisible(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setVisible(false);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [visible]);

  return (
    <div onContextMenu={handleContextMenu}>
      {children}
      <AnimatePresence>
        {visible && (
          <motion.div
            data-menu-surface="true"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            style={{ top: pos.y, left: pos.x }}
            className="fixed z-[9999] w-48 rounded-lg border border-[var(--border)] bg-[var(--surface)] py-1 shadow-[var(--shadow-menu)] text-[var(--text-primary)]"
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  item.onClick();
                  setVisible(false);
                }}
                className="w-full px-4 py-2 text-left text-sm text-[var(--text-primary)] transition-colors hover:bg-[var(--hover)]"
              >
                {item.label}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const ContextMenu = React.memo(ContextMenuComponent);
ContextMenu.displayName = "ContextMenu";

export default ContextMenu;
