import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

import { Toaster } from "react-hot-toast";
import AuthProvider from "@/components/AuthProvider";

export const dynamic = "force-dynamic";

const jakarta = localFont({
  src: "./fonts/plus-jakarta-sans-latin.woff2",
  weight: "400 800",
  variable: "--font-jakarta",
  display: "swap",
});

const ibmPlex = localFont({
  src: [
    { path: "./fonts/ibm-plex-sans-latin.woff2", weight: "400 700", style: "normal" },
    { path: "./fonts/ibm-plex-sans-latin-italic.woff2", weight: "400 700", style: "italic" },
  ],
  variable: "--font-ibm-plex",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  weight: "400 700",
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Administrasi Sekolah - SDN 2 Nangerang",
  description: "Sistem Informasi Administrasi Kelas & Supervisi SDN 2 Nangerang",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${jakarta.variable} ${ibmPlex.variable} ${jetbrainsMono.variable}`}
    >
      <body className="font-sans antialiased bg-[var(--surface-canvas)] text-[var(--ink-primary)]" suppressHydrationWarning={true}>
        <AuthProvider>
          {children}
          <Toaster
            position="bottom-right"
            toastOptions={{
              duration: 3800,
              style: {
                background: "#0f172a",
                color: "#f8fafc",
                fontSize: "13px",
                fontWeight: 500,
                borderRadius: "12px",
                padding: "10px 14px",
                boxShadow: "0 12px 32px rgba(15, 23, 42, 0.22)",
              },
              success: {
                iconTheme: { primary: "#14b8a6", secondary: "#0f172a" },
              },
              error: {
                iconTheme: { primary: "#fb7185", secondary: "#0f172a" },
              },
            }}
          />
        </AuthProvider>
      </body>
    </html>
  );
}
