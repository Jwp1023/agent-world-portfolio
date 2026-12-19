import type { Metadata } from "next";
import Networking from "@/components/network/Networking";

export const metadata: Metadata = { title: "Networking · Agent World" };

export default function NetworkPage() {
  return <Networking />;
}
