export function words(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function includesPhrase(source: string, excerpt: string) {
  return ` ${words(source)} `.includes(` ${words(excerpt)} `);
}
