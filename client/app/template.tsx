"use client";

import React from "react";
import { motion } from "framer-motion";
import { routeContentVariants } from "../lib/motion";
import { useNavigationTransition } from "../components/shell/NavigationTransitionProvider";
import { useSettingsStore } from "../store/useSettingsStore";

export default function Template({ children }: { children: React.ReactNode }) {
  const { navDirection } = useNavigationTransition();
  const routeTransitionStyle = useSettingsStore((s) => s.routeTransitionStyle);

  if (routeTransitionStyle === "instant") {
    return <div className="h-full w-full min-h-0">{children}</div>;
  }

  return (
    <motion.div
      custom={navDirection}
      initial="initial"
      animate="animate"
      variants={routeContentVariants}
      className="h-full w-full min-h-0"
    >
      {children}
    </motion.div>
  );
}
