import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import LoginAlerts from "@/components/LoginAlerts";
import PausedWork from "@/components/PausedWork";
import ApprovalRequests from "@/components/ApprovalRequests";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Agent World · Operations Core",
  description: "A personal command center of Claude agents for school, work, and home.",
  // Home Screen app on iPhone (see "Use it on your iPhone" in docs/SETUP.md).
  appleWebApp: { capable: true, title: "Agent World", statusBarStyle: "black" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#040e1c",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        {children}
        <PausedWork />
        <LoginAlerts />
        <ApprovalRequests />
      </body>
    </html>
  );
}
