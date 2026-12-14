# Architecture, project structure and design system

_Moved out of the README so that document can do its job of explaining the product._
_This is the contributor's map. Start here before your first pull request._

## Architecture

Two data planes feed one renderer:

```
┌───────────────────────────────────────────────────────────────┐
│                     Electron Renderer (React)                  │
│   ┌──────────────────┐    ┌──────────────────────────────┐    │
│   │ Office studio    │    │ Terminal + Talk to Michael   │    │
│   │ (SVG, React)     │    │ person panels (xterm.js)     │    │
│   └─────────▲────────┘    └────────────▲─────────────────┘    │
│             │ avatar state             │ pty bytes / fs / git  │
└─────────────┼──────────────────────────┼───────────────────────┘
              │ IPC (contextBridge: window.cth)
       ┌──────┴──────────┐        ┌──────┴─────────────┐
       │  Event Plane    │        │  Terminal Plane    │
       │  hooks / hive   │        │  node-pty PTYs     │
       │  router + GOD   │        │  + fs + git        │
       └────────▲────────┘        └──────▲─────────────┘
                │ hook payloads          │ stdin / stdout
                └─────────┬──────────────┘
                   ┌──────┴──────────────┐
                   │ claude/codex/gemini │
                   └─────────────────────┘
```

- **Terminal plane.** The main process owns a `PtyManager` that spawns each agent as a `node-pty`
  process and streams output over per-id IPC (`pty:data:<id>`). The renderer talks only through a
  typed `window.cth` bridge ([`src/preload/index.ts`](../src/preload/index.ts)), which also exposes
  sandboxed filesystem and git helpers.
- **Hive / event plane.** `hive.ts` is the on-disk multi-agent layer; `hooks.ts` runs the hook
  server that provider bridges POST lifecycle payloads to (`cth-hook` for Claude Code and Codex,
  `gemini-hook` for Gemini CLI). `memory.ts` wraps the MemPalace CLI for search by meaning. The router delivers messages, drains
  provider outboxes, the GOD agent adjudicates, and idle/inbox wakeups keep workers draining mail.

## Project structure

