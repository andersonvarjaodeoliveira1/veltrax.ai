"use client";

import { useRouter } from "next/navigation";

import { LookGallery } from "@/components/app/looks/look-gallery";
import { useLooks } from "@/components/app/looks/looks-frame";

export default function LooksGalleryPage() {
  const router = useRouter();
  const { items, galleryError, reloadGallery } = useLooks();
  return <LookGallery items={items} error={galleryError} onChanged={reloadGallery} onOpenFlow={() => router.push("/looks")} onOpenPosting={() => router.push("/looks/postagem")} />;
}
