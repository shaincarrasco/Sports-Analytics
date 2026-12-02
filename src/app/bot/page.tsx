import type { Metadata } from "next";
import PageHeader from "@sports/ui/page-header";
import BotView from "./bot-view";

export const metadata: Metadata = {
  title: "Paper bot",
  description: "A $1,000 paper-money bot that trades every D-I game on Polymarket's real order books: its balance, every settled trade, which strategy is earning and which forecast predicts best.",
};

export default function BotPage() {
  return (
    <>
      <PageHeader title="Paper bot">
        $1,000 of pretend money on every D-I game Polymarket lists, at most $10 a game, filled only at prices the real order book offered. No real money and no real orders.
      </PageHeader>
      <BotView />
    </>
  );
}
