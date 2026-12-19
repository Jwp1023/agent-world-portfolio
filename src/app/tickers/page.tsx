import type { Metadata } from "next";
import Tickers from "@/components/tickers/Tickers";

export const metadata: Metadata = { title: "Ticker Lookup · Agent World" };

export default function TickersPage() {
  return <Tickers />;
}
