import React from 'react';
import { Globe } from 'lucide-react';

interface ChatBrandIconProps {
  emoji?: string;
  url: string;
  cachedFavIconUrl?: string;
  liveFavIconUrl?: string;
}

function buildFaviconCandidates(
  url: string,
  liveFavIconUrl?: string,
  cachedFavIconUrl?: string
): string[] {
  const list: string[] = [];
  if (liveFavIconUrl && /^https?:\/\//i.test(liveFavIconUrl)) {
    list.push(liveFavIconUrl);
  }
  if (
    cachedFavIconUrl &&
    /^https?:\/\//i.test(cachedFavIconUrl) &&
    !list.includes(cachedFavIconUrl)
  ) {
    list.push(cachedFavIconUrl);
  }

  // High-res official website favicon (works immediately even for unvisited Speed Dial sites)
  list.push(`https://www.google.com/s2/favicons?sz=64&domain_url=${encodeURIComponent(url)}`);

  // Offline Chromium local favicon cache fallback
  try {
    const chromeFav = chrome.runtime.getURL(
      `/_favicon/?pageUrl=${encodeURIComponent(url)}&size=64`
    );
    if (chromeFav) list.push(chromeFav);
  } catch {}

  // Direct site /favicon.ico fallback
  try {
    const origin = new URL(url).origin;
    list.push(`${origin}/favicon.ico`);
  } catch {}

  return list;
}

export const ChatBrandIcon: React.FC<ChatBrandIconProps> = ({
  emoji,
  url,
  cachedFavIconUrl,
  liveFavIconUrl,
}) => {
  const candidates = React.useMemo(
    () => buildFaviconCandidates(url, liveFavIconUrl, cachedFavIconUrl),
    [url, liveFavIconUrl, cachedFavIconUrl]
  );
  const [candidateIdx, setCandidateIdx] = React.useState(0);

  React.useEffect(() => {
    setCandidateIdx(0);
  }, [candidates]);

  if (emoji) {
    return <span className="text-lg leading-none select-none">{emoji}</span>;
  }

  const currentSrc = candidates[candidateIdx];
  if (currentSrc) {
    return (
      <img
        src={currentSrc}
        alt=""
        decoding="async"
        className="w-5 h-5 object-contain rounded-sm select-none"
        onError={() => setCandidateIdx((idx) => idx + 1)}
      />
    );
  }

  return <Globe className="w-4 h-4 text-slate-400" />;
};
