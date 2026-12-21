// The daily lesson, in one place. Change the order, counts, or gaps here; app.js follows it.
window.JT_PLAN = {
  // Steps run in this order. Remove one to skip it. 'quick' is an ungraded recall round and can appear more than once.
  // As set, each new item is met, recalled, used in a sentence, recalled, used in conversation, then recalled for a grade.
  order: ['reviews', 'new', 'quick', 'sentences', 'quick', 'conversation', 'recall'],
  // New items a day for a new person. Each person can change theirs in Settings.
  newPerDay: 5,
  // Most due reviews in one lesson. The rest wait on Home, so a backlog never blocks the conversation.
  // Past this number, new items shrink too, reaching zero at double, so the pile can be cleared.
  reviewCap: 40,
  // Up to this share of the day's new items comes from today's conversation (still Core 500). The rest go by frequency.
  fromConversation: 0.5,
  // How many times each new item's example sentence is heard and said.
  sentencePasses: 1,
  // What happens each time the same conversation comes back. The last entry repeats from then on.
  // listen: hear it all. repeat: say your lines after the audio. answer: hear the other person, say your line from memory.
  conversationRuns: [
    { rounds: ['listen', 'repeat', 'answer'], hidePartnerText: false },
    { rounds: ['listen', 'answer'], hidePartnerText: false },
    { rounds: ['answer'], hidePartnerText: true },
  ],
  // Days until a conversation comes back after the 1st, 2nd, 3rd... time. The last entry repeats from then on.
  conversationGaps: [2, 5, 14, 30],
  // If more than this share of your lines needed another try, the conversation comes back tomorrow with the same help.
  conversationRetryAbove: 0.5,
};
