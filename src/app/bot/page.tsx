import type { Metadata } from "next";
import Link from "next/link";
import PageHeader from "@sports/ui/page-header";
import BotView from "./bot-view";

export const metadata: Metadata = {
  title: "Paper bot",
  description: "A $1,000 paper-money bot that trades college basketball, college football and NFL games on Polymarket's real order books, with a learning model per sport: its balance, every trade, and what's working and what isn't.",
};

export default function BotPage() {
  return (
    <>
      <PageHeader title="Paper bot" actions={<Link href="/book/" className="btn btn-primary min-h-[44px]">Bet next to it in the Sportsbook →</Link>}>
        $1,000 of pretend money on every men&apos;s and women&apos;s college basketball, college football and NFL game Polymarket lists, at most $10 a game, filled only at prices the real order book offered. Each sport has a learning model that gets graded against the market. No real money and no real orders.
      </PageHeader>
      <BotView />
    </>
  );
}
