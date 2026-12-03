import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter, Poppins } from "next/font/google";
import "./globals.css";
import { MotionProvider } from "@/components/motion/MotionProvider";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

/* KPI figures and display numbers. */
const display = Poppins({
  variable: "--font-display-face",
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
});

/* VINs, ledger references and charge codes. */
const mono = Geist_Mono({
  variable: "--font-mono-face",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Autohub Continuity",
    template: "%s · Autohub Continuity",
  },
  description: "Autohub continuity operations — book-to-deliver orchestration prototype.",
};

export const viewport: Viewport = {
  themeColor: "#e5271a",
  width: "device-width",
  initialScale: 1,
  // Lets sheets and bars pad for the iPhone home indicator via env(safe-area-inset-*).
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-NZ" className={`${inter.variable} ${display.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <MotionProvider>{children}</MotionProvider>
      </body>
    </html>
  );
}
