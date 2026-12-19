import type { Metadata } from "next";
import Models from "@/components/models/Models";

export const metadata: Metadata = { title: "Model Builder · Agent World" };

export default function ModelsPage() {
  return <Models />;
}
