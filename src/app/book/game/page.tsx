import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@sports/ui/states";
import GameView from "./game-view";

export const metadata: Metadata = {
  title: "Sportsbook game",
  description: "One game in the paper sportsbook: Polymarket's price over time, every forecaster's chance, the paper bot's plan and bets, your own paper bets and, for tennis, Deuce's Match Brief.",
};

// The game comes from ?slug= (a Polymarket event slug), read in the browser: the page is one static file.
export default function BookGamePage() {
  return (
    <Suspense fallback={<Loading label="Loading the game" />}>
      <GameView />
    </Suspense>
  );
}
