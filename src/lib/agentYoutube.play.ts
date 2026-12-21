// The Google Play version cannot download from other sites.
export const startAgentYoutubeDownload: typeof import('./agentYoutube').startAgentYoutubeDownload =
  async () => {
    throw new Error('This version of Connect cannot do that.');
  };
