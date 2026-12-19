import type { Metadata } from "next";
import Markets from "@/components/markets/Markets";

export const metadata: Metadata = { title: "Market Watch · Agent World" };

export default function MarketsPage() {
  return <Markets />;
}
