"use client";

import React from "react";
import { motion } from "framer-motion";
import { routeContentVariants } from "../lib/motion";

export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      variants={routeContentVariants}
      initial="initial"
      animate="animate"
      className="h-full w-full"
    >
      {children}
    </motion.div>
  );
}
