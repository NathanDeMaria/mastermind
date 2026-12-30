// Everything you'd want to change about the game is in this file.
// Restart the server after editing it.
//
// Is this repo public? Copy this file to config.local.js and put your real
// puzzle there. Git ignores config.local.js, and the game uses it instead of
// this file whenever it exists.

export default {
  // ---- The puzzle: exactly 4 groups of 4 tiles, no repeated tiles ----------
  // The group color is the bar shown when that group is solved.
  groups: [
    {
      category: 'Chess pieces',
      color: '#e3b341',
      items: ['King', 'Queen', 'Bishop', 'Knight'],
    },
    {
      category: 'Swindle',
      color: '#7cc2a8',
      items: ['Rook', 'Fleece', 'Hustle', 'Sting'],
    },
    {
      category: 'Fictional detectives',
      color: '#8fb4e8',
      items: ['Marple', 'Holmes', 'Poirot', 'Morse'],
    },
    {
      category: 'Things you crack',
      color: '#e58a6f',
      items: ['Safe', 'Code', 'Egg', 'Case'],
    },
  ],

  // ---- Rules ---------------------------------------------------------------
  mistakeLimit: 4,
  retryDelaySeconds: 60,

  // ---- Words on screen -----------------------------------------------------
  // The win and loss messages are only sent to the players' device once they
  // win or lose, so it's safe to put a clue for the next puzzle in winBody.
  messages: {
    title: 'Mastermind',
    intro: 'Sixteen notes. Four schemes. Sort them the way the Mastermind would.',
    mistakes: 'Mistakes remaining',
    correct: 'That fits.',
    wrong: 'Those four don’t belong together.',
    oneAway: 'One away!',
    alreadyGuessed: 'Already guessed',
    boardChanged: 'The board just changed. No mistake charged.',
    winTitle: 'You’ve cracked it',
    winBody: 'The Mastermind’s plan is yours. Look around the room.',
    lossTitle: 'You’ve been outwitted',
    lossBody: 'The board is locked. Compare notes before you try again.',
    retryWait: 'Try again in {seconds}s',
    retryButton: 'Try again',
  },

  // ---- Colors (hex) --------------------------------------------------------
  theme: {
    background: '#10231e',
    text: '#f1ead8',
    mutedText: '#a9bbb0',
    tile: '#efe6cf',
    tileText: '#1b1a16',
    tileSelected: '#9c2f2a',
    tileSelectedText: '#fff6e6',
    accent: '#e3b341',
  },

  // ---- Webhook behavior (URLs live in .env) --------------------------------
  webhook: {
    timeoutSeconds: 5,
    // Total tries. A retry only happens if the connection was never made, so
    // the action can't run twice.
    maxAttempts: 3,
    retryWaitSeconds: 1,
  },

  // Optional second webhook when players lose. Also set LOSS_WEBHOOK_URL in .env.
  lossWebhook: {
    enabled: false,
  },
};
