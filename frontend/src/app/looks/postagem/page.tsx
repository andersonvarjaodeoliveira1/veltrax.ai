"use client";

import { useRouter } from "next/navigation";

import { PostFlows } from "@/components/app/looks/post-flows";
import { useLooks } from "@/components/app/looks/looks-frame";

export default function LooksPostingPage() {
  const router = useRouter();
  const { items, reloadGallery, setFocus } = useLooks();
  return <PostFlows items={items} onGalleryChanged={reloadGallery} onOpenGallery={() => router.push("/looks/galeria")} onFocus={setFocus} />;
}
