/** Every word the phone page shows, in one place (plain English; the page is a small separate app, not in the desktop i18n files). */
export const W = {
  tabs: { office: 'Office', tasks: 'Tasks', questions: 'Questions', michael: 'Michael' },
  live: { working: 'Working', idle: 'Free', waiting: 'Waiting', blocked: 'Stuck', paused: 'Paused', offline: 'Asleep' },
  task: { todo: 'To do', doing: 'Working on it', checking: 'Being checked', waiting: 'Waiting', blocked: 'Stuck', done: 'Done' },
  notPaired: {
    title: 'Connect this phone',
    steps: [
      'On your PC, open Don’t Be Michael and go to Settings, then Phone view.',
      'Turn on Phone view, press Pair a phone, and scan the code with this phone’s camera.',
      'For this step your phone and your PC must be on the same Wi-Fi.'
    ]
  },
  pairing: 'Connecting to your PC…',
  pairFailed: 'That code did not work. It may have been used already or timed out. On your PC, make a new code in Settings, then Phone view.',
  gone: 'This phone is no longer connected to your PC. On your PC, make a new code in Settings, then Phone view.',
  unreachable: (t: string) => `PC not reachable, last seen ${t}`,
  unreachableNever: 'PC not reachable',
  unreachableWhy: 'Is your PC on, with Don’t Be Michael open, and does this phone have a connection? This page keeps trying by itself.',
  unreachableHome: 'Is your PC on, with Don’t Be Michael open, and is this phone on your home Wi-Fi? This phone is paired for home only. This page keeps trying by itself.',
  loading: 'Loading the office…',
  empty: { tasks: 'No cards yet.', questions: 'Nothing is waiting for you.', messages: 'No messages yet. Write to Michael below.', members: 'Nobody is in the office yet.' },
  michaelAway: 'Michael is asleep. He wakes up when you message him.',
  windowClosed: 'Don’t Be Michael’s window is closed on your PC. Open it there to message Michael.',
  allAway: 'Nobody is working right now.',
  wake: 'Message Michael',
  say: { label: 'Message to Michael', placeholder: 'Write to Michael', send: 'Send', sending: 'Sending…', sent: 'Sent', failed: 'Not sent', noLine: 'Your PC did not answer.', retry: 'Try again' },
  answer: { send: 'Send answer', sending: 'Sending…', sent: 'Sent. Your PC has your answer.', already: 'Already answered, or the question changed. Nothing new was sent.', failed: 'Not sent.', retry: 'Try again', typed: 'Or write your answer', write: 'Write your answer', note: 'Add a note (optional)', recommended: 'Suggested', pick: 'Pick an answer, or write one.' },
  back: 'Back',
  bell: 'Notifications',
  notif: { title: 'Notifications', none: 'This page cannot reach the app’s notification settings.', blocked: 'Android is blocking notifications from this app. ', open: 'Open Android settings', sleep: 'Alerts can come late while the phone sleeps.', allow: 'Allow', main: 'Notifications', question: 'Michael has a question', done: 'A job is finished', stuck: 'A worker is stuck or stopped', reply: 'Michael replied' },
  boss: 'Boss',
  forgetPc: 'Forget this PC',
  disconnect: 'Disconnect this phone',
  nowDoing: 'Doing now',
  onCard: 'On the card',
  waitingOn: 'Waiting on',
  result: 'How it ended',
  who: 'Who',
  doneMore: (n: number) => `Show ${n} done`,
  doneLess: 'Hide done',
  questionFor: 'Question waiting for you',
  answerIt: 'Answer it'
} as const;
