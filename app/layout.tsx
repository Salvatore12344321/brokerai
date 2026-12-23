import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import { vetrinaPubblica } from "@/lib/vetrina";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "BrokerAI",
  description:
    "Sito pubblico BrokerAI: registrazione, testo sul servizio e contatto con l'agente.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="it"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full" suppressHydrationWarning>
        {children}
        {vetrinaPubblica ? null : <Script src="/chiedi-polizza.js?v=5" strategy="afterInteractive" />}
      </body>
    </html>
  );
}
