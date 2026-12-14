import type { Metadata } from "next";
import PageHeader from "@sports/ui/page-header";
import Lobby from "./lobby";

export const metadata: Metadata = {
  title: "Sportsbook",
  description: "Every game the paper bot is watching, at Polymarket's live prices: bet $1,000 of pretend money next to the bot, see where it has money down, and follow both records.",
};

export default function BookPage() {
  return (
    <>
      <PageHeader title="Sportsbook">
        Every game the paper bot is watching, at Polymarket&apos;s live prices. Bet $1,000 of pretend money next to the bot and see where it has money down. No real money and no real orders.
      </PageHeader>
      <Lobby />
    </>
  );
}
