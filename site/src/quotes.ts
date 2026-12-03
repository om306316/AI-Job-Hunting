// Original Job Radar lines, intentionally unattributed. Order is the daily rotation order.
export const DAILY_QUOTES: readonly string[] = [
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

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Picks the line for an India calendar day (YYYY-MM-DD from indiaDay), identical for every viewer. */
export function dailyQuote(day: string): string {
  const match = DAY_PATTERN.exec(day);
  if (!match) return DAILY_QUOTES[0];
  const dayNumber = Math.floor(Date.UTC(+match[1], +match[2] - 1, +match[3]) / 86_400_000);
  const count = DAILY_QUOTES.length;
  return DAILY_QUOTES[((dayNumber % count) + count) % count];
}
