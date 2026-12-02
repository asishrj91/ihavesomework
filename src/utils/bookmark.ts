const bookmarkedToolsKey = 'bookmarkedTools';
export function getBookmarkedToolPaths(): string[] {
  try {
    return (
      localStorage.getItem(bookmarkedToolsKey)?.split(',').filter(Boolean) ?? []
    );
  } catch {
    return [];
  }
}
export function isBookmarked(path: string): boolean {
  return getBookmarkedToolPaths().includes(path);
}
export function toggleBookmarked(path: string) {
  const paths = getBookmarkedToolPaths();
  try {
    localStorage.setItem(
      bookmarkedToolsKey,
      (paths.includes(path)
        ? paths.filter((item) => item !== path)
        : [path, ...paths]
      ).join(',')
    );
    window.dispatchEvent(new Event('bookmarks-changed'));
  } catch {
    /* Storage may be disabled by the browser. */
  }
}
