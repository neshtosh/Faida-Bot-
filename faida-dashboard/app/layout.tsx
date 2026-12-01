import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Faida Dashboard",
  description:
    "Faida's admin dashboard and the workspace organisations use to run their programmes.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
