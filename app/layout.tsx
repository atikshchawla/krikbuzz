import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  icons: { apple: "/ball-192.png" },
  title: "Krikbuzz Live",
  description: "T20 match centre",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}

