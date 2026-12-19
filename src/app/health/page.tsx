import type { Metadata } from "next";
import Health from "@/components/health/Health";

export const metadata: Metadata = { title: "Health · Agent World" };

export default function HealthPage() {
  return <Health />;
}
