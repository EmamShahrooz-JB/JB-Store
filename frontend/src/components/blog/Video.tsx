/** Embeds a post video: YouTube / Aparat iframes, direct mp4/webm files, otherwise a plain link. */
export function Video({ url, title }: { url: string; title: string }) {
  let embed: string | null = null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    if (host === "youtube.com" && u.searchParams.get("v")) embed = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(u.searchParams.get("v")!)}`;
    else if (host === "youtu.be") embed = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(u.pathname.slice(1))}`;
    else if (host === "aparat.com") {
      const m = u.pathname.match(/\/v\/([A-Za-z0-9]+)/);
      if (m) embed = `https://www.aparat.com/video/video/embed/videohash/${m[1]}/vt/frame`;
    }
    if (!embed && /\.(mp4|webm)$/i.test(u.pathname)) {
      return <video src={url} controls preload="metadata" className="aspect-video w-full rounded-3xl bg-night-900" aria-label={title} />;
    }
  } catch {
    if (url.startsWith("/") && /\.(mp4|webm)$/i.test(url)) return <video src={url} controls preload="metadata" className="aspect-video w-full rounded-3xl bg-night-900" aria-label={title} />;
  }
  if (embed) {
    return (
      <div className="aspect-video overflow-hidden rounded-3xl bg-night-900 shadow-[var(--shadow-soft)]">
        <iframe src={embed} title={title} loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen className="h-full w-full" referrerPolicy="strict-origin-when-cross-origin" />
      </div>
    );
  }
  return <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="btn-outline">مشاهدهٔ ویدیو</a>;
}
