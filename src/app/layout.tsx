import type { Metadata, Viewport } from "next";
import { AppProvider } from "@/components/AppProvider";
import { BottomNav } from "@/components/BottomNav";
import { PwaProvider } from "@/components/PwaProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hi!Town — Shop Local. Live Local.",
  description:
    "Discover Batu Pahat's favorite kopi, fresh bakes, local eats, and neighborhood shops on Hi!Town.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Hi!Town",
  },
};

export const viewport: Viewport = {
  themeColor: "#FF6500",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
        />
      </head>
      <body className="min-h-dvh bg-[#FFF7E8] text-[#202520] antialiased selection:bg-[#FFC400]/40">
        <AppProvider>
          <PwaProvider>
            <div className="mx-auto min-h-dvh w-full max-w-md md:max-w-2xl lg:max-w-4xl bg-[#FFF7E8] shadow-[0_0_40px_rgba(0,61,43,0.06)] relative flex flex-col">
              <main className="flex-1 pb-24">{children}</main>
              <BottomNav />
            </div>
          </PwaProvider>
        </AppProvider>
      </body>
    </html>
  );
}
