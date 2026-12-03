export interface DailyQuote {
  text: string;
  author?: string;
  work?: string;
  locator?: string;
  translator?: string;
  source?: string;
}

// Public-domain sayings, each checked word for word against the linked Project Gutenberg or Wikisource text.
// Display conventions: " / " marks a verse line break; an excerpt may capitalise its first letter, end with "." or "…",
// and Legge's ";--" is shown as ";—". Speakers other than the author are named in the locator.
export const SAYINGS: readonly DailyQuote[] = [
  { text: "The journey of a thousand li commenced with a single step.", author: "Lao-tzu", work: "Tao Teh King", locator: "ch. 64", translator: "James Legge", source: "https://www.gutenberg.org/ebooks/216" },
  { text: "Success is to be measured not so much by the position that one has reached in life as by the obstacles which he has overcome while trying to succeed.", author: "Booker T. Washington", work: "Up from Slavery", locator: "ch. II", source: "https://www.gutenberg.org/ebooks/2376" },
  { text: "Our doubts are traitors, / And make us lose the good we oft might win / By fearing to attempt.", author: "William Shakespeare", work: "Measure for Measure", locator: "I.4 (Lucio)", source: "https://www.gutenberg.org/ebooks/1530" },
  { text: "Is it not pleasant to learn with a constant perseverance and application?", author: "Confucius", work: "Analects", locator: "I.1", translator: "James Legge", source: "https://www.gutenberg.org/ebooks/3330" },
  { text: "If one advances confidently in the direction of his dreams, and endeavors to live the life which he has imagined, he will meet with a success unexpected in common hours.", author: "Henry David Thoreau", work: "Walden", locator: "Conclusion", source: "https://www.gutenberg.org/ebooks/205" },
  { text: "While we are postponing, life speeds by.", author: "Seneca", work: "Moral Letters to Lucilius", locator: "Letter 1", translator: "Richard M. Gummere", source: "https://en.wikisource.org/wiki/Moral_letters_to_Lucilius/Letter_1" },
  { text: "Men are disturbed not by things, but by the views which they take of things.", author: "Epictetus", work: "Enchiridion", locator: "V", translator: "Thomas Wentworth Higginson", source: "https://www.gutenberg.org/ebooks/45109" },
  { text: "Trust thyself: every heart vibrates to that iron string.", author: "Ralph Waldo Emerson", work: "Self-Reliance", source: "https://www.gutenberg.org/ebooks/2944" },
  { text: "Diligence is the mother of good luck.", author: "Benjamin Franklin", work: "The Way to Wealth", source: "https://en.wikisource.org/wiki/Way_to_wealth,_or,_Poor_Richard%27s_maxims_improved/Way_to_Wealth,_or,_Poor_Richard%27s_Maxims_Improved" },
  { text: "Let right deeds be / Thy motive, not the fruit which comes from them.", author: "Bhagavad Gita", work: "The Song Celestial", locator: "ch. II (Krishna)", translator: "Sir Edwin Arnold", source: "https://www.gutenberg.org/ebooks/2388" },
  { text: "Great works are performed not by strength, but perseverance.", author: "Samuel Johnson", work: "Rasselas", locator: "ch. XIII (Imlac)", source: "https://www.gutenberg.org/ebooks/652" },
  { text: "If you shed tears when you miss the sun, you also miss the stars.", author: "Rabindranath Tagore", work: "Stray Birds", locator: "6", source: "https://www.gutenberg.org/ebooks/6524" },
  { text: "All things are ready, if our minds be so.", author: "William Shakespeare", work: "Henry V", locator: "IV.3 (King Henry)", source: "https://www.gutenberg.org/ebooks/100" },
  { text: "When you know a thing, to hold that you know it; and when you do not know a thing, to allow that you do not know it;—this is knowledge.", author: "Confucius", work: "Analects", locator: "II.17", translator: "James Legge", source: "https://www.gutenberg.org/ebooks/3330" },
  { text: "Optimism is the faith that leads to achievement; nothing can be done without hope.", author: "Helen Keller", work: "Optimism", locator: "Part II", source: "https://en.wikisource.org/wiki/Optimism_(Keller)" },
  { text: "He who overcomes others is strong; he who overcomes himself is mighty.", author: "Lao-tzu", work: "Tao Teh King", locator: "ch. 33", translator: "James Legge", source: "https://www.gutenberg.org/ebooks/216" },
  { text: "Nothing great was ever achieved without enthusiasm.", author: "Ralph Waldo Emerson", work: "Circles", source: "https://www.gutenberg.org/ebooks/2944" },
  { text: "Awake, arise, and stop not till the goal is reached.", author: "Swami Vivekananda", work: "Letter to J. J. Goodwin", locator: "8 August 1896", source: "https://en.wikisource.org/wiki/The_Complete_Works_of_Swami_Vivekananda/Volume_8/Epistles_-_Fourth_Series/LXXXI_Goodwin" },
  { text: "There is a tide in the affairs of men, / Which, taken at the flood, leads on to fortune…", author: "William Shakespeare", work: "Julius Caesar", locator: "IV.3 (Brutus)", source: "https://www.gutenberg.org/ebooks/1522" },
  { text: "When I walk along with two others, they may serve me as my teachers.", author: "Confucius", work: "Analects", locator: "VII.21", translator: "James Legge", source: "https://www.gutenberg.org/ebooks/3330" },
  { text: "Our remedies oft in ourselves do lie, / Which we ascribe to heaven.", author: "William Shakespeare", work: "All's Well That Ends Well", locator: "I.1 (Helena)", source: "https://www.gutenberg.org/ebooks/100" },
  { text: "Simplify, simplify.", author: "Henry David Thoreau", work: "Walden", locator: "Where I Lived, and What I Lived For", source: "https://www.gutenberg.org/ebooks/205" },
];

