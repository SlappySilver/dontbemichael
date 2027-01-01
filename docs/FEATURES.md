# Don't Be Michael: features and changes

Everything the app does today, and every release that got it here (0.0.1 to 0.5.8). Part 1 is
written to be lifted onto the GitHub page and the website as it is; Part 2 is the full list, release
by release.

## Part 1: Feature highlights

**One line:** An AI office for your small business. Talk to Michael, your office manager, and a
team of AI employees does the work on your computer.

**Short pitch:** Pick your kind of business and your team. Every team member is an AI agent with a
job, its own folder, its own mailbox and its own memory. Michael hands out the work, keeps the team
moving, and brings you only the decisions that need you.

### 1. Michael runs the office
- You talk to one person. Michael sends each job to whoever's job it is, runs an hourly standup,
  keeps the task board right and brings you only what needs you.
- Only Michael assigns work. When one team member needs another to do something, it goes through
  Michael, so work never bounces between two agents. Teammates can still ask each other questions.
- Michael decides the team's day to day requests himself, such as a new schedule, and asks you only
  when the facts can't settle it, sources disagree, or it is sensitive.
- Your answer to a question becomes Michael's work: he routes it and closes it, and the Tasks view
  shows which cards sit with him. Blocked always means waiting on you, Waiting shows who a card
  waits on, and a card ends only as Done. A Done card shows the first line of Michael's result,
  and the whole result leads its details. Only you reopen a Done card, with a short reason.
- Michael alone keeps the task board. Team members file what their work needs once, in a queue
  only he sees, and he works it in order: answers it, folds it into a card, or puts it on Ask me.
  One activity's questions arrive as one ask: choices show as rows you pick with a click, with
  Michael's recommendation tagged, and several questions get a line each. You never have to
  answer them all: what you leave blank or answer "Not yet" goes back through Michael to whoever
  asked, and they decide it: drop it, settle it, ask again now, or ask again later. Michael keeps
  that decision on the card, and a later one comes back at its time, even after the card is done.
- A To do card shows when its next step is due, in your local time, and its person is reminded
  then, even after the app was closed.
- A question stays on Ask me until you answer it, Michael withdraws it, or you delete the team
  member who asked, and your answer goes only to Michael.
- A file Michael names in a reply, an Ask me card or a task shows as a chip. Markdown, text, JSON,
  CSV and pictures open in an office tab beside Who talks to whom and refresh when the file
  changes; Word files show in a tab with their headings, lists and tables, and Excel, PowerPoint
  and PDF files show their words, each with Open in app for the file itself. Only files in the
  office and team folders open. A team folder named on a card opens that folder.
- A document a team member writes from an email or its attachment links its source: the original
  file it saved and the email, both a click away from the file tab.
- An Ask me card opens what it talks about: the pages, records, posts, emails and files it rests
  on sit as chips under its question, each web chip showing the site it opens, and a card that
  says nothing was found shows where the team looked. They stay on the card in its history.
  Michael's replies and standups link what they name the same way, and Michael fixes any card
  that doesn't.
- A file you asked to change opens on the new version: the team member changes the file itself and
  moves the earlier wording to Earlier versions, do not send, at the end.
- An Ask me card about an email links that email, even when a teammate did the rest of the work,
  and Michael fixes any card that doesn't. A card that points to a file is a short summary: the
  result in bold, at most three figures, one to a line, what needs you, then the file. Amounts
  read as plain text.
- Ask Michael anything from the Talk to Michael box: he answers in a conversation that opens above
  it on your latest question, with older ones folded behind Show earlier, and each question shows
  where it stands until it is answered. Waiting for you, and the red count, take you to Michael's
  question back with your reply started. Scheduled outcomes, such as a
  weekly summary, arrive on Ask me as quiet Report cards you clear with Got it.
- Anything a team member finds for you reaches Ask me, never only a line in a report: things only
  you can do wait on a card until you press Done, and notices with real stakes (money, a deadline,
  a customer waiting, a platform rejecting something, security or legal) show as notices. Routine
  email stays with the team. "Don't show me these" on a notice stops that kind, and after you
  clear three of one kind with Got it, Michael asks whether to keep showing them.
- A new version of the app, or a case study prepared in the background, arrives as a card from
  Michael on Ask me and stays until you act on it or choose Later.
- A row of department chips on Ask me shows only one team's cards while you focus, say finance
  or IT: it keeps Michael's own cards in view, says how many others are waiting, and marks a
  team whose new card arrives meanwhile. A Company foundations question files under the area
  it is about. Email approvals, schedule changes and Work style updates fold like questions,
  one card open at a time.
- When Claude Code updates underneath your team, Michael says so on Ask me, with Close office and
  reopen to switch everyone over or Later; no chip or popup in the corner.
- Answer an Ask me question with a file: paste a screenshot into the answer box, drop files on
  the card, or use the paperclip. Michael asks you to attach what he needs right there, and the
  question he asks for an option stays readable above the box while you type.
- Each team member works within its role: it does what its role covers, does its part of a mixed
  job and hands Michael the rest, and gives back what is outside its role untouched. When work
  needs a fact it doesn't have, it asks every teammate whose role could know before Michael.
- Records follow roles: Sales keeps the customer list, Marketing the customers you may reference,
  Finance who owes whom. When no one's role covers a job, Michael asks you to give it to someone
  (a link opens their job), hire (a link opens Add agent on the right card) or drop it. He never
  does a team member's work himself, unless he is the only one in the office.
- A customer's complaint or praise, and a new customer, supplier or debt, reach Michael, who
  passes it to the role that keeps that record.
- Company foundations hold your rules and where things live, not lists that change every week:
  who our customers are today, who owes whom and the supplier list are retired into the records
  of the roles that keep them. A team member who can reach a connected system can say where a
  record lives from it; your own answer always stands.
- On Windows, a team member's shell command that names another member's folder is refused.
- Team members save files only in their own folders, and a team member whose safe setup could not
  be written does not start. When Michael stops at a permission prompt, the app restarts him, and
  you hear about it only if it happens again.
- Only Michael sends you desktop notifications. Talk 1:1 with any team member when you want to.

### 2. Hire the right person in four steps
- Who, Job, Role, Finalize. Pick a character from The Office and they bring a real job: the one a
  teammate already does, the one written for your kind of business, or any job from another
  business. Or write a new one.
- No two teammates do the same work. The app checks every new job against the team by what each
  one handles; an overlap has to be tied to its own mailbox or topic before you can hire.
- Describe the job once, in your own words, and see it written out before you hire. The app turns
  it into the agent's instructions.
- Change any job later by saying what should change in Edit agent. You see the steps as it works,
  then exactly what changes, before anything is saved, and Undo puts it back.
- A job change is never blocked by an overlap. When it adds work a teammate already does, the
  preview says so and you can explain how they split it: the app writes the handoff Michael routes
  by ("technical questions go to Nick") and shows it on the teammate's side. A change that adds
  tracking asks where the numbers live when the job doesn't say.
- A new hire's one time first job is a card Michael hands out, not a line in their work style.
- Every hire gets its own private folder and starts working.
- Delete a team member for good from the Danger zone in Edit agent: they stop, their schedules
  pause, work they took goes back to the teammates it came from, and Michael gets their open
  cards to hand on. Michael, his assistant and Pete can't be deleted.

### 3. A mailbox for every job
- Connect as many mailboxes as your business runs on: Gmail or GSuite (one choice, they connect
  the same way), iCloud, Yahoo, Zoho or any IMAP mailbox. Passwords stay encrypted on your computer.
- Setting up Gmail or GSuite is three numbered steps, each with a button that opens the right Google
  page on your account: turn on 2 Step Verification, create an app password, paste it. Typing your
  normal Google password says so in plain words.
- A mail server that isn't encrypted from the start must switch to encryption before the app sends
  the password. One that can't is refused, and the mailbox says so in plain words, with the
  encrypted port to use instead.
- Give each team member the one mailbox that fits its job: the Admin watches the CEO's inbox,
  Support answers support@, Sales follows up from sales@. One team member per mailbox.
- Choose Can send, Send on approval or Draft only for each one; a newly added mailbox starts on Send on approval. Send on approval puts each email on Needs you to edit and approve; the team member then sends exactly what you approved. Can send never puts an email on Needs you, and moving a team member to it hands back the emails still waiting there, unless it sends only from a mailbox nobody on the team watches right now. A team member can't reach a mailbox you didn't give it.
- When you keep approving the same kind of email unchanged, the team member can offer to send that
  kind without asking. You tick it on the card and can revoke it on its Access tab; a separate quick
  check reads each such email first, and anything that doesn't fit comes to you.
- Let one more team member send from a mailbox without reading it (Only send email), with its own Sending choice: Sales sends outreach from the CEO's address while the Admin keeps that inbox.
- Giving a team member a mailbox asks one plain question, Read and answer email or Only send email,
  with a short line under each. Only send waits until someone reads that inbox, and with one mailbox
  the app picks it for you.
- The Executive Admin keeps the inbox at zero: every email is routed, tracked, filed or cleared and
  leaves the inbox. Archiving, marking read and marking junk never delete anything.
- Keep mail in the inbox, a switch on each mailbox: the team labels each email it deals with and
  marks it read but leaves it in your inbox, and the app remembers what is dealt with so nobody
  answers an email twice.
- See the email a question or a reply is built on, as it came: an Email chip on the card opens it
  in an office tab, straight from your mailbox, even after it was archived. Opening it never marks
  it read or moves it, pictures from the web stay hidden until you show them, and Gmail mailboxes
  get Open in Gmail. A click on one of its attachments opens a read only copy in its own app;
  programs, scripts and other kinds the office doesn't take in stay in your mail app.
- A team member saves an email attachment to Email attachments in its own folder and reads it
  there. Programs, scripts and archives are refused, and what is saved is marked as a download and
  never run. A teammate who needs the file asks for it, and the app copies it across, so nobody
  opens another member's folder.
