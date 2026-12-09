import type { Metadata } from "next";
import { TestDataBanner } from "@/components/TestDataBanner";
import { isTestData } from "@/lib/testData";
import "./globals.css";

// Read TEST_DATA on every request, not once at build time.
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return {
    title: isTestData() ? "TEST DATA · Horizon Task Board" : "Horizon Task Board",
    description: "Tasks produced by HIRO, HIPPO, HORSE and HARE",
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {isTestData() && <TestDataBanner />}
        {children}
      </body>
    </html>
  );
}
