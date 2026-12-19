import type { Metadata } from "next";
import EmailHelper from "@/components/email/EmailHelper";

export const metadata: Metadata = { title: "Email Helper · Agent World" };

export default function EmailPage() {
  return <EmailHelper />;
}
