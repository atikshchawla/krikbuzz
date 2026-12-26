import type { Metadata } from "next";
import { themeScript } from "@/lib/theme";
import "./globals.css";

const title = "Krikbuzz Live";
const description = "Follow a simulated T20 cricket match with live scores, ball-by-ball commentary and scorecards.";
const image = {
  url: "/krikbuzz.png",
  alt: "Krikbuzz Live – T20 match centre. A red cricket ball above a floodlit stadium.",
  width: 1200,
  height: 630,
};

export const metadata: Metadata = {
  metadataBase: new URL("https://krikbuzz-48vx.onrender.com"),
  icons: { apple: "/ball-192.png" },
  title,
  description,
  openGraph: { type: "website", url: "./", siteName: title, title, description, images: [image] },
  twitter: { card: "summary_large_image", title, description, images: [image] },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
