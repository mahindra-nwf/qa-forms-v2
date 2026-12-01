import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "QA Forms Admin",
  description: "Protected browser for recorded QA forms",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
