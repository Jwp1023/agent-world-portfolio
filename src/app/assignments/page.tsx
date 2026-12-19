import type { Metadata } from "next";
import Assignments from "@/components/assignments/Assignments";

export const metadata: Metadata = { title: "Assignments · Agent World" };

export default function AssignmentsPage() {
  return <Assignments />;
}
