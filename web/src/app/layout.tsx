import type { Metadata } from "next";
import { IBM_Plex_Mono, Instrument_Serif, Schibsted_Grotesk } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const sans = Schibsted_Grotesk({ variable: "--font-schibsted", subsets: ["latin"] });
const mono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500", "600"] });
const serif = Instrument_Serif({ variable: "--font-instrument", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: "Talentify — Pay verified talent in their own currency",
  description:
    "An on-chain agent on Celo that pays Self-verified contributors in their local stablecoin (cNGN, IDRX, wARS, wBRL, wMXN, wCOP) after contribution approval — atomically, under a capped, revocable session.",
};

/** Applies the remembered sidebar state before first paint; the sidebar's collapsed look is pure CSS keyed on it. */
const SIDEBAR_BOOT = `try{if(localStorage.getItem("talentify.sidebar")==="collapsed")document.documentElement.dataset.sidebar="collapsed"}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${serif.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT }} />
      </head>
      <body className="flex min-h-full flex-col">
        {/* rough rubber-stamp ink, referenced by .stamp */}
        <svg width="0" height="0" className="absolute" aria-hidden>
          <filter id="ink">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.6" />
          </filter>
        </svg>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
