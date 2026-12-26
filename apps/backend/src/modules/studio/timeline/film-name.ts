/** The storage cuts a long name at its end, and the number of the episode and `.mp4` stand there. */
const MAX_TITLE = 100;

/** «Завтра тебя хоронят, серия 1.mp4»: what a person finds in his downloads. */
export function filmName(title: string, episodeNumber: number, languageCode: string): string {
  // Windows and Android refuse these characters in a name.
  const clean = title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ');
  const short = clean
    .trim()
    .slice(0, MAX_TITLE)
    // Half of an emoji: an address cannot contain one.
    .replace(/[\uD800-\uDBFF]$/, '')
    .trim();
  return `${short || 'dastovia'}, ${languageCode.startsWith('ru') ? 'серия' : 'episode'} ${episodeNumber}.mp4`;
}
