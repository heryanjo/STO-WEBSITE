import type { Metadata } from "next";
import { Cormorant_Garamond, Urbanist } from "next/font/google";

import { OpenHiggsfieldApp } from "@/openhiggsfield/openhiggsfield-app";

import "@/openhiggsfield/openhiggsfield.css";
import "@/openhiggsfield/blackowl/blackowl.css";

/* Urbanist carries the interface: a light geometric face that reads airy at
   display size and stays crisp at 12px in the controls. Cormorant is the
   brand's serif — the same classical cut as the B and O of the mark — and is
   used only where the brand speaks, never in a control. */
const ui = Urbanist({
  subsets: ["latin"],
  variable: "--font-ohf-inter",
  display: "swap",
});

const serif = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-bo-serif",
  display: "swap",
});

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default function BlackOwlStudioPage() {
  return <OpenHiggsfieldApp fontClassName={`${ui.variable} ${serif.variable}`} />;
}
