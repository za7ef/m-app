// The player's VidAPI error screen asks the title page to show the add-on sources for the same episode.
let pending = null;
export const requestAddonSources = (videoId) => { pending = { videoId, at: Date.now() }; };
export const takeAddonRequest = () => { const p = pending; pending = null; return p && Date.now() - p.at < 60000 ? p : null; };
