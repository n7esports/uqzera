import React from "react";
import { WorkspaceSkeleton } from "../components/shell/WorkspaceSkeleton";

export default function Loading() {
  return <WorkspaceSkeleton label="Loading UQZERA" className="fixed inset-0 z-50" />;
}