- A team member attaches files from its own folder, or a folder you named for its job, to an
  email it writes, as its Sending allows: on Send on approval the card lists each file with the
  folder it came from, opens it in its own app, and lets you take one off before you approve.
  The app reads each file inside the member's own folder walls and sends the copy it took then,
  so a file changed later never goes out in its place. For a file a teammate keeps, the member
  asks that teammate, and the app copies it into the member's From teammates folder to attach.
- When an email tells someone the office will do or send something later, Michael keeps a card
  for each promise once it is sent, until the follow up goes out. An email waiting on Ask me lists
  what it promises.
- WhatsApp Business through your own Bird account, and you keep the WhatsApp Business app on your
  phone. The team member you choose reads new chats when a customer writes and suggests replies on
  Needs you, each with Send from the office or Copy to WhatsApp to send it from your phone; the card
  closes when your reply shows up from either place. Message text stays in Bird. Connect WhatsApp in
  Settings unfolds the steps, each with a button to the right Bird page.
- The office floor shows who handles each channel. Mailboxes stand as posts at the front edge and
  WhatsApp as a phone stand, in the colours of the member who checks it. One member's channels
  stand side by side with one tag (support@, WhatsApp, Kelly). Reading a chat or suggesting a
  reply lights the phone and sends a speech bubble along its wire; a broken one turns coral with
  Fix. The member's profile lists WhatsApp under Uses.

### 4. Jobs on a clock
- Each team member's schedules sit on its Access tab. Name the job ("Check the support
  inbox"), when, and its focus area, what to concentrate on each run; it does the job the way its
  work style says. A new hire can arrive with its jobs already set, like Inbox to zero.
- One job can run at several times: every 2 hours on weekdays between 8 and 6, plus 2 pm at weekends.
- Run now sends a job at once, exactly as its clock would, so you see it work without waiting. A
  job at set times keeps them; a job that runs every few hours counts again from the run.
- Closing time pauses the office; opening it runs a missed job once, never a backlog.
- When a job's run goes wrong, say so: "Went wrong" under the job's last run (with a line on what
  was wrong, if you like). Michael compares it with an earlier run of the same job that went well
  and suggests a change to the member's work style in Pulse. Review the change opens Edit agent
  with it typed in; nothing changes until you Apply, and Undo puts it back. For members on Claude.

### 5. Memory that gets better
- Each team member keeps a short list of lasting notes: your preferences and corrections, facts it
  looked up, where things live, and the steps for jobs it repeats. A background tidy up merges and
  updates them instead of letting them pile up.
- Your answers to its questions go straight into its memory, so it doesn't ask again.
- Every note says what showed it: a source and date, a card, a file. The Memory tab shows it behind
  an info icon. When two notes disagree, your word wins, then the note with something behind it,
  then the newer one.
- Only you make a note "from you": your Ask me answers, your email decisions and what you tell
  Michael in the dock are kept by the app where no team member can write, so a member's own note
  can never pass for yours or undo yours.
- Each team member's memory is its own. Nobody, Michael included, reads or searches another's
  notes: to learn what a teammate knows, they ask that teammate, and Michael reads the task board
  and the work each one hands in. On a Mac, Claude members' shells are walled off from each
  other's notes too.
- Reset memory in Settings gives the whole team a first day again without losing the office:
  every member, Michael included, forgets its notes, its conversations and the messages it
  handled, then the app restarts. The team, cards, waiting messages, schedules, settings and
  company knowledge stay.
- Company profile and company knowledge (Word, Excel, PowerPoint, PDF, and scans or photos on a Mac or a Windows PC) are
  shared with the whole team, searchable by meaning. Settings lists every document; open one in
  your own app, save it, and the team searches the new version.
- Company foundations: one document of what each job needs to know about your business (who you
  sell to, how you sound, your financial year), filled by you, the company profile and what the
  team learns. When work needs an empty answer, a card on Needs you asks you once; answer it in
  words or with a file, which the app checks fits the question before the team can read it.
  Lists (what you sell, customers, competitors, where money moves, who owes whom, the team,
  systems, suppliers) stay open until you save the whole list. What the team's work saw that a list
  lacks waits on its card to add, mark Not ours or decide later, and the money, systems and team
  lists come back to be confirmed after a while.
- Business dictionary: what words mean in your business, how they relate and the rules that
  hold, built from what the team learns as it works. The team proposes only what passes four
  checks: not a value (those stay in Company foundations), a named need, a meaning that is ours
  rather than every business's, and seen in more than one piece of work. Each one comes to you as
  a card on Needs you with why it is needed, who said it and their exact words; nothing goes in
  until you approve, edit, merge or reject it, and your reasons for turning one down teach the team. The team works only from your approved copy, and you can add, rename,
  merge or retire items in Settings. Your own values (such as your financial year) stay in
  Company foundations; the dictionary says what the words mean.

### 6. You stay in charge
- When you ask for changes to an email, a post or a quote, you see the changed version before it
  goes. The choice reads "Change it, show me again", and a yes covers only the version you saw.
  Michael rewords any choice that would send your changes without showing you again.
- Pulse counts only the office's own share of a Claude plan: its work at the plan's rate, learned
  from the plan's weekly usage meter, so your other Claude use is never charged to the office.
- Opening the app is clear: a team member counts as in as soon as they have started, and the card
  shows a running clock and who is slowest, or who has gone quiet. The floor and Ask me wait until
  everyone is in, at most 70 seconds.
- Gmail, Calendar, Drive, Docs, Sheets and Slides on as many Google accounts as you like, through the
  app's own sign in (Settings, Connections, Google) with a free Google key of your own. Every account
  is for the whole team but Research. The team reads, writes and leaves drafts; it never sends,
  shares, invites or deletes, and outside text is screened as with email.
- GitHub through the app's own GitHub integration: connect GitHub on its own line in Settings, Connections, with a token from any
  GitHub account, limited to the repos the team may use, then give it to a member. The app keeps the token, and the member
  reaches GitHub without ever seeing it. Under GitHub on a member's Access tab, add the repos they may
  use, each as Pull only, Pull and push, or Push on approval. Pull and push writes only to agent/
  branches and opens a pull request; merging stays yours, and the merge is what goes live. Push on
  approval holds every write on an Ask me card, with the repo, a Public or Private badge, warnings and
  the files, and lets it run once when you approve. A change to how GitHub runs your site (.github/)
  always waits for you, and your own GitHub, git, npm and Claude login files are walled from every
  member. When work needs GitHub, Michael points you at this integration, never at Claude's GitHub
  connector. Team members also hear which other Claude connectors they could ask you for.
- Connect any MCP server with a token: add it under Other services in Settings, Connections, with its address and token; the app
  keeps the token, and team members you give it to reach the server without ever seeing it.
- Give one team member access to one outside service: a custom REST integration reaches only the
  members you name on their Access tab, at Read only or Can change. A new one starts with nobody,
  taking access away holds on the next call, and the app keeps the key. A connection can hold one
  saved call, so the member sends only its words. For members on Claude.
- Email goes only through the mailboxes you connect in the app. Gmail, Outlook and other mail on
  your Claude account never show as connectors, and no team member can use them.
- Spending money, deleting things and anything public come to you first, on the Needs you board.
  While anything waits it stays open; when nothing at all waits it gets out of the way and the
  office fills the window. Minimize it to a slim strip on the right edge, so a report or email in
  a tab reads at nearly the full width: the strip keeps the count in sight and opens the column
  again with one click. The coral Needs you button in the top bar hides while the column is on
  screen.
- Private folders: each team member opens only its own; Michael can read the team's work but not
  change it. Enforced by Claude Code's sandbox on a Mac. On Windows, the app checks Claude's file
  tools, but shell commands are not limited yet.
- House rules for every agent: say where a fact came from, say when it doesn't know, never make up
  people, customers or quotes. A looping agent is steered, then held, then stopped.
- A team member stuck on a prompt only a person could answer is restarted by the app, never
  handed to you for a 1:1. If the restart does not take, or it happens again within half an
  hour, Michael moves their work to a teammate and tells you once.
- One team member on the internet: Pete, the Research team member, is the only one who opens web
  pages or searches, in every office. A trust layer checks every message to Pete against the kinds
  of data you keep private and cleans Pete's answers. Pete is off until you turn them on, and sees
  none of your files. On a Mac nobody else's commands reach the internet.
- Allowed: in Settings, Research and privacy, list your business's own public names and
  links, and the privacy check keeps them as written in questions to Research. When the check
  keeps words back, an Ask me card lets you allow each one or keep it private, then asks again. Passwords and
  keys never go through, whatever the list says.

### 7. An office you can watch
- A pod for each department around Michael's glass office, each with a plate in front of the
  chairs naming its department (Finance, Sales, HR and so on), and every team member with a
  signature prop on their desk and as their avatar. The monitors are clear glass, tinted with
  scrolling lines while someone works. Desks light up as team members clock
  in and go dark at closing time, envelopes fly between pods as work moves, and idle teammates
  trade lines across the office by paper plane. Your message to Michael flies to him as a paper
  plane too.
- A new office's first launch shows what it is setting up, step by step: Michael in, the team in,
  schedules set, first tasks handed out, then "All set". A short tour points at your team, Talk
  to Michael and Needs you, and Michael leaves you a "Your first minute" report on Needs you.
  It happens once per office.
- Every team member has a Profile, Access, Messages, Memory and Work tab written for owners, not
  developers. Views for the task board and for who talks to whom, over any time from the last hour
  to the last month.
- A person's panel and Edit agent open wide in the center of the window for long reading and
  writing, and leaving Edit with unsaved changes asks first.
- When a team member's AI engine stops reporting to the app, Needs you says so with Restart.
  Michael restarts one that never checked in once on his own, its mail goes to him until it
  reports again, and where nothing else guards its files its terminal is stopped until you
  restart it.
