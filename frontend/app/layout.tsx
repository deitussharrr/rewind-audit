import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RewindAudit — Evidence before assumptions",
  description: "Replayable code audits that make spec drift visible.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body>{children}</body>
    </html>
  );
}
