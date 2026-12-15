import type { Metadata } from "next";
import { Cormorant_Garamond, Urbanist } from "next/font/google";
import { StorageDashboard } from "./storage-dashboard";
import "../studio-admin.css";

export const metadata: Metadata = {
  title: "Storage and usage",
  robots: { index: false, follow: false },
};
const ui = Urbanist({
  subsets: ["latin"],
  variable: "--admin-ui",
  display: "swap",
});
const display = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--admin-display",
  display: "swap",
});

export default function StoragePage() {
  return <StorageDashboard className={`${ui.variable} ${display.variable}`} />;
}
