import type { Metadata } from "next";
import { AiAdminConsole } from "./AiAdminConsole";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI operations · Hi!Town",
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};

export default function AdminAiPage() {
  return <AiAdminConsole />;
}
