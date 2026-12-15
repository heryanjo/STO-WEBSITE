import type { Metadata } from "next";
import { Cormorant_Garamond, Urbanist } from "next/font/google";
import { AdminDashboard } from "./studio-admin";
import "./studio-admin.css";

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

export const metadata: Metadata = {
  title: "Admin · Black Owl AI Studio",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminDashboard className={`${ui.variable} ${display.variable}`} />;
}
