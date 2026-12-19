import type { Metadata } from "next";
import Pitch from "@/components/pitch/Pitch";

export const metadata: Metadata = { title: "Pitch Thinker · Agent World" };

export default function PitchPage() {
  return <Pitch />;
}
