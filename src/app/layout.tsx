import type { Metadata, Viewport } from "next";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#00695c" },
    { media: "(prefers-color-scheme: dark)", color: "#101820" },
  ],
  viewportFit: "cover",
};

export const metadata: Metadata = {
  icons: { apple: "/diary-180.png", icon: "/diary-192.png" },
  title: "Health Diary — личный дневник",
  description: "Дневник самочувствия и наблюдений за здоровьем",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