// Original Job Radar lines, intentionally unattributed.
export const ORIGINAL_LINES: readonly string[] = [
  "One thoughtful application beats ten rushed ones.",
  "Progress counts, even when the inbox is quiet.",
  "Your experience is a story worth telling well.",
  "Small steps, taken daily, become a new chapter.",
  "A no today is information, not a verdict.",
  "Prepare a little, apply a little, rest a little.",
  "Curiosity in an interview can outshine a perfect answer.",
  "Every role you skip leaves room for one that fits.",
  "Keep learning. The next team will notice.",
  "You only need one yes.",
  "Consistency is quieter than luck, and far more reliable.",
  "Write the code you would be proud to explain.",
  "Celebrate the follow-up you finally sent.",
  "Today's practice problem is tomorrow's calm answer.",
  "Your pace is yours. Keep it steady.",
  "A rejection closes one door, not the whole hallway.",
  "Show the impact, not just the stack.",
  "Rest is part of the search, not a break from it.",
  "Ask one more good question today.",
  "The right team wants the engineer you are becoming.",
  "Tailor first, then apply. Clarity beats volume.",
  "A short walk can solve what an hour of staring cannot.",
  "Remember the hard problems you have already solved.",
  "Momentum starts with the first small task.",
  "Be proud of what you have already shipped.",
  "Reach out to one person you would like to learn from.",
  "Steady effort compounds, just like good code.",
  "Bring your curiosity. Interviews are conversations.",
  "You are further along than you were last week.",
  "Trust the system you built, then improve one part.",
  "Good work is easier to see when you describe it clearly.",
];

/** Spreads sayings evenly between original lines so neither kind clusters in the rotation. */
function interleave(sayings: readonly DailyQuote[], originals: readonly string[]): DailyQuote[] {
  const total = sayings.length + originals.length;
  const rotation: DailyQuote[] = [];
  let saying = 0, original = 0;
  for (let k = 0; k < total; k++) {
    const takeSaying = Math.floor((k + 1) * sayings.length / total) > Math.floor(k * sayings.length / total);
    rotation.push(takeSaying ? sayings[saying++] : { text: originals[original++] });
  }
  return rotation;
}

/** Daily rotation order. */
export const DAILY_QUOTES: readonly DailyQuote[] = interleave(SAYINGS, ORIGINAL_LINES);

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Picks the quote for an India calendar day (YYYY-MM-DD from indiaDay), identical for every viewer. */
export function dailyQuote(day: string): DailyQuote {
  const match = DAY_PATTERN.exec(day);
  if (!match) return DAILY_QUOTES[0];
  const dayNumber = Math.floor(Date.UTC(+match[1], +match[2] - 1, +match[3]) / 86_400_000);
  const count = DAILY_QUOTES.length;
  return DAILY_QUOTES[((dayNumber % count) + count) % count];
}
