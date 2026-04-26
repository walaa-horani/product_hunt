export const CATEGORIES = [
  "AI",
  "Developer Tools",
  "Design",
  "Marketing",
  "Productivity",
  "Finance",
  "Health",
  "Social",
  "Education",
  "Other",
] as const;

export type Category = (typeof CATEGORIES)[number];
