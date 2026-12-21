"use client";

import { useLooks } from "@/components/app/looks/looks-frame";
import { Showcase } from "@/components/app/looks/showcase";

export default function LooksShowcasePage() {
  const { products, limit, influencers, reloadProducts, pickForFlow } = useLooks();
  return <Showcase products={products} limit={limit} influencers={influencers} onChanged={reloadProducts} onUse={pickForFlow} />;
}
