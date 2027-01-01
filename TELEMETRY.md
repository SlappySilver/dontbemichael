# What leaves your computer

**The app sends no usage data and no failure reports.** It has no code for either: no counts, no
install id, no crash upload.

It keeps its own record of each team member's tokens, cost and tool calls, read from the engine over
a connection inside your computer (`src/main/telemetry.ts`). That record feeds the cost figures and
the safety stop. It stays in the app's data folder.

What does go out:

| To | What | When |
| --- | --- | --- |
| Anthropic | What you and the team write, and the files a team member reads for its work | While someone works, through Claude Code |
| Google | The mail, calendar and file requests the team makes | Only after you connect Google |
| GitHub | The repo requests the team makes, and the changes you approve | Only after you connect GitHub |
| GitHub | A request for the list of Claude models (`docs/model-catalog.json`), with nothing about you | While the app is open, now and then |
| photon.komoot.io (OpenStreetMap) | The text of the street field, to suggest addresses | While you type a street |
| Any website | What the Research team member looks up | Only if you have Research on |
| Your phone | The team's questions and your answers. Away from home they are encrypted between the two; on your home Wi-Fi they go straight across it without encryption, so use it on a network you trust | Only after you pair a phone |
| The makers of Claude Code, Node.js, Python tools | An ordinary download | Only when you let the app install something |
