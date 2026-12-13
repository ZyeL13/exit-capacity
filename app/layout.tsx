import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EXIT CAPACITY | Solana Exit Sizing",
  description: "How much can you actually sell? Seven hypothetical Solana exits priced with live Jupiter quotes, a reserve-curve model, liquidity stress tests, and a 0–100 exit-risk profile. Read-only."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
