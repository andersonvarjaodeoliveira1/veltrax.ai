"use client";

import { useLooks } from "@/components/app/looks/looks-frame";
import { PromptGallery } from "@/components/app/looks/prompt-gallery";

export default function LooksPromptsPage() {
  const { poses, togglePose } = useLooks();
  return <PromptGallery selected={poses} onToggle={togglePose} />;
}
