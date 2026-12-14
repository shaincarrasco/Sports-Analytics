import type { Metadata } from "next";
import PageHeader from "@sports/ui/page-header";
import RecordView from "./record-view";

export const metadata: Metadata = {
  title: "Record · Sportsbook",
  description: "Your paper wallet against the paper bot: balance over time, both records, the biggest wins, and the D1 Hoops and Deuce tennis models' backtests against bookmakers' prices.",
};

export default function RecordPage() {
  return (
    <>
      <PageHeader title="Record">
        You against the paper bot: $1,000 of pretend money each, on the same Polymarket games at the same prices. Below them, the models&apos; own backtests, counted in units rather than wallets.
      </PageHeader>
      <RecordView />
    </>
  );
}