- Pulse shows what the office got done and what each team member costs, as pictures:
  recommendations first (a schedule that mostly finds nothing to do, or a member whose work would
  suit a lighter model), each with its numbers and applied only by your click, with Undo; what got
  done and who did it; Kept safe, what the trust layer kept off the internet, the web answers it
  cleaned of instructions to AI agents, anything held because it could not be checked (open it to
  see what each one was, when and why; open the questions or answers to see each one as written
  and as it went out, with what was taken out marked), and the
  steps your settings stopped; Learning, what the team learned in the period and whether it asks
  you less; your plan use and your time; and Team at work, how busy each member is next to the
  others, and what their work costs. On a Claude plan, costs are the plan's real price
  (found in your Claude account, or the price you set in Settings) split by each member's share
  of the work, with the pay per use figure one click away. Pick Today, This week or This month,
  and turn on Compare to see each figure next to the same days of the day, week or month
  before. It fills in the weeks before it started from what the office already keeps, so it
  never starts at zero.
- Pulse says how long the office ran in the period and how much of that you were away. Time the
  computer slept or the office was stopped (plan limit, no credit, sign in failed) doesn't count.
- Costs are worked out at each Claude model's own list price: each Opus, Sonnet and Haiku has its
  own.
- Get featured on our website: Pulse builds a customer story page of your office, laid out like a
  landing page. A headline built from a number Pulse counted, a snapshot of your business, a band of
  results with what the team cost, how the work went before, a chart of how your office is set up
  (you, Michael and every team member with their jobs, times, tools and count), the hours the
  office worked while you were away, and a closing call to action. The page is in your brand: your
  logo large in a hero of your colour, read from your website (SVG logos too), and every number
  comes from Pulse. It opens as a tab beside your other tabs, and the page is the app's own,
  written from your office's figures for the last 30 days, with nothing to change by hand. Send it
  to us from your own mailbox as a web page with a PDF copy, or save both. After a month of work,
  Pulse invites you once.

### 8. Built for small business owners
- Setup by kind of business: restaurant and food, retail, professional services, home services,
  SaaS and consulting, or anything else. Each comes with a suggested team.
- Setup and the company profile save typing: address suggestions from OpenStreetMap as you type
  the street, business hours set day by day, languages served and currency picked from a list,
  and one field per social link with the site named. Team setup shows the members side by side
  and asks for one office folder.
- Runs on your computer with the Claude plan you already have. Plain words, no developer settings.
  A Windows 11 (x64) build ships with every release.
- Run two separate businesses on one computer, such as a bakery and a real estate agency. Each
  keeps its own settings, saved passwords and keys, files, history and, if you choose, its own
  Claude account. The business name in the top bar switches between them: the open office closes
  properly first, everyone finishing or handing off their step, then the other opens. The business
  you are not in waits: its mail and schedules run again when you open it.
- Add a business from the top bar or Settings while the open one keeps working. Setup opens over
  the office, the new business's folder is named after it, and Back to the office keeps what you
  typed for later. Settings, General lists every business with Open, Find it for a folder that
  moved, Remove for a setup never finished, and Remove for good, after a confirm, for a business
  whose folder is gone.
- Back up everything on this computer to one file and restore it on a new one: every business with
  its team, memory, tasks, history, knowledge, settings and the team's folders. Saved passwords and
  keys are locked with a backup password you choose. Restore from Settings, General, or from the
  first setup screen of a new computer, then sign in to Claude again.
- When your Claude plan reaches its usage limit, the office takes a break. Ask me, the top bar and
  the floor say when work starts again. Nothing is typed into a Claude terminal meanwhile, and
  scheduled jobs still go out on time and wait in the inbox. At the reset the team carries on by
  itself.
- Setup ends on Get Michael ready: it installs Claude Code and signs you in where you can see it,
  or takes an Anthropic API key instead. Skip it, and Ask me keeps a card until Michael can start.
  Settings, Agents shows how the team signs in to Claude and changes it: a new key, your Claude
  account in place of a key, or a key in place of the account.
- If your settings file was damaged, setup says that is why it starts again and where a copy of
  the file was kept.
- When Michael or a card sends you somewhere in Settings, the words are a button that opens Settings right there, on
  the right group. If you ask for email work before email is connected, Michael's answer ends with Connect your email,
  then asks who on the team should read it, and does the job once you give it to them.
- Report a problem sits in the top bar on every view, hard to miss. One click opens a bug report
  with the app version and your system filled in, and saves a picture of the window in your
  Downloads, ready to add. Help, Report a problem does the same. Reports are public, so the hover
  text says to check the picture first. It also lists your office's recent automatic reports, so
  your words can be matched to them.
- Failures the developers can fix in code are reported automatically: a crash, a team member stuck
  in a loop, a message that could not be delivered because of a bug. Each report is fixed fields
  only, with no names, messages or files, and anything you can fix yourself is never sent. Setting
  DO_NOT_TRACK stops it.
- Copy on every file that opens in a tab: an email draft or a blog post pastes with its headings,
  bold, lists and links into Gmail, Outlook, Google Docs or WordPress, and as clean words with no
  Markdown marks into a plain box such as LinkedIn. A spreadsheet pastes as real cells, a picture
  as a picture, and a part you select pastes as clean as the whole, in light or dark mode.

## Part 2: Every change, release by release

### 0.5.8 (2026-12-10)
- The office window opens even when antivirus or a sync tool holds one of its setup files. The
  failure is reported, and nothing is saved to the office's shared history while its list of
  private files is missing a rule, so your messages, crash output and Research's notes stay out.
- One member's outbox that cannot be read skips only that member; the rest of the team's messages
  keep moving.
- A failed automatic update download is handled once, including when the update check answers
  after its 30 second wait.
- Automatic failure reports name a Windows member's crash code, a Claude engine crash, the part a
  Work style answer left out, and the system call behind a file error with no other clue. A clean
  stop below a member's own crashed build stays a stop.

### 0.5.7 (2026-12-10)
- Google Calendar and Drive through the app's own Sign in with Google, on any Google account and as
  many accounts as you like, none tied to your Claude login. Members on Claude get them per account:
  Off, Read only or Can change for each service.
- Calendar tools list, read, find free time, add, change and delete events, answer invitations and
  add a Google Meet link. Drive covers files the office creates or opens.
- Calendar guests outside the business follow the member's email Sending choice: Can send invites
  them, Send on approval brings you a card listing who to add, Draft only leaves them off.
- Lines in events and files that try to steer a member go to Michael, once each.
- Settings, Connections opens with one Don't Be Michael connections group: Mailboxes, Google,
  GitHub, WhatsApp and Other services, each unfolding in place. A build without the Google key says
  so.
- If the Google sign in tab is closed, Reopen brings it back.
- Waiting for you in the dock, and the red count, open Michael's question with your reply started.

### 0.5.6 (2026-12-09)
- A card's check back time is a reminder, not a hold: an answer that arrives first makes the next
  step due at once.
- Members are told the office's own time in every wake and work order; a follow up promised for a
  later day waits for that day.
- The team starts a few at a time when the office opens: four at once for the first ten minutes,
  nobody waits more than three minutes, and Michael and your own messages never wait.
- A member only waiting on a slow Claude is no longer stopped as not reporting, for up to 30
  minutes.
- A reply card from a Send only mailbox links the email it answers, and the approved reply joins
  that email's thread when it is in the same mailbox.
- No memory gauge under members' captions; a member tidying its conversation says "Tidying up their
  memory".
- The Schedules screen opens with a damaged schedule; a member's panel stops saying Clocking in when
  the floor does; dictionary cards ask three items at a time; screen crash and Windows stall reports
  say more.

### 0.5.5 (2026-12-08)
- Michael starts on Windows again: every Claude member there gets its instructions through a file,
  since Michael's had grown past what a Windows command line holds.
- Hire checks and Work style rewrites answer properly on Windows: the question is typed as one line
  with its line breaks written inside it, and outside text never becomes part of Claude's
  instructions.
- No member files its whole inbox at once: each message is filed by name, and the app refuses a
  wildcard move of an inbox.
- A member doing real work is no longer stopped for writing fast; the speed limit holds back only a
  member writing with no sign of work.
- Haiku 5.5, Sonnet 5.5 and Fable 5.2 lead their groups in every model list; on a Claude Code too
  old for one, the member starts on the model before it.
- A member stopped on request is reported as stopped; one that tidies its conversation while idle
  stays idle; the business dictionary gets a fifth check; a link to a path with spaces opens in Ask
  me; a long member name reads whole in the person panel.

### 0.5.4 (2026-12-07)
- A new office's first launch shows what it is setting up: a checklist card with Michael in, the
  team in, schedules set and first tasks handed out, then "All set". A member who did not start
  shows with Try again, and the card always ends. A three step tour follows, once per office, and
  Michael leaves a "Your first minute" report on Needs you.
- Files attached to an Ask me answer or in Talk to Michael are copied into the member's own
  "From the owner" folder, and Michael sends them on with the work. Keys, login files and the
  app's private files are never copied.
- The team fills the business dictionary: the message rules show the format, Michael points
  members to it and never puts the app's own workings on Needs you, and an office the first ask
  left empty is asked once more.
- A busy member's floor card reads "No details yet"; Needs you's answer box says a question goes
  there too; a Michael whose engine never started gets his own card with Start again.

### 0.5.3 (2026-12-06)
- The office floor says who made it: By Vivek is lettered small on the platform's left side,
  mirroring the GAACC AI Labs mark across the front corner, and opens vivekkumar.ai in the browser.
  Resting the pointer on it shows Vivek Kumar.

### 0.5.2 (2026-12-06)
- Business dictionary: team members propose terms, relationships and rules from their work, each
  passing four checks, and each reaches the owner as a card on Needs you with the need, who said it
  and their words. The owner approves, edits, merges or rejects; the team works only from the
  approved copy, also in Company knowledge. Settings lists it, with add, rename, merge and retire.
  A learned Company foundations answer on a question the approved rules cover waits for Michael's
  check. The office floor shows each member's channels as one spot, with WhatsApp as a phone stand.

### 0.5.1 (2026-12-06)
- WhatsApp Business, read and suggest, through the owner's own Bird account: the member who holds
  WhatsApp is nudged when a customer writes, reads the chat and suggests a reply on Needs you with
  Send and Copy to WhatsApp. Guided Bird setup in Settings, Michael's setup answers, and Add funds
  in Bird when the balance runs out. A page that will not open shows its address.

