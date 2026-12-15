import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Inter, Source_Serif_4 } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/Toast";
import { Snowfall } from "@/components/Snowfall";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const sourceSerif = Source_Serif_4({
  variable: "--font-serif",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "CORTEX 5+ — AI Workspace",
  description:
    "One intelligent workspace for conversations, research, documents, code, and creative ideas.",
  applicationName: "CORTEX 5+",
  icons: {
    icon: [
      { url: "/cortex-logo-sm.png?v=2", type: "image/png" },
      { url: "/favicon.ico?v=2", sizes: "any" },
    ],
    shortcut: [{ url: "/cortex-logo-sm.png?v=2", type: "image/png" }],
    apple: [{ url: "/cortex-logo-sm.png?v=2", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f2ec" },
    { media: "(prefers-color-scheme: dark)", color: "#08080a" },
  ],
};

// Applies the saved appearance before first paint (no flash). Default: 'midnight'.
const themeInit = `
(function(){
  try {
    var pref = localStorage.getItem('cortex-appearance') || 'midnight';
    var osDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    var dark = pref === 'midnight' || pref === 'dark' || (pref === 'system' && osDark);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('midnight', pref === 'midnight');
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function(e){
      var p = localStorage.getItem('cortex-appearance') || 'midnight';
      if (p === 'system') {
        document.documentElement.classList.toggle('dark', e.matches);
        document.documentElement.classList.remove('midnight');
      }
    });
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${inter.variable} ${sourceSerif.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full flex flex-col">
        <Script id="cortex-theme-init" strategy="beforeInteractive">
          {themeInit}
        </Script>
        <Snowfall />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