```
src/
  main/                      Electron main process (Node)
    index.ts                 window, IPC handlers, quit guard
    pty.ts                   node-pty manager (spawn/write/resize/kill/stream)
    hive.ts                  on-disk multi-agent layer (memory, mailboxes, router)
    hooks.ts                 hook server + provider hook shims (`cth-hook`, `gemini-hook`); takes each frame's sender from its per start secret (HIVE_HOOK_SEAL, #61) and refuses frames without a valid one
    hookShell.ts             the shell Claude Code runs hooks and the status line in (bash, or PowerShell on Windows
                             without Git Bash), and each hook command written for it
    memory.ts                search by meaning over company knowledge (MemPalace CLI wrapper, degrade-to-noop)
    knowledge.ts / kg-core.cjs   company knowledge, the documents every member searches (docs/design/knowledge-graph.md);
                             knowledgeEdits.ts reads a document in again when the owner saves it after Open in Settings
    foundations.ts           Company foundations' one writer (docs/designs/office-foundations.md): the record in the
                             private folder, the members' `foundations` route, the owner's card actions, and the copy
                             it publishes into company knowledge
    ontology.ts              the business dictionary's one writer (docs/designs/office-ontology.md): drafts from the
                             members' `ontology` route, Michael's card notes (three a day, then a daily list), the
                             owner's decisions and edits, the approved items, and the read only copy in company knowledge
    config.ts                harness config persistence + home setup; Claude Code's ~/.claude.json (folder trust,
                             the first-run welcome, an approved API key), written to a copy and swapped in;
                             folder trust is keyed as Claude Code looks it up (forward slashes on Windows, claudeProjectKey);
                             a config.json it cannot read is copied beside it before the next save (damagedConfigCopy);
                             readConfig and writeConfig route business fields to the open business's own entry
                             (docs/designs/separate-businesses.md), and officeDataPath gives each business's place
                             in the app's data folder (offices/<office id>/)
    officeSettings.ts / officeKeys.ts   each business's own settings: config.json `offices[<office id>]` beside the
                             install's own keys, one home per field (BUSINESS_KEYS, INSTALL_KEYS), the one time move
                             at launch (migrateToOfficeSettings, config.before-offices.json kept for a downgrade),
                             adoptOpenOffice, and the business list, Add a business and Find it behind the top bar's
                             business menu and Settings, Your businesses (listBusinesses, addBusiness, relocateBusiness)
    engineSetup.ts           Get Michael ready: finds Claude without a shell, Claude's standalone install script,
                             sign in state (`claude auth status`), the Anthropic API key check
                             (docs/designs/get-michael-ready.md; status types in shared/engineSetup.ts)
    transcript.ts            reads ~/.claude/projects/ JSONL transcripts for real token/cost telemetry
    telemetry.ts             live OTel collector + usage/cost feed for observability
    usage.ts / pricing.ts    UsageProvider seam + per-model cost attribution
    breaker.ts / control.ts  cost/runaway circuit breaker (steer/constrain/stop) + HITL gate / steer / stop
    memoryTidy.ts            the background tidy up of each agent's memory index: a cheap Haiku call turns the notes in
                             memory/inbox.md into itemised changes, applied by shared/memoryIndex.ts (HIVE.md section 7)
    ownerNotes.ts            the owner's own notes for members' memory (Ask me answers, email decisions, words to Michael
                             in the dock), kept in harness.db where no member can write, each with its Why; the tidy up
                             files them as the owner's
    db.ts                    SQLite durable store (window bounds + history) + durable cost ledger + Pulse's
                             telemetry tables (telemetry_events and its rollups)
    telemetryStore.ts        Pulse's isolated store (docs/designs/team-performance.md): only the main process writes
                             it, in harness.db; agents' activity arrives through their hook events, never prompt text
    telemetryProcessor.ts    folds Pulse's points into daily totals and scheduled runs every 30 seconds
    pulse.ts                 the Pulse service: the snapshot the view shows, and Apply, Undo and Not now on a way to
                             save, only from the owner's click; pulseBackfill.ts fills the weeks before Pulse began
                             from the office log, members' sessions and the cost ledger; checkedBackfill.ts puts
                             together, once, the privacy check lists for checks made before the lists kept words
    caseStudy.ts             Pulse's Get featured (docs/designs/case-study.md): gathers the office's facts, drafts the
                             words in a hidden call, prepares it in the background, makes the web page and its PDF copy
                             and sends both from the owner's mailbox to a fixed address; siteLogo.ts reads the logo from
                             the business's own website (https and public addresses only), caseLogoImage.ts keeps it
                             as PNG with its main colour and draws an SVG logo to PNG
    runCompare.ts            the owner's "Went wrong" on a scheduled job's last run: picks an earlier run that went well,
                             compares both conversations in one hidden call and keeps the suggestion for Pulse in
                             harness.db (the pure parts are in shared/runCompare.ts)
    teamMemory.ts            the dates and sources of each member's memory notes, for Pulse's Learning tiles
    claudeAccount.ts         which Claude plan the owner's account is on (plan fields of Claude Code's account record only)
    claudeHome.ts            where Claude Code keeps its settings and `.claude.json` for this run, following
                             CLAUDE_CONFIG_DIR, which the app sets for a business with its own Claude login
                             (`userData/offices/<office id>/claude`); every Claude file the app reads or writes goes through it
    github.ts                GitHub issue + CI run ingestion via the gh CLI
    shellEnv.ts              resolve PATH and shell env for child processes
    mail.ts                  IMAP/SMTP client for connected mailboxes; the broker calls it for md-mail tool calls, and
                             fetches an attachment the owner opens from an email tab (originalAttachment); index.ts
                             writes it read only to the app's private folder, cleared at quit, and opens it in its
                             own app (docs/designs/source-attachments.md)
    attachmentSave.ts        writes an email attachment into a member's Email attachments folder (never replaces, never
                             executable, marked as a download) and knows which files the app saved, so only those go on
                             to a teammate (docs/designs/agent-save-attachment.md); it also writes the files a teammate
                             hands over from its own folder into the receiver's From teammates folder
                             (docs/designs/agent-attach-files.md)
    outgoingFiles.ts         files a member attaches to an email from its folder or a folder named for its job
                             (docs/designs/agent-attach-files.md): the member's own file check, the limits, the kind
                             from the bytes, and the copies with their sha256 in the app's private folder that the
                             email sends, freed when it leaves waiting or approved
    fileReader.ts / fileReaderCli.ts   reads one such file in a short lived process of its own, started inside the
                             member's own folder walls, with a time limit
    integrationBroker.ts     loopback secret broker; answers md-mail calls (md-git, md-whatsapp and md-google on their own
                             routes, `POST /google/<tool>` for Google), holds mailbox passwords, enforces Capabilities,
                             and checks a member's integration grant and level live on every call
    googleAuth.ts / google.ts   Google Calendar and Drive through the app's own Google sign in
                             (docs/designs/google-workspace.md): googleAuth.ts signs an account in through the owner's
                             browser (PKCE, a one use listener on 127.0.0.1 that closes after five minutes), keeps the
                             refresh token in the secret store and the access token in memory; google.ts answers the
                             md-google calls the broker passes on, checking googleAccess on each and screening text
                             from outside the business. The build's Google key comes from release CI or a developer's
                             git ignored .env (electron.vite.config.ts); without one Google shows as not in this build
    brokerThrottle.ts        rate limits from connected apps: when one answers 429, or 503 with Retry-After, the broker stops
                             calling it until the app's time is up; a short wait is held in the broker, a long one answered at
                             once with when to try again (TODOS: third-party rate-limit backoff)
    brokerWriteOnce.ts       send once for a connected app (issue #54, the rule mail already has): a write the broker
                             forwards is recorded before it goes upstream, a repeat gets the first answer back, and one
                             cut off by a stop is refused and the agent told to tell Michael
    mailApprovals.ts         Send on approval's store (mail-proposals.json in the app's data folder): emails waiting on
                             Ask me, the owner's decisions, standing approvals, Send only send records and pauses,
                             and the Sending changed notice that hands waiting emails back on Can send
                             (docs/designs/send-on-approval.md, shared-mailboxes.md; the rules are in shared/mailProposals.ts)
    scheduleRequests.ts      team members' schedule requests: they go to Michael to approve or decline, and he passes one to
                             the owner on Ask me only when the facts can't settle it; his own changes apply at once. Moved out
                             of index.ts with everything it touches passed in, so tests run it with a fake config and hive
    standingCheck.ts         the separate quick check (hidden Claude, no tools) that an email fits a standing approval;
                             anything it can't read counts as no, so the email goes to the owner
    integrations.ts          the secret store: every saved password and key in one safeStorage-encrypted file
                             (integration-secrets.json in userData, 0600); refuses to save over a file it can't read;
                             each business's entries are keyed by its office id (`@<office id>/<ref>`)
    atomicFile.ts            crash-safe file write (temp file, fsync, rename); the secret store's writer
    officeBreak.ts           the office break when Claude can't work: the plan's usage limit (hooks.ts reports the
                             StopFailure `rate_limit` and the status line's reset time), no credit left, or a sign in or
                             API key that stopped working (docs/designs/office-stopped-account.md); Claude terminals
                             are held, schedules never are (the view and who it holds are in shared/officeBreak.ts)
    silentWatch.ts           the watch for team members whose engine stops reporting to the app (issue #326): when one
                             is not reporting, when Michael restarts one that never checked in once, when its terminal
                             is stopped, and when it reports again (the rules are in shared/silentEngine.ts); a member
                             whose transcript shows it only waiting on Claude is not flagged, for up to 30 minutes
    messageFile.ts           reads a file an agent could have written without following a link or waiting on a pipe
                             (the router and Pulse's backfill)
    trustLayer.ts            the trust layer around Pete, the Research team member (docs/designs/research-agent-privacy.md):
                             inbound it passes, cleans or denies anything for him; outbound it strips instructions aimed
                             at agents and flags a steering answer to Michael; fixed patterns mark and recheck what
                             goes in to him; anything unsure, slow or failing is refused
    researchGoal.ts          Pete's Work style and jobs, as the trust layer passed them (his built in text until then)
    researchNotes.ts         Pete's files read only as plain files inside his own folder
    factoryReset.ts          what Settings, Reset & start over erases (app:resetAll in index.ts): everything the app
                             made for the office, in the office folder and the app's data folder; team folders,
                             roster backups, the owner's own files and the Claude sign in stay; with several businesses
                             it erases only the open one's (its place, secrets, rows and settings entry)
    backup.ts / backupArchive.ts / backupSecrets.ts   Settings, General, Backup (docs/designs/backup-restore.md):
                             everything on this computer in one `.dbmbackup` gzip stream (the app's data folder by an
                             allow list, a database snapshot, each office, business and team folder, the team's Claude
                             conversations), saved passwords and keys sealed with a backup password (scrypt,
                             AES-256-GCM), and restore with paths moved to the new home folder
    closingTime.ts           Closing Time shutdown protocol (the office reopens on next launch, shared/officeOpen.ts)
                             The closing time bar (ClosingTimeBar) lists who is still working (hook `detail` from hooks.ts toolDetail),
                             with Remind and Close without them (never pty:kill: that archives the agent).
                             start({relaunch}) reopens the app once closed (a Claude Code update, shared/cliUpdate.ts)
    fs.ts / git.ts           sandboxed filesystem + git bridges; fs.ts also checks a file Michael names
                             (askFileVerdict) and reads it for a file tab (readAskFile), office and team folders only;
                             a path check from agent text (statAbs) waits on the disk at most 3 at a time and never
                             looks at a network path
    packs.ts                 loads and validates the bundled Office Packs (resources/packs/)
    agentFolders.ts          each agent's folder under ~/Documents/<Business> (Michael's), plus the Office folder
    homeFolder.ts            office (harness home) folder checks behind the "can't find your office" screen
    harnessGuard.ts          PreToolUse guard that keeps agents from saving work in the harness folder
    docText.ts / docTextCli.ts   Word, Excel, PowerPoint, PDF and scan reading (Word as markdown with its headings, lists
                             and tables, escaped only for a file tab); macOcr.ts reads scans and photos with
                             macOS Vision, winOcr.ts with the OCR built into Windows (both through PowerShell or the
                             system's own engine, no bundled Tesseract)
    claudeCliVersion.ts      installed Claude Code version, for the Opus 5.5 / Opus 5 model floor, the hook floor
                             (shared/modelCliFloor.ts: an agent's settings carry only the hooks that version takes,
                             and none with a floor when the version can't be read) and the Claude Code update
                             notice (index.ts records each agent's started version)
    hireCheck.ts             the distinct job check (hidden Claude call, rules as fallback): the hire wizard's, and in
                             change mode Edit agent's, where handoffs between two members are not an overlap
    workStyleConvert.ts      turns a plain work style into an agent's instructions and back, and writes the
                             hire wizard's "Suggest me" draft
    transcriptText.ts        reads a hidden Claude call's answer from its own session transcript
    screenAnswer.ts          reads a hidden Claude call's answer off its screen while it streams (a live preview)
    hiddenClaude.ts          runs a hidden Claude session in a PTY of its own, never shown, and returns its answer; the trust
                             layer calls it directly, the other background checks reach it through hiddenModel.ts.
                             Like every session the app starts (hive.ts for the team), it runs with Claude in Chrome off
                             (CLAUDE_CODE_ENABLE_CFC=0)
    hiddenModel.ts           runs a background text check on Michael's engine: Claude through hiddenClaude.ts, Codex through
                             `codex exec` with every tool off, any other engine refused so the caller keeps its fallback; the
                             hire check, the memory tidy up, the standing check and the Work style helpers use it
    workerWake.ts            wake watchdog in the main process: a worker idle at its prompt with unread inbox mail is nudged
                             even when the window is throttled (#151); for 15 minutes after launch it leaves a worker
                             that has not started a turn to the window's office open start wave (docs/message-queue.md)
    workerLaunch.ts          a hired worker's spawn request as executable and argv, with the provider's own auto mode flag
                             (a pure function, unit tested)
    ptyEnv.ts                the environment an agent PTY starts with, layered as a pure function: the parent Claude session's
                             identity stripped, then the app's defaults, then the agent's own
    procKill.ts              ends a process tree, not only the direct child, so MCP servers and helpers an agent started are
                             released with it
    cliInstall.ts / nodeInstall.ts   the missing engine CLI install ladder (which installer can succeed on this machine),
                             and installing Node.js itself
    codexUsage.ts            token usage for a Codex agent, read from the rollout transcripts under its own CODEX_HOME
                             (the telemetry fallback for Codex; transcript.ts knows only Claude's layout)
    costLifetime.ts          lifetime cost recovered from cost-ledger.jsonl, since telemetry's counters start empty after
                             a restart
    modelCatalog.ts / hero.ts / fetchText.ts   the remote model catalog and the Settings hero card, fetched over https and
                             cached, never fatal; fetchText.ts is the one https fetcher they share
    doNotTrack.ts            the DO_NOT_TRACK check that stops failure reports from sending
    failureReport.ts / failureSender.ts   automatic failure reports (docs/designs/auto-report-failures.md, TELEMETRY.md):
                             failures the developers can fix in code, folded by fingerprint into failures.jsonl in the
                             app's data folder, then filed as fixed fields to the private reports repo; on in this build
                             (AUTO_FAILURE_REPORTS), and DO_NOT_TRACK stops sending
    updater.ts               auto update from GitHub releases through electron-updater: downloads in the background, installs
                             only when the owner asks
    restart.ts               restarts the app after a reset or a home change, and knows when a dev build cannot relaunch
    roster.ts                the roster on disk: agents, notes, worktree paths, archived entries and parked message queues, one
                             JSON file beside the hive (hive identity stays in registry.json)
    officeFile.ts            <harnessHome>/office.json, the office's own record (shared/officeRecord.ts), with its lasting
                             id (ensureOfficeId); officeSwitchGuard refuses another business's office while settings
                             are not yet per business
    inheritedEnv.ts          drops the settings a Claude Code session hands down when the app was started inside one
                             (a dev run), so the team and the checks never run on the host session's own
    skills.ts                skills: the ones installed for each CLI on this machine, and a catalog of what could be;
                             Settings, Skills is hidden in this build (SHOW_SKILLS), and skills keep working
    slack.ts / slack-trigger.cjs   Slack messages into Michael's queue over a bare http server that verifies every request
                             with Slack's signing secret; the mention filter is plain CommonJS so tests require it
                             directly. Off in this build (SHOW_SLACK)
    webhook.ts / triggerHistory.ts   the secret gated inbound webhook API (many endpoints, one server, one tunnel) and
                             the ledger of what came in and what was replied
    hire.ts                  hire manifests from a dontbemichael:// link or a file, fetched behind an SSRF guard and validated
                             (the spec is in shared/hire.ts)
    pastes.ts                screenshots pasted into a composer, kept in the app's own folder so a queued message survives
                             a restart
    pathInside.ts            whether a path is a folder or sits below it, with the platform's own separators
    docTextProcess.ts        reads a document in a process of its own, with a time limit, so a large or crafted file never
                             freezes the window
    palaceReap.ts            deletes the MemPalace segments its own recovery renamed aside and never removes
    safeClearer.ts           clears a team member's conversation only when idle, safe and after a handoff, and so it can be
                             undone (rules in shared/safeClear.ts)
    terminalAtFolder.ts      opens a terminal window at a folder, per platform; off in this build (SHOW_OPEN_TERMINAL)
    worktreeDeps.ts          links the base checkout's dependencies into an isolated worktree
  shared/                    code both processes use
    buildFeatures.ts         switches for surfaces hidden in this build (git, IDE, temp workers, org trigger, Skills)
    agentProvider.ts         engine presets; BUILD_ENGINES is what setup offers (Claude Code today)
    officePack.ts / officeRoles.ts / businessProfile.ts / teamPlan.ts   Office Pack schema, show roles and the department each member sits in (departmentOf), business profile, team plan
    agentDefinition.ts       each agent's levels and outward capabilities
    mailboxes.ts             mailbox and Capabilities types, providers, and mailAccess (the one mail rule,
                             Send only grants from another member's mailbox included: shared-mailboxes.md)
    google.ts                Google accounts, the scope each service needs, each member's level per account and service,
                             googleAccess (the one Google rule, checked in Claude's PreToolUse hook and again in the
                             broker) and the rule for calendar guests outside the business (outsideGuests,
                             guestSending: they follow the member's email Sending choice)
    attachmentKind.ts        what an attachment really is, from its bytes; only the kinds a member needs to read pass
    integrations.ts          integration records and templates, each member's grants (Read only or Can change), and a
                             custom REST connection's one saved call, where the member's message fills {{message}}
                             (docs/designs/custom-rest-saved-call.md)
    quickbooks.ts            QuickBooks through the owner's Claude account: which connector tools count, read vs change,
                             and quickbooksAccess (the hook's rule: the QuickBooks row's switch in Claude connectors,
                             off by default, then per agent;
                             books roles like Oscar default to Read only)
    officeOpen.ts            the Office open message each agent gets after closing time
    officeHome.ts            where an added business's office folder goes (~/HarnessAgents_<business name>)
    businessHours.ts / currencies.ts / languages.ts / socialSite.ts / photon.ts   the company profile's pickers:
                             hours by day, written as one line agents read; the currency and language lists; a social
                             link's site; address suggestions from Photon (OpenStreetMap), called from main
    inboxSweep.ts            refuses a command that moves inbox messages picked by a wildcard, so none is filed unread
    cliUpdate.ts             whether live Claude agents run an older Claude Code than the one installed
                             (cliUpdate:status push, cliUpdate:current pull)
    folderAccess.ts          who may open and change which folder: sandbox, permission rules, hook checks;
                             Pete's walls (his own folders only; his file tools open no temp folder, his shell
                             only /tmp) and everyone's wall around his; every agent's wall, Michael's included,
                             around each other member's hive folder and the hive's history (withMemberWall,
                             memberWallDecision)
    ownValue.ts              reads a lookup table by its own keys only, never one inherited from Object
    appName.ts               app name, data folder name, dontbemichael:// URL scheme
    missions.ts              schedules: ownership, next run, the scheduler's arm plan, one-schedule edits,
                             and agent schedule requests: Michael decides them, the owner only those he passes on
    scheduleTimes.ts         a schedule's "when" lines (every N or at a time, per day) and the next due slot
    officeTime.ts            the office's own time in words, in every inbox nudge, owner work order and promise note
                             (message ids are UTC), filled in again as a queued message is typed
    hireTemplates.ts         the jobs the hire wizard offers, a hire's own folder, the instant distinct job rules
    workStyleText.ts         work style as plain words and as instructions: the prompts and plain fallbacks
    handoffRule.ts           only Michael assigns: the router sends a teammate's request to another teammate to him
    agentProfile.ts          splits an agent's role line into the parts its Profile tab shows
    messageView.ts           the Messages tab as a day-grouped history, office notices counted on one line
    askMeRouting.ts          where an owner's Ask me answer goes: the agent that raised the question, and
                             Michael as a request to route the follow up; Report cards are entries of kind report;
                             an ask's options or several questions, and the owner's answer in words
                             (docs/designs/ask-me-options.md)
    askLeftovers.ts          the questions an answered ask left unsettled (unanswered or "Not yet") and the decision
                             Michael records for each: dropped, settled, ask now or ask later (docs/designs/ask-me-leftovers.md)
    noticeCards.ts           notice cards on Ask me: a notice's kind, Got it and "Don't show me these", and the run of
                             Got its after which Michael asks whether to keep showing a kind
                             (docs/designs/owner-items-reach-ask-me.md)
    ownerRequests.ts         Michael's open requests from the owner, Blocked cards with nothing asked, the launch
                             catch-up and "hasn't moved this" in office hours (docs/designs/card-lifecycle.md), the
                             asks he is told to tidy (asksToTidy: open off Blocked, several open, written as a list,
                             about an email with no email: link, a change option that sends without coming back), and
                             the owner's questions in Michael's conversation dock (docs/designs/michael-replies.md)
    mailProposals.ts         Send on approval's rules: proposals and their states, what an approved send may carry,
                             standing approvals and the fit check's prompt, threading from a Send only member's own sends
    standingFacts.ts         the fit check's countable half (#490): under a kind not about money, money a standing send
                             names that the approval and the message it answers don't goes to the owner unasked; such dates
                             and times go to the model as a list
    starterJobs.ts           the schedules a pack gives a hire, timed to the pack's office hours (docs/designs/inbox-zero.md)
    firstTask.ts             a hire's first task card and Michael's request to hand it out (docs/designs/first-task-card.md);
                             legacyFirstTasks.ts holds the old First task texts the one-time cleanup matches
    workStyleUpdates.ts      a newer default job description offered on Ask me to someone already hired
    michaelWorkStyle.ts      Michael's default Work style
    agentAccess.ts           what an agent can really reach, for its profile's Uses row
    submitConfirm.ts         confirms a line typed into an agent's terminal was submitted, pressing Enter again if not
    terminalOverflow.ts      the office log line for a terminal still drawn past its box after a fit (sizes only)
    askFiles.ts              which text names a file (a code span or a full path with a known ending), and which
                             files open in a tab or in their own app (docs/designs/open-file-tab.md)
    officeBreak.ts           the office break's view for the renderer (usage limit, credit or sign in), and
                             heldByBreak (Claude agents only)
    research.ts              the Research team member: its id, default name (Pete; the owner may rename it, and
                             researchText shows the current one), house rule 9, refusal reasons and the reply label
    publicTerms.ts / researchKept.ts   Always allowed, the owner's list of the business's own public names and
                             links the privacy check keeps as written (passwords and keys never pass), and what the
                             check kept back from a question, offered on Ask me (ResearchKeptCards)
    dataClasses.ts           the kinds of data the owner keeps private (Settings, Research & privacy) and the fixed
                             patterns the trust layer marks them with
    webAccess.ts             who may use web pages and search (the Research agent alone, in every office), and the empty
                             shell network list everyone else's sandbox gets, Michael included
    teamPerformance.ts       Pulse's measures (docs/designs/team-performance.md); teamAdvice.ts its ways to save,
                             teamLearning.ts its Learning tiles, pulseSafety.ts its Kept safe tiles, pulseView.ts
                             what the view receives, pulseTiles.ts which tiles show and which fold into quiet chips
                             (docs/designs/pulse-smart-view.md); heldRecord.ts and checkedRecord.ts the rows of its held list
                             and its privacy check lists (private/held.jsonl, private/checked.jsonl)
    foundations.ts           Company foundations' questions per job, the record's shape, the document, each member's
                             part, and Pulse's count (docs/designs/office-foundations.md); the list questions, their
                             seen items and shelf lives (docs/designs/foundation-answers-stay-open.md); each question's
                             business dictionary term (FOUNDATION_TERMS)
    ontology.ts              the business dictionary's record shape, the copy agents read, what each agent carries
                             beside its foundations, and the ontology card's ask (docs/designs/office-ontology.md)
    caseStudy.ts             the case study page (docs/designs/case-study.md): its facts, the draft prompt and its
                             reading, and the one page renderer the preview and the PDF share; every number is a Pulse figure
    jsonReply.ts             reads a hidden model call's JSON answer the forgiving way (issues 676, 677): the hire check
                             and the Work style helpers use it
    silentEngine.ts          the rules for a team member whose engine stops reporting to the app, and the card's
                             shape (branding/DESIGN.md 7.6b; the watch is main/silentWatch.ts)
    claudePlan.ts            the owner's Claude plan and its monthly price, for Pulse's costs on a plan
    costFold.ts              the cost running total rule the lifetime ledger and Pulse share
    runCompare.ts            comparing a run that went wrong with one that went well: the pick, the transcript slices,
                             the prompt and the suggestion's states (main/runCompare.ts runs it)
    failureReport.ts         the failure report's schema: the kinds, the closed fields, frame scrubbing, and the issue's
                             title and body; it imports nothing, so the reports repo's Action runs it on its own
  preload/                   contextBridge → typed window.cth API
  renderer/src/
    App.tsx                  top-level layout + wiring
    design/                  tokens.css / tokens.ts / global.css (design source of truth)
    components/              AgentDetailPanel, OnboardingWizard, SettingsModal, TaskDetailOverlay, …
    CommandCenterPanel,      Michael's control surface (Profile/Access/Work/Office schedule/Memory/Advanced tabs, plus
                             History once a webhook exists; Advanced holds Monitor and Activity). Office schedule is a
                             read-only list of every enabled job
    AskMeTab,                the Ask me cards on the Needs you board, agents' schedule requests included, Report
                             cards (cleared with Got it), notice cards (Got it or Don't show me these) and action
                             cards (Done); AskAnswerFields draws an ask's options and several questions
    UpdateCard,              a new version of the app as Michael's card on Ask me (Later, Restart to update or
                             Download); the app makes it, nothing goes in tasks.json
    pulse/PulseView,         Pulse, the office's performance and cost view (branding/DESIGN.md 7.27); pulse/RunSuggestions
                             draws the run suggestion cards at the top of its Recommendations; pulse/CaseStudyScreen
                             is Get featured's tab (the page read only, with the mailbox, the permission tick, Send and
                             Save beside it; docs/designs/case-study-tab.md), pulse/CaseStudyCard is Michael's Ask me
                             card when a case study prepared in the background is ready, and pulse/CaseStudyEvents
                             takes main's case study events on any view
    FoundationCard,          a Company foundations question on Needs you (branding/DESIGN.md 7.27a), and a list
                             question's card with its seen items (7.27b); shell/foundationSave.ts runs its Save
    OntologyCard,            a business dictionary card on Needs you: each candidate with who said it, when and their
                             words, and Approve, Edit, Merge into and Reject (docs/designs/office-ontology.md)
    KnowledgeDocList,        Settings > Memory & Knowledge: the company knowledge documents, each with Open
    OntologyList,            Settings > Memory & Knowledge, Business dictionary: the approved terms, relationships and
                             rules, with the owner's add, edit or rename, merge and retire, and each item's past versions
    GetMichaelReady,         setup's Ready step: the Claude Code and Claude account rows, and Use an API key;
                             EngineSetupCard puts the same rows on Ask me while Michael can't start
    MailProposalCards,       Ask me cards for emails waiting on approval (edit, Approve, Ask for changes, Don't send,
                             and the agent's offer to send that kind without asking); sendingLabels.ts names each
                             Sending choice
    CapabilitiesTab,         every agent's Access tab (Michael included): the Email section (the addresses
                             it uses: the one inbox it watches and the one it sends only from, each with
                             Can send / Send on approval / Draft only, and Add a mailbox), the Claude connectors card (a switch per
                             connector the owner turned on; QuickBooks keeps Read only / Can make changes),
                             Integrations (Off / Read only / Can change per integration), Google (GoogleAccessCard:
                             Off / Read only / Can change per account for Calendar and Drive) and the On a schedule section
    AppConnections,          Settings > Connections > Don't Be Michael connections, first on the page: Mailboxes, Google,
                             GitHub, WhatsApp and Other services, one line each (ConnectionLine) with its screen folded
                             in place; IntegrationsRegistry draws the GitHub and Other services lines
                             (docs/designs/connections-grouped-mockup.html)
    GoogleSettings,          Settings > Connections > Google: Sign in with Google, Reopen, one row per account with the
                             services it allowed, Allow for one it did not, Sign in again and Remove
    MailboxesSettings,       Settings > Connections > Mailboxes and AddMailboxDialog
    ClaudeConnectorsSettings, Settings > Connections > Claude connectors: every connector on the owner's Claude
                             account (main/claudeMcpList.ts runs `claude mcp list`), the owner's switch for each;
                             the rules (shared/claudeConnectors.ts: connectorAccess for the PreToolUse hook,
                             spawnConnectorPlan for start-up) are in docs/designs/claude-connectors.md
    SettingsHeroCard,        Settings > General's one About and Updates card; its What's new link opens
                             WhatsNewPopover (docs/designs/about-updates-card.md)
    triggers/ScheduleList,   per-agent schedules: the On a schedule section of Access (agent mode) and
                             Michael's Office schedule tab (office mode); rules live in shared/missions.ts
    triggers/WhenLines,      the several "when" lines one schedule can have
    ScheduleRequestCards,    Ask me cards for schedule requests Michael passed to the owner (Approve / Decline)
    WorkStyleUpdateCards,    Ask me cards offering a newer default job description (Use the new one / Keep mine)
    ScheduledJobs,           an agent's scheduled jobs and their focus areas, shown with its Work style, each with its
                             last run and Went wrong (branding/DESIGN.md 7.26)
    AddAgentModal,           the hire wizard (Who, Job, Role, Finalize); EditAgentModal edits the plain work style
                             and holds the Danger zone's Delete (shell/deleteTeamMember.ts); store/leaveGuard.ts
                             asks before any way out of Edit loses unsaved changes
    ResearchPrivacySettings, Settings > Research & privacy: Pete's on and off row and what the team may send him;
                             shell/research.ts starts and stops it, in every office, and gives its current name
    ErrorBoundary,           a crash in the window shows a recovery screen with Reload, not a blank window
    ProfileTab,              the first tab on every agent: job, folder (Open folder), full instructions
    MemoryNotes,             an agent's Memory tab as grouped notes; "Show the file" keeps the raw text
    OwnerViaMichaelBar,      replaces a team member's message box outside 1:1 (Message Michael / Talk 1:1)
    OfficeFolderMissing,     launch screen shown only when the office folder is missing
    YourBusinesses,          Settings, General, Your businesses: the same rows as the top bar's business menu
                             (shell/BusinessMenu.tsx, shell/businessMenuRows.ts), with Open, Find it and Remove
    BackupRestore,           Settings, General, Backup: back up with a backup password, or restore (also on the first
                             setup screen of a new computer)
    CliUpdateNotice,         "team upgrade ready" title-bar chip and corner note; its click runs closing time
                             with relaunch, "later" waits for a newer version (localStorage cth.cliUpdateLaterFor)
    TasksKanban,             dependency-aware kanban board (the Tasks view); the owner closes a card as Done,
                             never deletes it, and a Done card shows Michael's result (hiveTasks.ts holds the card
                             types and parser)
    FileChip,                a file named in a reply, an Ask me card or a task, as a chip in place of its path
                             (markdown/remarkFileChips.ts finds them); FileTabView shows an opened file in its tab,
                             full paths in it as chips (store/fileTabs.ts keeps the tabs; docs/designs/open-file-tab.md); a team folder named on a
                             card is a chip too (markdown/remarkFolderChips.ts, FolderChip)
    OfficeBreakNotice,       the office break's card on Ask me and its chip in the top bar
    SilentEngine,            the Not reporting cards on Needs you, the amber tag on a member's pod and panel, and
                             the line above its panel's tabs (branding/DESIGN.md 7.6b)
    ThreadsPanel,            hive message conversation viewer (Messages tab)
    MessageQueueComposer,    park messages for a busy agent; on Michael's panel a question goes to his dock (shell/ownerSend.ts)
    scene/studio/            the office studio: isometric SVG stage, pods, Michael's office, life layer (branding/DESIGN.md 8)
    scene/office/            the cast, the idle lines, and each character's prop and department icon (props.tsx,
                             PersonAvatar)
    shell/                   top bar (view tabs: Office, Tasks, Pulse, Boards, then the case study and file
                             tabs), bottom bar, Needs you board and NeedsYouRail, its minimized strip with the count,
                             panel chrome, dialogs; releaseBindings.ts gives a leaving hire's work back to teammates,
                             deleteTeamMember.ts deletes a team member for good (pauses their schedules, gives
                             their work back, stops them),
                             typedFirstTask.ts sends a First task the owner typed to Michael as a card,
                             MichaelDock.tsx is Michael's conversation dock above the Talk to Michael box (dockFold.ts
                             picks what it shows, docs/designs/dock-latest-exchange.md; replyTargets.ts picks the replies
                             Reply answers and the question back Waiting for you opens), and
                             ownerSend.ts files a question for it (a known slash command still types into his terminal)
    store/ · hooks/          zustand store, event loop, PTY parser, typewriter
    assets/                  fonts (see ATTRIBUTION.md)
resources/packs/             bundled Office Packs (core + one per business type)
resources/md-mail-mcp.cjs    md-mail MCP server: an agent's mail tools, forwarded to the broker
resources/md-integrations-mcp.cjs   md-integrations MCP server: the integrations the owner gave a member, through the broker
resources/md-google-mcp.cjs  md-google MCP server: a member's Calendar and Drive tools, forwarded to the broker; Claude
                             members only for now
docs/                        `model-catalog.json` and `hero.json` (fetched by the app at runtime)
docs/demo/studio-lab.html    the studio lab, built by `npm run lab`
tools/studio-lab/            the studio lab and the reference screens (`npm run lab`, `npm run shoot`)
tools/failure-reports/       the reports repo's promotion Action and the release canary; its README.md is the owner runbook
docs/designs/                design docs, including business-mode-office-packs.md (the business mode design and its decisions)
                             (the old project's website files still here are tracked for removal in TODOS.md)
branding/reference/studio/   the app's reference screens, also the README's images (npm run shoot)
landing-remotion/            Remotion project that renders the landing page's "how it works" clips
HIVE.md · SPEC.md · DESIGN.md   multi-agent · terminal/event · visual design
docs/message-queue.md        who may type into an agent's terminal, and when
```

<div align="right">(<a href="#architecture-project-structure-and-design-system">↑ back to top</a>)</div>

## Design system

The look is **Studio** (design system v2): a calm isometric office drawn in SVG, with Sora for
the interface and JetBrains Mono for data, in light and dark. [`branding/DESIGN.md`](../branding/DESIGN.md)
is canonical; every component derives from its tokens (`src/renderer/src/design/`). Team members
are the cast of *The Office*, each shown as a pod in their department's color.

