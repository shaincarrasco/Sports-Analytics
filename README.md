# bot-data

Data-only branch. `bot.json` is the public record of the D1 Hoops paper bot (paper money, no real orders), written every half
hour by `bot/publish.mjs` on the machine that runs the bot, and read at runtime by the site's `/bot/` page.

The branch is a single commit that the bot amends and force-pushes, so it never grows. Nothing here is built or deployed.