### 0.5.0 (2026-12-04)
- A new install opened from Finder starts without an error before setup (issue 758): the git check
  uses a temp folder of the app's own until setup, cleared on quit and restart, and a check that
  could not run is no longer taken as git missing.

### 0.4.9 (2026-12-02)
- Ask for changes on an email card sends the email as the owner left it with the note: the team
  member keeps the owner's wording word for word, files taken off stay off, and a cleared subject
  or body is written anew as the note asks.

### 0.4.8 (2026-12-01)
- Close office is a button in the top bar (closing time, or a plain quit when nobody works). The
  Office open pill is gone; the top bar says Opening while the team clocks in, and the bottom bar's
  Next chip opens the Office schedule.
- A stop only the owner can fix (sign in, credit, Claude missing) shows alone on Needs you, with a
  line for the cards waiting behind it.
- Excel workbooks open as a table per sheet; long cells wrap and keep their row.
- Send buttons name the team member. Agents call the panel Needs you.
- Links open a member's Access tab or one of its sections; Michael links Settings first for a
  connector not yet connected to Claude.
- An owner only job gets three fixed choices, and no two options mean the same.
- Get Michael ready finds Claude under nvm, asdf, bun, pnpm or fnm, never spins on an install that
  never started, and offers Install.
- Only a member's own folder sends; a session belongs to the member that first recorded it.
- Contributor fixes: Tasks done after a quit (#737), run comparison transcripts (#739, #752),
  Research teammate questions across a quit and rechecks (#741, #754).

### 0.4.7 (2026-11-28)
- Keep mail in the inbox: a switch on each mailbox in Settings, Connections, Mailboxes, off by
  default. Archive labels (Gmail) and marks read instead of moving mail out; the app records what
  the team dealt with, so inbox searches show only what is left, and that mail stays left out after
  the switch goes off. Junk still moves out. Pulse says kept in the inbox.
- A quit or a reset stops the app's timed checks first, so it no longer writes to a closed database
  or types into a closed terminal.

### 0.4.6 (2026-11-28)
- A file you asked a team member to change (drafts, a plan) is changed in place, so Open on Ask me
  shows the version to look at; earlier wording moves to Earlier versions, do not send, at the end.
  A record a team member keeps still keeps its own history file.

### 0.4.5 (2026-11-27)
- What an email promises becomes a card: once the email is sent, Michael keeps a card for each
  promise until the follow up goes out. An email waiting on Ask me lists what it promises.
- Remove a finished business whose folder is gone, after a confirm, with its saved passwords, keys
  and history on this computer.
- A job update the job already covers says so with Got it; a failed job change says what went wrong.
- The file picker shows every file, so PDFs and documents attach again. The 1:1 window is as wide
  as the message box. The blog keeps only posts about using the app.
- Fixes: Pulse's Tasks done counts a card listed twice once; a business added over an existing
  office names it in its record (#738); a resumed setup never renames another business.

### 0.4.4 (2026-11-27)
- GitHub for team members: each repo Pull only, Push on approval or Push to the member's own
  `agent/` branches. Held pushes and changes under `.github` wait on an Ask me card with the real
  changes. Every tool call is checked against the repo's setting.
- Local git: with git installed, a member works in its own copy of a repo in its folder and sends
  only its committed branch; never a force push, never through a linked folder. Works on Windows.
- The privacy card decides each kept back item with one Done; Allow covers a whole site. Company
  profile's public details count as allowed, and an allowance covers only a whole piece.
- Report a problem: a short form in the owner's own words; the app fills in the version and system.
- App password steps for iCloud, Yahoo and Zoho mailboxes. The office log notes a settings move,
  a switch and a first open.
- Fixes: a hire from a link names its business; a background check gives up on a sign in screen;
  the Pulse backfill retries; Ask me counts only the cards it shows.

### 0.4.3 (2026-11-20)
- Two separate businesses on one computer: each keeps its own settings, saved passwords and keys,
  files, history, spend caps and, optionally, its own Claude account. The business name in the top
  bar switches; Settings, General lists every business with Open, Find it and Remove. A switch
  closes the open office first. Existing installs move their settings on the first launch.
- Add a business over the open office; Back to the office keeps what was typed.
- Back up everything to one file and restore it on a new computer, from Settings or the first setup
  screen. Saved passwords and keys are locked with a backup password; a restore writes only into
  the business's own folders and says when it stops partway.
- An Allowed list for the privacy check, and Ask me cards that offer to allow what it kept back.
- Address suggestions from OpenStreetMap, business hours by day, languages and currency from a list,
  one field per social link, Team setup four across with one office folder.
- Ask me shows three questions at a time. Pete waits while he starts. Closing time tells and reminds
  Michael once everyone confirmed, and Michael files only the messages he read.

### 0.4.2 (2026-11-17)
- A team member attaches files from its own folder, or a folder you named for its job, to an email.
  On Send on approval the card lists each file to open or take off. A file a teammate keeps is
  handed over into the member's From teammates folder first.
- A path check waits on the disk at most three at a time and never looks at a network path.
- Quoted text in the terminal that starts with a folder links the file inside it (#687).
- The failure reports promotion run tries a GitHub server error again.

### 0.4.1 (2026-11-13)
- Job changes, the hire check, writing a work style, the focus check and memory tidy work in every
  office: where Claude Code had never been opened in the office folder, they stopped at its "trust
  this folder?" question and failed. They now run in a folder of their own with their own Claude
  settings. A check that ends before answering says which question or error it stopped on.

### 0.4.0 (2026-11-13)
- Job changes, such as a better job description offered for a team member, and the other checks the
  app runs in the background work on every Mac: on a Mac whose Claude Code settings did not turn off
  its Bypass Permissions warning, they stopped at that warning and failed every time.

### 0.3.9 (2026-11-13)
- For a job that runs at set times or on chosen days, Pulse's Run less offers its own times
  thinned and Run more offers them filled in, ready to apply with Undo, in place of only opening
  Schedules. The new times count from when you apply them, and Undo puts back exactly what was there.
- After the Mac sleeps, a window stuck on the loading screen is noticed and loaded again.
- A link to a file whose path has spaces opens the file in a tab instead of showing the raw path.
- A job change that cannot work says why: Michael needs Claude or Codex for it, or Claude stopped
  before answering. It no longer says to try again for something a retry cannot fix.
- Clicking a path that could not be checked shows nothing, instead of another file with the same
  name. Saving an email attachment on Windows goes on to the next free name when the name is taken.
- Opening files named in a team member's text is safer on a Mac and on Windows.

### 0.3.8 (2026-11-11)
- Once every question is answered, Needs you shows one quiet line for your answers and one tip
  from Michael drawn from your office: the biggest weekly saving Pulse can apply in one click, or a
  connector you switched on that no team member uses yet. With neither, it shows what the team did
  today, in Pulse's words. Not now hides a tip for a week.
- Pulse's Your changes shows each change you applied on its own line, with what it set, about how
  much it saves or costs, and its own Undo. Run less never moves a schedule past the hour the
  prompt cache lasts.
- A draft's text to post is a box with its own Copy, and the file tab's Copy takes only that text.
- Ask me cards keep their sources under See full context, skip a file the question already shows,
  and link a record where the question names it. A team member that started with something
  missing shows a report card on Ask me, whatever the notifications setting.
- A lighter app: voice, webhooks, Slack, the History tab, the Skills page, the code editor, git
  views, focus mode, temporary helpers, release drops, usage stats and traces are removed. The Mac
  app no longer asks for the microphone.
- The app is English only. Every AI engine but Claude Code, Codex and Gemini is removed; a team
  member or Michael saved on another engine moves to Claude Code with its name, job, memory and
  folders. Setup and hiring offer Claude Code.
- The prompts you type to team members are no longer saved, and the ones an older version saved
  are deleted. Old webhook secrets leave your settings.
- The office floor never invents activity for real team members. A window whose code never starts
  is loaded again, up to three times.
- Contributor fixes: a cut or slow download ends within its time limit (#701), and text cut to fit
  never ends in half an emoji (#703).

### 0.3.7 (2026-11-09)
- An Ask me card shows what it rests on: the pages, records, posts, emails and files behind it sit
  as chips under its question and stay in its history, each web chip showing the site it really
  opens. A card that says nothing was found has a Looked in line naming where the team searched.
  Team members keep the link of everything their work rests on, and Michael fills in sources and
  links what his replies and standups name. The app lists for Michael any ask about something
  outside the office with no link, on older open cards too.
- A row of department chips on Ask me shows one team's cards at a time, say finance or IT. It keeps
  Michael's own cards in view, says how many others are waiting and marks a team whose new card
  arrives meanwhile. Cards stay white. A Company foundations question files under the area it is
  about.
- Email approvals, schedule changes and Work style updates fold like questions, one card open at a
  time.
- Answer an Ask me question with a file: paste a screenshot into the answer box, drop files on the
  card, or use the paperclip. The question Michael asks for an option stays readable above the box.
- A Work style update is worked into the member's own job instead of replacing it. Untouched lines
  stay word for word, and your current job wins a conflict. The card lists what it adds, changes
  (before and after, each changed word coloured) and removes, says when nothing changes, and asks
  you when a duty would clash with the job or make the role broader or narrower. Keep mine is on
  the card in every state, and deciding a newer update decides the older ones.
- Each team member works within its role: it does what its role covers, does its part of a mixed
  job and hands Michael the rest, and gives back what is outside its role untouched. When work
  needs a fact it doesn't have, it asks every teammate whose role could know before Michael.
- Records follow roles: Sales keeps the customer list, Marketing the customers you may reference,
  Finance who owes whom. When no one's role covers a job, Michael asks you to give it to someone
  (a link opens their job), hire (a link opens Add agent on the right card) or drop it. He does a
  team member's work himself only when he is alone in the office.
- A customer's complaint or praise, and a new customer, supplier or debt, reach Michael, who passes
  it to the role that keeps that record.
- Company foundations hold rules and where things live: who our customers are today, who owes whom
  and the supplier list are retired into the records of the roles that keep them, and new questions
  ask which customers you may reference and where debts are kept. A team member who can reach a
  connected system can say where a record lives from it; your own answer always stands. The
  Marketing and Sales Work styles keep the customer lists, offered as Work style updates.
- When Claude Code updates underneath your team, Michael says so on Ask me, with Close office and
  reopen or Later, instead of a chip in the corner.
- When Michael stops at a permission prompt, the app restarts him by itself, and a desktop notice
  tells you only if it happens again. Before, you were told at once. With auto mode off, his
  prompts stay for you to answer, as before.
- A team member whose safe setup could not be written does not start, and the office says so. Before,
  a Claude team member started without its settings.
- Team members' file tools save only in their own folders, so a file meant for your Desktop or
  Downloads is saved in the member's folder and named on the card. A Codex or Gemini team member
  writes only its own folder and the hand off folder, no longer the whole office folder.
- The office's own files are never written, moved or read through a link or a special file a team
  member left, and an unreadable team list is never saved over.
- On Windows, a team member's shell command that names another member's folder is refused.
- Knowledge search finds a plural or a tense from the word it comes from, never turns a word into
  another short word, and starts a passage on a whole word (#684). A leftover question and a Got it
  read the task board the way it is kept (#692). A team folder with a long path keeps its
  connection to the app (#691). Non Latin text from git is never cut in half (#700).

### 0.3.6 (2026-11-05)
- Asking for changes on an approval no longer sends the changed version unseen. The choice now
  reads "Change it, show me again": the team member makes the changes and brings them back, on
  the email card for a member on Send on approval and as a new approval for anyone else. Before,
  a team member allowed to send without asking edited and sent at the planned time. Michael now
  rewords any choice that would still send your changes without showing you again.
- An Ask me card about an email links that email, even when a teammate did the rest of the work:
  team members put the email's link in any message about it, and Michael asks for a missing one
  before the card goes up.
- A card that points to a file is a short summary of it: the result in bold, at most three
  figures, one to a line, what needs you, then the file. Amounts and account names read as plain
  text.
- A new version of the app arrives as a card from Michael on Ask me, with Later and Restart to
  update (or Download, for an install that can't update itself), in place of the popup in the
  corner of the office. Later puts it off for that version until the app starts again.
- A case study prepared in the background says it is ready as a card from Michael on Ask me, with
  View and Later, and stays until you open it or choose Later. Before, a popup in the corner left
  after 15 seconds.
- The case study opens as a tab in the top bar, next to your other tabs, instead of covering the
  whole office. Its page is the app's own: written from your office's figures for the last 30 days,
  with nothing to change by hand. You read it, then send it or save it.
- The Needs you column can be minimized to a slim strip on the right edge, so a report or email
  in a tab reads at nearly the full width. The strip keeps the count in sight and opens the column
  again with one click; a new ask makes it pulse instead of opening.
- The coral Needs you button in the top bar hides while the Needs you column is on screen, since
  the column shows the same count. It comes back on Tasks, Pulse, Who talks to whom and the case
  study, and whenever the column closes.
- A document a team member writes from an email or its attachment links its source: the original
  file it saved and the email, both a click away from the file tab. In an email tab, a click on an
  attachment opens it in its own app; programs, scripts and other kinds the office doesn't take in
  stay in your mail app.
- A question you leave unanswered, or answer "Not yet", is never just dropped. The team member who asked decides it: drop it, settle it, ask again now, or ask again later, however far off. Michael keeps that decision on the card, and a later one comes back at its time, even after the card is done. Ask Michael where a question went and he answers from the card's history.
- Anything a team member finds for you now reaches Ask me, never only a line in a report: things only you can do wait on a card until you press Done, and notices with real stakes (money, a deadline, a customer waiting, a platform rejecting something, security or legal) show as notices. Routine email stays with the team. "Don't show me these" on a notice stops that kind, and after you clear three of one kind with Got it, Michael asks whether to keep showing them.
- A Word document keeps its headings, bulleted and numbered lists and tables when the team reads
  it, so a copy a team member makes reads like the original, and a Word file in a tab shows
  formatted instead of as plain lines.
- No more "Data Access Blocked" notice from macOS when you make a case study or the office starts.
  Claude Code's Claude in Chrome is now off for the team and the app's background checks. With
  no saved setting it looked for its browser extension in Chrome's folder, which macOS blocks. The
  team could not use Claude in Chrome before either.

### 0.3.5 (2026-11-03)

- Get featured: Pulse builds a customer story page of the office in the business's own brand (its
  logo, SVG ones too, and its colour, or one the owner picks), with how the work went before, a chart
  of the office's setup (every member's jobs, times and tools) and the hours worked while the owner
  was away. It is prepared in the background, every number comes from Pulse, and it goes to us from
  the owner's own mailbox as a web page with a PDF copy.
- A custom REST connection can hold one saved call; the member sends only its words.
- Eight foundation questions are lists that stay open until the owner says that's all. Items a
  member's work saw wait beside the answer for the owner, and money, systems and the team expire.
- Members check each foundation answer before reporting and hand in what they hold; Research's
  answered questions are cleared by the app; Settings no longer shows Skills.
- Fixed: a first click on an email opens it; a sleeping Mac no longer holds a member back; a folder an
  ask names is a chip; Work style changes and hire checks read past small slips in the model's answer
  and report which check failed (#676, #677); a crash with no app frame says where it came from (#675).

### 0.3.4 (2026-11-01)

- Custom REST integrations reach only the members the owner names, at Read only or Can change, checked
  on every call. A new integration starts with nobody, and a deleted member's access is cleared.
- Team members save email attachments to Email attachments in their own folder and read them there.
  Anything from outside is marked as a download and never run.
- Teammates hand files over by asking. Only a file the app saved since it opened goes on, so after a
  restart a member saves it again first.
- Word, Excel, PowerPoint and PDF files open in an office tab, and a card that names a folder opens it.
- The dock folds older messages behind the latest exchange, and the unread count sits on the up arrow.
- A First task that cannot go on the board keeps the owner's words and Michael says so. A mailbox
  problem that could not raise its card tries again every minute.
- Contributors: terminal shortcuts on any keyboard (#657, #670), Pulse card history and long
  transcripts (#513, #612), a voice confirm that says no (#541), a slow login shell (#635), emails too
  long to send whole and money in a standing send (#630, #578), safer task board saves (#629),
  broker uploads and rate limits (#626, #614), hidden markers in outside text (#611), Michael's closing
  note and heartbeat (#560, #655), Research drops (#532), Ask me titles (#664), older Git (#523), and
  the engine table and shared test suite (#577, #579, #580).

### 0.3.3 (2026-10-30)

- Michael starts on an older Claude Code: the app writes only the hooks your version knows, and
  leaves the newer ones out if it cannot read the version, so nobody meets a Settings Error or
  Settings Warning. Before 2.1.118, a call the engine refuses shows as running until the turn ends.
  Before 2.1.78, or on a start where the version could not be read, the app does not hear of a turn
  cut off by the usage limit, no credit or a failed sign in, so that turn starts no office break.

### 0.3.2 (2026-10-30)

- Clocking in: a team member is in once they have started; the card shows a clock and who is
  slowest or has gone quiet; the floor and Ask me wait at launch, at most 70 seconds.
- Pulse: on a Claude plan, cost is the office's own work at a rate learned from the plan's weekly
  usage meter, never the whole plan. It reads Measuring until the rate is known.
- Email connects only through the app's mailboxes; mail on your Claude account is hidden and
  refused. A new mailbox starts on Send on approval, and the choice is one plain question.
- Setup has no Meet or folder step, and desktop notifications are on by default.
- If Michael stops, the floor says why with Start again. The app no longer passes an option your
  Claude Code doesn't know, and failure reports carry the cause.

### 0.3.1 (2026-10-29)
- An Email chip on a question, a Michael reply or a Send on approval card opens the email it is
  built on in an office tab, exactly as it came from your mailbox: subject, who sent it and who
  was copied, the email itself on a white page, and its attachments listed. Opening it never marks
  it read or moves it. Pictures from the web stay hidden until you click Show pictures, so the
  sender can't tell you looked. Gmail mailboxes get Open in Gmail.
- A choice that needs your own words, like "Send with my changes", asks for them when you pick it,
  and Reply waits until you write them.
- Automatic failure reports carry the facts that tell one cause from another, still closed values
  only: the engine's version, which kind of team member it was, and for a stuck team member the
  breaker's limit and where it came from and the HTTP status numbers of its errors.
- An approved forward or attachment still goes out after its email was archived.
- A team member's folder in Dropbox, Google Drive, OneDrive, Box or iCloud Drive on a Mac keeps its
  privacy wall, and Michael's folder can live there too.
- A team member whose name has a space or a comma shows in Pulse and in what the office spent.
- A breaker limit of 0 means the default; a team member that got through after a few errors from
  Claude is no longer stopped for them.
- Two team members can no longer reply to each other forever; a big save or a long paste still
  reaches the app; a webhook you switch off stops answering at once.
- Pulse counts a stop at the Max turns limit under Steps blocked.

### 0.3.0 (2026-10-28)
- Settings, Agents shows how the team signs in to Claude, your Claude account or an Anthropic API
  key, with Change key, Use a Claude account or Use an API key. An office set up before skips
  setup, so this used to show nowhere.
- Out of credit on an API key, the stop card adds Change sign in, for a new key or your Claude
  account.
- A new sign in restarts the running team on it at once, each member picking up where it left off,
  and a stopped office checks again. Signing in to an account moves the team off its key only once
  the sign in finished.
- An update the Mac refuses to install offers the manual download instead of the same Restart to
  update again and again. Macs on 0.2.5 or older download the new version by hand once.

### 0.2.9 (2026-10-28)
- Failures the developers can fix in code report themselves: a crash, a team member's terminal
  ending abnormally, a router or hook failure, a team member stuck in a loop. Each report is fixed
  fields only, with no names, messages or files, kept on your computer and filed to a private
  repository, then copied field by field into a public issue. Anything you can fix yourself is
  never sent, and DO_NOT_TRACK stops it.
- Report a problem lists your office's recent automatic reports, so your words can be matched to
  them.
- Home and Manager setup text is 14px or more (#416, contributed by @glenmiracle18).
- Hidden Claude calls start on Windows when the Claude path has a space (#426, contributed by
  @theshloksschauhan).

### 0.2.8 (2026-10-27)
- Copy on every file that opens in a tab: a draft pastes with its headings, bold, lists and links
  into Gmail, Outlook, Google Docs or WordPress, and as clean words into a plain box such as
  LinkedIn; a spreadsheet pastes as real cells and a picture as a picture.
- Report a problem sits in the top bar on every view, in place of the Beta pill: a prefilled bug
  report and a picture of the window saved in Downloads.
- Places in Settings named by Michael or a card are buttons that open Settings on that group. Email
  work asked for before email is connected ends with Connect your email, then who should read it,
  and Michael does it once that is set.
- Add a whole folder from a Company foundations card, picked or dropped: nothing is copied, the
  answer names the folder, and the team members whose job uses that question can read it, read
  only.
- A file you open while the conversation with Michael is wide shows in the middle, with the
  conversation waiting at the side; closing the file brings the conversation back.
- Pulse's Early look shows the four things it watches: schedules finding nothing, schedules with
  more to do, a cheaper model and a stronger model. Recommendations start folded.
- Gmail and Google Workspace are one choice, Gmail or GSuite, set up in three numbered steps with
  buttons that open the right Google page.
- Contributor changes: rules that survive a long run on Codex and Gemini, Max turns per run that
  really caps a run, more webhook asks held for approval, a safer shared hire, Company profile
  saving, office pack windows checked, mailbox ports, terminal pastes, the Git graph, links with
  spaces, Ask me headlines and skill descriptions.

### 0.2.7 (2026-10-26)
- Every memory note says what showed it, shown behind an info icon on the Memory tab. Your Ask me
  answers, email decisions and words to Michael in the dock are kept where no team member can
  write, so only you make a note "from you"; your word wins a disagreement, then evidence, then
  the newer note.
- Went wrong under a scheduled job's last run: Michael compares it with a run that went well and
  suggests a work style change in Pulse, applied only when you Apply.
- An overlap never blocks a job change; explain how two members split the work and the app writes
  the handoff Michael routes by, shown on the teammate's side too.
- Pulse says how long the office ran and how much of that you were away; costs use each Claude
  model's own list price.
- A mail server not encrypted from the start must switch to encryption before the password; a
  shared hire's turn limit can only lower your cap; a voice confirm naming someone else cancels.
- Contributor fixes: Pulse's plan bar after a reset, no error storm while the office is stopped,
  a copied hire's starter jobs come switched off, overnight card steps reach their person, an
  approved reply survives archiving, cost records in the app's own database, and fixes on Windows,
  voice, files and panels.

### 0.2.6 (2026-10-23)
- Change a team member's job by saying what should change: Edit agent shows the job in plain
  words with one box, then the steps and the new words as they are written, what changes and the
  whole new job, before Apply. Undo puts it back. A clash becomes one question whose suggested
  answer keeps your approvals; an overlap names the teammates; one time work goes to Michael.
- Hiring asks what the new person will do once; a pack update keeps your earlier changes.
- Add a file right from a Company foundations card, pictures included: it is checked against the
  question before it joins company knowledge, and nothing of it stays in Claude's history.
- Settings, Access, the Command Center, the company profile, the schedule editor and Add a mailbox
  share Edit agent's panels and labels. Edit agent shows scheduled jobs as their own group.
- A mailbox check that times out tries again by itself; a recovered stuck member is reported to
  Michael; the office floor carries the GAACC AI Labs mark.
- Messages typed into a team member's terminal and the app's background checks drop hidden
  control characters first. The Mac release is signed with the owner's own Apple team.

### 0.2.5 (2026-10-21)
- Reset memory in Settings: every member, Michael and Research included, starts on its first day
  again while the office stays. Notes, recorded conversations, handled messages and Claude Code's
  notes for each working folder go; the team, cards, waiting messages, schedules, settings and
  Company knowledge stay. Members' notes are no longer kept in the office's history.
- Pulse lists the emails organized in a period: subject, sender, where each went and who moved it.
- The Tasks board has search and filters, and says when it shows only some tasks.
- A member waiting at a permission prompt is never typed into while a helper it started works,
  and every file chip in a message opens.
- Contributor fixes: Pulse can say why a number looks wrong, Ask me answers reach notes before
  Michael is told, starter jobs for a member with no schedules, card numbers beside an expiry
  caught, Windows office restore with letter case, terminal zoom, quoted Claude paths, knowledge
  search ranking and closing time messages.

### 0.2.4 (2026-10-20)
- Company foundations: one document in company knowledge with plain questions for each job, one
  answer per shared question, in step with the company profile. Work that hits an empty answer
  raises one card on Needs you; answer it, have the member draft it, or put it off a week. Pulse
  shows the jobs that hit an empty answer and a Foundations count under each member.
- Settings lists every company knowledge document with Open in your own app; a save there is read
  in again. Company knowledge and search by meaning have no switches, and search by meaning
  follows your edits.
- Pulse folds quiet tiles into chips and, in the first two weeks, shows what it sees so far.
- A file an Ask me question names without its ending opens from its chip.
- Contributor fixes: scans and photos read on Windows, a lost answer to Michael sent again, a late
  restart reported, Pulse buttons, its backfill on open and stale cost totals, bounded hook counters.

### 0.2.3 (2026-10-18)
- The office opens with a Clocking in card over Michael's desk: how many are in, who is still
  coming, then Everyone's in or who hasn't clocked in after a minute. The clock pill says Opening.
- Waiting cards come back: a check back time per card (a date named, the member's judgement, else
  three business days), one Follow up due note to Michael, a gone quiet list, and after two follow
  ups with no reply a question for you on Ask me.
- Pulse's Learning card lists its notes, counted when a note is added.
- Needs you says when a team member stops reporting to the app, with Restart; Michael restarts a
  member that never checked in once. Each member's notes, inbox and hive folder are its own.
- A person's panel and Edit agent open wide; Pulse has Today, This week and This month with
  Compare, and lists what the privacy check did.
- Closing time doesn't wait on a member that isn't reporting. The app's own notes to Pete are not
  questions. The app makes every message's id and time.
- Run a scheduled job now, file chip actions, a Codex context gauge, connected apps waited out when
  they rate limit, and about 40 more contributor fixes and translations.

### 0.2.2 (2026-10-16)
- Pulse, a new tab beside Tasks: recommendations to save (a check run less often, a lighter or
  stronger model) applied only on Apply and undone with Undo; what got done; what was kept safe;
  what the team learned and whether it asks you less; what was spent and your time; and Team at
  work. It fills in the eight weeks before it started. On a Claude plan, cost is your plan's real
  price split by each member's share of the work, with a price you can set in Settings.
- Ask me cards with choices as rows to pick and a line per question; you never have to answer
  every question, and what you leave blank goes back through Michael to whoever asked.
- Delete a team member for good from the Danger zone in Edit agent.
- Every office on the floor names its department on a plate, and the desk monitors are glass.
- A team member stuck on a prompt is restarted and told to carry on, never handed to you.
- Hook events carry a secret for each start, so a frame with no secret or an old one reaches
  nothing (issue #61).
- Pete's privacy check answers at launch, Pete no longer stops on permission prompts, and the app
  never answers a permission prompt for an agent.
- Six contributor fixes: Yesterday across clock changes, release notes with &, <, >, a damaged
  pause notice, close button feedback, a street address example and more local currencies.

### 0.2.1 (2026-10-14)
- Reset & start over starts truly fresh: it erases everything the app made for the office (the
  team, memory, settings, Memory & Knowledge, saved keys, history, agents' worktrees) and keeps
  your team's folders, your own files and your Claude sign in.
- Michael hears every message the privacy check keeps from Pete, with who, what, why and what to
  do next; a check that could not run says so instead of asking for plainer words.
- An Ask me card that needs you to sign in, accept terms or pay on a website links straight to it.
- In the communication only mode, a webhook message skips your approval only when it is one short
  plain status question; a label or a title can't skip it.
- Pete joins the office's idle chatter with lines of his own and a first day welcome.
- A new, retimed or turned on schedule waits for its next time instead of running at once.
- About twenty contributor fixes: documents read in their own process, PDFs up to 500 pages,
  Excel files from business systems, skill installs, setup retry, Ask me headlines, dark mode
  warnings, and more (CHANGELOG).

### 0.2.0 (2026-10-13)
- Pete, the Research team member, is the one way to the internet in every office: nobody else
  opens web pages, searches or, on a Mac, reaches the internet from a command. Off until you turn
  them on in Settings, Research & privacy, or in the setup Team step; renamable; their own face.
- A trust layer checks every message to Pete against the kinds of data you mark private (passwords
  and keys never go), cleans Pete's answers of instructions, and flags a steering answer to
  Michael. A change to your privacy settings applies at once.
- Pete sees none of your files, the task board, memory or company knowledge, and the app treats
  what Pete writes in their own folders as untrusted.
- The office stops when your Claude account runs out of credit or its sign in or key stops
  working, and says why, with Add credit, Sign in or Change key.
- Links name the site or app they open; web and mail links in replies open with a click. Search
  the task board and filter it by team member; a task's questions show newest first.
- Michael hears when the safety brake holds a team member back; a crash shows a recovery screen.
- About sixty contributor fixes: Windows paths and starts, mail speed and errors, closing time,
  dark mode colors, file tabs, names with underscores or two dots, and more (CHANGELOG).

### 0.1.9 (2026-10-11)
- Michael alone writes the task board. Team members file what their work needs once, in a queue
  only he sees, and tell him when their work moves; he works the queue in filing order.
- A card is one activity's needs: its questions for you are one numbered ask, answered together,
  and a part left unanswered comes back. Questions for you and for someone outside the office go
  on separate cards.
- Done is final: only you take a card out of Done, into To do, with a short reason. A card an
  agent reopens or deletes is put back as it was, and Michael is told.
- A To do card can carry the time its next step is due. Its person is reminded at that time, also
  after a restart, and Michael hears once if the card is still in To do four hours later.
- Cards carry no running notes, routines on a schedule get no card, and a card never waits on its
  own person.
- Team members hear when the house rules change, and reports read in plain business words.
- Closing time switches to the office floor and its still working count is a button with one
  scrollbar; a Markdown report fills its tab; file chips sit in their sentence; the way back to
  your conversation with Michael stays beside the message box.
- Contributor fix: a webhook body that cannot be read is logged with the reason.

### 0.1.8 (2026-10-11)
- Office break: when the Claude plan reaches its usage limit, Ask me, the top bar and the floor say
  so and when work starts again. Nothing is typed into a Claude terminal meanwhile; scheduled jobs
  still go out on time and wait in the inbox. At the reset Michael is told, and the team members
  who stopped mid task carry on once a turn goes through.
- Files Michael names in replies, Ask me cards and tasks are chips. Markdown, text, JSON, CSV and
  pictures open in an office tab that refreshes on change; PDF and Office files open in their own
  app. Only files in the office and team folders open.
- A Done card shows the first line of Michael's result; the owner's message flies to Michael as a
  paper plane; setup says why it starts again when the settings file was damaged.
- No team member, Michael included, can change the hook program or any agent's settings. The
  webhook and Slack listeners answer this computer only.
- Mail: a send that may have gone out is held, never sent twice; a server never reached reads Not
  sent; a damaged approvals file is refused, not emptied.
- A config.json that cannot be read is copied aside before any save, and a failed save keeps the
  old file.
- Contributor fixes: connectors say when they cannot be reached and stop everything a hung check
  started; team members that failed their first start are tried again; messages are not typed
  twice; the standup keeps to its times at launch; one webhook cannot use up the others' limit;
  memory notes use your local day; setup text is 14 px or larger; Settings folds animate; Open at
  login is hidden on Linux; Windows reads "this computer"; tab rows scroll with the wheel; Skills
  search has a Clear button; and smaller fixes to secrets, QuickBooks access and the closing time
  list.

### 0.1.7 (2026-10-09)
- Microsoft 365 on your own domain: testing such a mailbox looks up where the domain's mail goes and
  says Microsoft 365 cannot be connected yet, instead of a server or password error. A failed lookup
  never blocks a working mailbox.
- Large Office files: a Word, Excel or PowerPoint file whose text parts add up to more than 200 MB,
  or more than 5,000 parts, is refused before anything is unpacked. Photos do not count.
- An email asked for twice within 10 minutes is sent once, even across a restart.
- Links and dropped files no longer replace the app window; web links open in your browser.
- Slack can be retried after its tunnel fails; sent team messages with the same file name are both
  kept; folder rules on Windows read `~` as the home folder.
- Groundwork for Codex: its usage and cost reach the caps and cost views (not offered yet).

### 0.1.6 (2026-10-09)
- Can send means no approval cards: a team member on Can send sends without asking, and moving one
  there hands its waiting emails back, unless nobody on the team reads the inbox it sends from.
  Every Sending change tells the team member and goes into its notes.
- Windows offices without Git for Windows: Claude Code runs team members' hooks in PowerShell
  there, and the app now writes them for that shell, so team members report their work again.
- Team members on Windows can run commands again; their file tools still stay out of other
  folders.
- The terminal refits when its text size changes on its own, and logs its sizes when it still runs
  past its box.

### 0.1.5 (2026-10-09)
- Windows offices start: the app trusts your office folder the way Claude Code looks it up on
  Windows, so team members no longer stop at a hidden trust question and quit.
- Cards that wait on a customer or teammate move to Waiting, back to Doing when they answer, and
  Michael chases them until then. Offices on the old standup text get the new one at launch.
- Get Michael ready says why an API key was not accepted: a key made outside a workspace,
  Anthropic's own reason, Anthropic busy, or a real network or proxy problem.

### 0.1.4 (2026-10-07)
- Send on approval: a third Sending choice puts each email on Ask me, where you edit, approve,
  ask for changes or stop it. You can let a team member send one kind of email without asking,
  and revoke that on its Access tab.
- Michael answers you in the app: each question you send shows Sent, Michael has it, Waiting on
  someone, Waiting for you, Answered or Couldn't finish. Scheduled reports arrive as Report cards.
- Send only access to a mailbox someone else watches, with each address's watcher and sending
  route on the team member's Email section.
- Setup screens center the card until your office picture appears.
- Get Michael ready: setup installs Claude Code without a password and signs you in where you can
  see it, or takes an Anthropic API key. Team members that could not start begin once it is ready.

### 0.1.3 (2026-10-05)
- The GitHub page offers the Windows 11 beta beside the Mac download: platform badge, download
  link, what you need and install steps, including Run anyway when Windows protects your PC.
- The docs say what is Mac only for now: reading scans and photos, and the sandbox that keeps
  shell commands inside each team member's folder. Saved passwords are described as encrypted on
  your computer.

### 0.1.2 (2026-10-05)
- The Windows 11 (x64) beta installer ships with every release, beside the Mac download.
- A Beta pill sits beside the version in the top bar, with a tip that says where Report a
  problem is; its tip opens above the Tasks board.

### 0.1.1 (2026-10-05)
- A question on Ask me never disappears unanswered: it leaves only when you answer it or Michael
  withdraws it, and Task detail says when one was withdrawn and why. Each open question has its
  own row. Michael is told each turn about cards holding questions the wrong way.
- Your answer goes only to Michael, who routes it. Closing a card, fixing a mailbox or finishing
  a card by voice withdraws its open questions.
- A question that names a file saved in the office lists it with Open, or Show in Finder (Show in
  folder on Windows). Only files in the office and team folders count.
- Closing time and office open notices no longer fly to desks; idle chit chat is paper planes.
- A Beta pill and Report a problem in Settings. Archive and Sent mail searches explain a miss.
- Windows 11 (x64) beta, on the 0.1.1 release and every release after it.

### 0.1.0 (2026-10-04)
- A new hire's one time first task is a card Michael hands out at hire, not a line in their Work
  style. A First task you type into a Work style, when hiring or in Edit, becomes a card too.
  Existing team members' old First task text is moved out once, and any standing duty it held
  is now a scheduled starter job.
- The Tasks view has a yellow Waiting column: a card someone is working on but waiting for a
  teammate's reply shows who it waits on. Only Michael moves cards into Waiting or Blocked.
- The floor has character: each team member has a signature prop as their avatar and on their
  desk, departments have painted floor signs, and the office has plants, a water cooler and
  Michael's mug. An office keeps the ring layout up to nine pods.
- Who talks to whom reads by time, from the last hour to the last month, shows teammates talking
  to each other, and connects you only to Michael. The Topics layer is gone.
- Suggest me on the hire wizard writes a first Work style, streamed into the field as it is
  written. Closing a hire who took work from teammates gives it back, and it returns with them.
- Mail tools search sent mail, the archive and labels, and never read drafts, trash or junk.
- A team member who needs a fact asks the teammate who has it before Michael. Every character
  has break room lines of their own, and the office window opens filling the screen.

### 0.0.16 (2026-10-03)
- Your Ask me answer is now Michael's open work. It reaches him as a request about the card, stays
  in front of him on every turn until he routes the follow up and closes it, and one whose request
  did not go out is sent at the next launch. The Tasks view shows those cards as With Michael, and
  as not moved after one work day of your office hours.
- Blocked now always means waiting on you. A blocked card with nothing on Needs you is shown to
  Michael every turn, and marked Nothing asked on the Tasks view, until he asks you its question
  or moves it to Doing with who it waits on.
- A card ends only as Done. Dismissing a card, or moving it to Done yourself, closes it as Done by
  your decision, marked Closed by owner, instead of deleting it, and Michael is told of every card
  you move or close.
- Every scheduled job has a focus area: what to concentrate on each time it runs. It is written on
  the job, shown with the team member's Work style, sent only with that job's run, and checked
  against the Work style when you save. Older jobs keep running and show No focus area until
  you add one on the job.
- The Executive Admin works to inbox zero in every business type: every email is routed, tracked,
  filed or cleared and leaves the inbox, and nothing is deleted. Her mail tools can now archive
  under a label, mark read and mark junk. A new hire comes with an Inbox to zero job every 2 hours
  during office hours, and an office that hired her before is offered the new job description on
  Needs you.
- At closing time, someone who has gone home is gone from the floor: their desk goes dark, their
  name leaves the chip, and nothing opens them until you cancel. Michael stays at his desk until
  the office is closed.
- Job descriptions name nobody: a team member's role line and Work style say what the job is, and
  teammates are named by role, so renaming anyone never leaves a stale name. Text from older hires
  that still names someone is updated when that person is renamed.
- Michael has a Work style like everyone else, with a default for every office, and the hourly
  standup's focus is to close your open requests first, then check the floor.
- The Needs you column stays open while anything waits on you and gets out of the way when nothing
  does. Edit agent is one column over the profile, with the engine folded away. Profiles list only
  the connections a team member really has. Every agent reports what its tools cannot do instead
  of working around it. Michael's idle notification is a light reminder at most every few hours.
- Only Michael sets a card to Blocked; Task detail and voice offer To do, Doing and Done. Nothing
  in the app deletes a card any more.
- An archive label can never name trash, junk or another system folder, or a folder inside one,
  and every mail move an agent makes is written to the office log. The launch catch-up relays
  only answers you gave in the app, word for word; cards answered before this update show to
  Michael as Blocked with nothing asked.
- Closing time no longer hangs on Michael, a message an agent is still writing is never thrown
  away, and a message typed into a busy terminal is confirmed as sent.
- The menus are trimmed: no File menu on the Mac, no Reload or developer tools in an installed
  app, and the second office window (New Floor) is gone.

### 0.0.15 (2026-10-02)
- Claude connectors. Settings > Connections lists every connector on your Claude account, read
  from Claude when the app starts, when you open Connections and when you press Refresh. Each one
  is off until you turn it on, and a team member uses it only once its Access tab gives it.
  Connectors that need sign in link to claude.ai; ones that left your account show Removed.
- Until now every team member could reach every connector except QuickBooks and Gmail. After the
  update the others are off, and one Ask me card names them. QuickBooks keeps your switch and each
  team member's choice; Gmail and Google Calendar, if you had them on, stay on for everyone.
- Team members no longer load your own Claude Code servers or plugin servers. A team member whose
  connectors change restarts when it is idle, in the same conversation, or right away with
  Restart now on its Access tab.
- Settings is simpler: Agents and Autonomy are one Agents tab, About and Updates are one card
  whose What's new opens the notes for the version you are on, and Mailboxes fold into one line
  that opens by itself when one needs you. Default MCP servers, Explain things simply, Arabic
  text in terminals and Language are hidden, and updates are always checked.
- Schedule rows read in three quiet lines: the job and its next run, when it runs, and how the
  last run went.

### 0.0.14 (2026-10-01)
- A new look, Studio. The pixel floor is gone: the office is a calm isometric studio with a pod
  and a chip for each team, lights that come up as the office opens, and handoffs, mail and
  Michael's numbers drawn from real events. Every screen, dialog, setup step and Settings field
  uses the same fonts, colors and inputs, in light and dark.
- Idle team members say lines from The Office, and two of them trade a line by paper plane or
  envelope. A quiet pod's card rolls down from under its chip, and selecting someone dims the rest.
- Needs you is the one count. Ask me cards have plain titles, the answer box and Talk to Michael
  grow as you type, and Talk to Michael takes pasted screenshots and files. Task detail shows the
  card's notes.
- Closing time runs on the floor with Cancel and Force quit, starts from the clock menu too, and
  leaves open dialogs as they were. A team member's tabs are Profile, Access, Messages, Memory
  and Work.

### 0.0.13 (2026-09-30)
- Claude Code updates itself, but team members already running keep the old version until they
  restart. The app notices within ten minutes and shows a "team upgrade ready" chip in the title
  bar and a note in the corner.
- One click closes the office the safe way (every agent saves and confirms), then the app reopens
  on the new version; the closing time dialog says "reopening". Nothing restarts on its own, and
  "later" hides the note until a newer version arrives.

### 0.0.12 (2026-09-30)
- Saved passwords and keys (mailboxes, engines, integrations) can't be lost to a crash mid-save:
  the secrets file is swapped in whole, so a crash, power cut or full disk leaves the old file or
  the new one, never a torn one.
- A secrets file that is there but can't be read is never saved over; saving a new secret fails
  with a message instead of erasing the others. The file is always owner-only.

### 0.0.11 (2026-09-30)
- QuickBooks through your Claude account; the app does not connect to Intuit itself. One switch
  in Settings > Connections > QuickBooks, off by default. On, it shows whether your Claude account
  has QuickBooks connected, or the steps to connect it.
- Each Capabilities tab: Can use QuickBooks, then Read only or Can make changes. Oscar starts on
  and Read only; everyone else starts off. A change applies on the next step, with no restart.
- Read only is a fixed list of reads; anything else, loan shopping and peer loan offers included,
  is refused. Known limit: a separate Claude started from a team member's terminal is outside
  the check; a fix is planned.

### 0.0.10 (2026-09-29)
- Closing time shows who is still working: every team member and Michael, confirmed, still
  working, waiting at a prompt or nothing to do, with what each is doing and for how long.
- Remind sends one agent the closing steps again; Close without them stops waiting for one team
  member. Nothing is stopped, and a row goes when that agent's terminal ends.

### 0.0.9 (2026-09-28)
- No app changes. The old project's website files, promo media and 42 of its blog posts left the
  repo; the release drops, message queue and company knowledge docs match the app again.

### 0.0.8 (2026-09-27)
- New hire wizard: Who, Job, Role, Finalize. Jobs come from a teammate, your business pack, any
  other business, or a new one; lists open on the character's own kind of job.
- Distinct job check against every teammate (by what they handle, never the title); an overlap
  must be bound to its own mailbox or topic, and the teammate's line hands that work over.
- Work style in plain words, turned into instructions when you hire or save (Edit Agent too).
- Own folder per hire (Admin_Erin when Admin is taken); model picked from a list that starts on
  your default; developer options hidden; explanations behind info icons.
- Only Michael assigns work; the asker is told; a runaway message tells Michael.
- Michael decides schedule requests and escalates only what he can't settle, or anything left
  undecided for 12 hours. Each request says why; two about the same job become one.
- One agent per mailbox, with a confirm before moving one.
- Several "when" lines per schedule; a day an "every" line runs on belongs to it alone; 4h added.
- Erin joins the cast; character tiles grouped by job; Sadiq and Darryl redrawn; break room lines
  for every character; "clocking in…" and "nothing to do" in the office; the memory graph shows
  each agent's character.
- Fixed: one agent's memory tidy could read another agent's answer; the hire dialog closing by
  accident.

### 0.0.7 (2026-09-26)
- A mailbox for each agent (Gmail, Google Workspace, iCloud, Yahoo, Zoho, IMAP), tested and kept
  in the keychain; Can send or Draft only.
- Capabilities tab on every agent: email and schedules in one place.
- The office opens again after closing time; a missed job runs once, not once per missed hour.
- Michael's Office schedule lists every job that is on. Sections start closed. Settings simpler.
- The Email and Calendar switch now really blocks those tools.

### 0.0.6 (2026-09-26)
- Setup fills in your legal name and marks every required field.
- Reset and Restart fixes.

### 0.0.5 (2026-09-25)
- Every agent has its own schedules; agents ask for changes instead of making them.
- Profile tab first on every agent: the job, what it does, what it asks first, its folder and
  instructions. Memory tab that reads like notes.
- You talk to team members through Michael, or 1:1. Only Michael notifies you.
- Messages tab as a day by day history.

### 0.0.4 (2026-09-25)
- Names change only in Edit Agent and reach the whole team; duplicates refused.
- The new brand: Don't Be Michael lockup and the Struck M icon.

### 0.0.3 (2026-09-25)
- Private folders, enforced by the sandbox and the app. Michael works in the business folder.
- Company profile and company knowledge (searchable by meaning with MemPalace).
- Memory that improves: short notes, a background tidy up, procedures for repeated jobs.
- A fresh start for idle team members after a written handoff; the old conversation can come back.
- Schedules name the job, not a prompt. Ask me answers go back to whoever asked and are remembered.
- House rules for every agent. New instructions for Michael and the team from each business pack.
- Plainer app messages; notifications name the person; developer surfaces removed.

### 0.0.2 (2026-09-24)
- The app keeps its settings in its own folder and carries its own name and copyright.

### 0.0.1 (2026-09-24)
- First release: set up by kind of business with Office Packs, a folder for every team member,
  real documents in Memory & Knowledge, Office, Tasks and Graph views, Michael asking when no one
  fits, and a floor built for owners in English, Chinese and Arabic.

## Send on approval (2026-10-05)

- A third Sending choice on a team member's Access tab, Send on approval: each email waits on Ask me with From, To, Subject and Message. Edit it, then Approve, Ask for changes with a note, or Don't send; the team member sends exactly the version you approved, which the app keeps.
- New team members start on Draft only. Work styles follow the Sending setting instead of saying team members never send.
- When you keep approving the same kind of email unchanged, the team member can offer to send that kind without asking. Tick the offer on the card (you can narrow its words first); it shows under Sends without asking on the Access tab, with Revoke. A separate quick check reads each such email, and for a reply the message it answers, before it goes; anything that doesn't fit, or that it can't read in full, comes to you.
- An approved email goes out once, even if two sends overlap or the app stops mid send, and one withdrawn while it is being prepared stops before it leaves.

## Michael answers in the app (2026-10-06)

- Every question you send Michael from the Talk to Michael box is tracked: it goes to him like an Ask me answer, typed with its own id when he is free, and he answers it in a conversation that opens above the box. Your message shows Sent, Michael has it, Waiting on someone, Later than he said (with Nudge), Waiting for you, Answered or Couldn't finish.
- His answer comes first, files as rows to open; long answers fold to four lines with More. One count on the box: indigo for new replies, coral while he waits on you. One desktop notification per final answer or question, never for "still working on it".
- Commands such as /clear and /compact still go straight to his terminal.
- Scheduled outcomes, such as the weekly money summary, arrive on Ask me as quiet Report cards you clear with Got it; they never turn Needs you coral.

## Send only from another team member's mailbox (2026-10-07)

- A team member's Email section is now the list of addresses it uses. Each shows who watches its inbox and how email from it leaves. Add a mailbox asks Watch the inbox (one each) or Send only (one each), and greys a choice it can't make, with the reason.
- Send only lets a team member send from a mailbox another team member watches, with its own Can send, Send on approval or Draft only (Draft only first).
- A Send only team member can draft, propose and send from that address, and can't read, search, file, forward or attach from it. Its follow ups stay in the same thread, built from its own sent emails only.
- While nobody on the team watches that mailbox, the team member's email from there waits, the tab says Paused, and Michael hears once.
- The mailbox's own team member and Settings, Mailboxes show who else sends from it. Removing the access withdraws its waiting emails and its standing approvals there.
- Michael's team list says who may send from which address, so outreach goes to the right team member.
- Approval cards say when an email forwards a message or attaches files, and an approved email can no longer forward mail from another mailbox.

## Get Michael ready (2026-10-07)

- Setup ends on a Ready step when Michael runs on Claude: a missing Claude Code installs with Claude's own installer, with no password, and Sign in opens the browser and notices when you are done. A new owner whose computer had no Claude Code is no longer left on a silent office.
- No Claude plan? Use an API key beside Sign in. The key is checked with Anthropic and kept on this computer, and every Claude start uses it.
- Set up later opens the office anyway, and Ask me keeps a "Michael can't start yet" card that opens the same step ("Some of your team can't start yet" when only team members on Claude are stuck).
- Once Claude is ready, however it got ready, the team members that could not start begin on their own; members already at work keep going.
- Claude Code is found where its Windows installer puts it, the key check follows your network's proxy, and a sign in that can't be read says so instead of showing a green check.
- Setup screens center the card until your office picture appears, then the card glides aside to make room for it.
