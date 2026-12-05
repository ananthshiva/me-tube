/** The app's own code for "the YouTube player itself didn't load" (offline, or blocked). */
export const PLAYER_LOAD_FAILED = -1;

/** Plain-language reason for a YouTube embed error code (from the IFrame player's onError). */
export function embedErrorMessage(code: number): string {
  switch (code) {
    case PLAYER_LOAD_FAILED:
      return "The YouTube player didn't load. Check your internet connection.";
    case 2:
      return "YouTube couldn't find a video with this link.";
    case 5:
      return "This video can't play in the app's player.";
    case 100:
      return 'This video was removed or made private.';
    case 101:
    case 150:
      return "The owner doesn't allow this video to play outside YouTube.";
    case 152:
    case 153:
      return 'YouTube refused to play this video inside the app.';
    default:
      return `This video can't play inside the app (error ${code}).`;
  }
}

/** Seconds before the full player moves on to the next video in the queue after an error. */
export const AUTO_NEXT_SECONDS = 5;
