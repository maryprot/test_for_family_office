import type { Metadata } from "next";
import "./globals.css";
import { SITE_TITLE } from "./site-title";

export const metadata: Metadata = {
  title: SITE_TITLE,
  description:
    "15 кейсов для международного family office — ответы, аналитические рамки и review notes.",
  metadataBase: new URL("https://investment-casebook.sacredreed1024.chatgpt.site"),
  openGraph: {
    title: SITE_TITLE,
    description: "15 кейсов для международного family office",
    images: [{ url: "/og-maria.png", alt: SITE_TITLE }],
  },
  twitter: { card: "summary_large_image", title: SITE_TITLE, images: ["/og-maria.png"] },
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
