/** The composer's text after a message could not be sent: that message, then whatever was typed since. */
export function returnToDraft(unsent: string, typed: string): string {
  return typed.trim() ? `${unsent}\n\n${typed}` : unsent;
}
