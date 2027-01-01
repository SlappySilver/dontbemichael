# Virtual Office

An office of AI helpers on your own computer, in place of a chat window.

You talk to Michael, the office manager. He asks what you need, suggests who to hire and waits for
your yes. Each team member has a job, a folder and a memory of their own, and you see them at their
desks while they work.

**[Download for Windows](https://github.com/SlappySilver/dontbemichael/releases/latest)** (the phone app for Android is on the same page)

## How it works

- **Start with Michael.** The first launch is a short conversation: who you are, what you want the
  office for, and how you like to work.
- **Michael hires, you decide.** He says who he wants and why. Nobody starts before you say yes.
- **Answer from one place.** Everything that waits on you is on the Needs you board.
- **Answer from your phone.** The phone app is one screen: the team's questions and your answers.
- **See the work.** Tasks, boards, files and costs open when you want them, and stay out of the way
  until then.

## Connections

There are two, in Settings, Connections. Both are connected by the app itself, not through the
Claude app.

- **Google:** mail, calendar, Drive and Sheets, for one or more accounts. The team writes drafts;
  you send them.
- **GitHub:** the team reads your repos. Every change goes to its own branch and waits for your yes.

## What you need

- A Windows 11 PC, or a Mac if you build it yourself.
- [Claude Code](https://claude.com/claude-code), signed in with a Claude account or an Anthropic API
  key. The setup checks this and helps you.

The Windows installer is not signed, so Windows may warn you the first time. Choose **More info**,
then **Run anyway**.

## Your data

Your office is a folder on your computer. The app sends no usage data and no failure reports.
[`TELEMETRY.md`](./TELEMETRY.md) lists everything that does leave your computer.

Claude Code's sandbox holds a team member to its own folders on a Mac. On Windows, the app checks
Claude's file tools, but shell commands are not limited yet.

## Build from source

You need Node.js 20 or newer, npm, and the
[build tools for `node-pty`](https://github.com/microsoft/node-pty#dependencies).

```bash
git clone https://github.com/SlappySilver/dontbemichael.git
cd dontbemichael
npm install
npm run dev            # the app, reloading as you edit
npm run typecheck
npm run test:focused   # the tests in test/
npm run dist:win       # the installer, in dist/
```

- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md): how the code is laid out.
- [`HIVE.md`](./HIVE.md): how the team members pass work to each other.
- [`CHANGELOG.md`](./CHANGELOG.md): what changed in each version.

## Credit and license

Virtual Office is a changed version of
[Don't Be Michael](https://github.com/agentvivekkumar/dontbemichael) by
[Vivek Kumar](https://vivekkumar.ai) and its [contributors](./CONTRIBUTORS.md). That project took its
inspiration from Munder Difflin by Chaitanya G. Problems with this version are not theirs.

The source code is under the MIT License: see [`LICENSE`](./LICENSE). It is not affiliated with NBC,
*The Office* or Dunder Mifflin.

Built on [Electron](https://www.electronjs.org/), [xterm.js](https://xtermjs.org/),
[node-pty](https://github.com/microsoft/node-pty) and
[electron-vite](https://electron-vite.org/).
