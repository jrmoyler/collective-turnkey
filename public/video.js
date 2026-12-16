import { wait, frame } from "./capture.js";
export const isMovie = (f) =>
  f.type.startsWith("video/") || /\.mp4$/i.test(f.name);
export function clock(t) {
  return Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
}
async function sound(file) {
  if (file.size > 256 * 1024 * 1024) return null;
  try {
    const ctx = new OfflineAudioContext(1, 1, 16000);
    return await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    return null;
  }
}
function wav(buffer, start, end) {
  if (!buffer) return { audioState: "unavailable" };
  const rate = buffer.sampleRate,
    first = Math.floor(rate * start),
    n = Math.min(buffer.length - first, Math.ceil(rate * (end - start)));
  if (n <= 0 || rate !== 16000) return { audioState: "unavailable" };
  const bytes = new Uint8Array(44 + n * 2),
    view = new DataView(bytes.buffer);
  const write = (i, s) => bytes.set(new TextEncoder().encode(s), i);
  write(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, 2 * n, true);
  let peak = 0;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
    buffer.getChannelData(i),
  );
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (const c of channels) v += c[first + i] / channels.length;
    peak = Math.max(peak, Math.abs(v));
    view.setInt16(44 + 2 * i, 32767 * Math.min(1, Math.max(-1, v)), true);
  }
  if (peak < 0.003) return { audioState: "silent" };
  let binary = "";
  for (let i = 0; i < bytes.length; i += 16384)
    binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return { audio: btoa(binary) };
}
export async function review(file, { api, b, narrate, limit, progress }) {
  const video = document.createElement("video"),
    url = URL.createObjectURL(file);
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    await wait(video, "loadedmetadata", () => {
      video.src = url;
    });
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0 || duration > limit)
      throw Error("Use playable MP4 clips totaling up to 10 minutes.");
    const audio = narrate ? await sound(file) : null;
    const windows = [];
    for (let start = 0; start < duration; start += 12) {
      const end = Math.min(start + 12, duration),
        count = Math.ceil(end - start);
      progress(clock(start) + " – " + clock(end) + " of " + clock(duration));
      const canvas = document.createElement("canvas");
      const cols = Math.min(
        count,
        video.videoWidth > video.videoHeight ? 3 : 4,
      );
      const w = video.videoWidth > video.videoHeight ? 544 : 360,
        h = video.videoWidth > video.videoHeight ? 320 : 512;
      canvas.width = w * cols;
      canvas.height = h * Math.ceil(count / cols);
      const ctx = canvas.getContext("2d", { alpha: false }),
        frames = [];
      for (let i = 0; i < count; i++) {
        const at = start + i + Math.min(0.5, (end - start - i) / 2);
        await wait(video, "seeked", () => {
          video.currentTime = at;
        });
        const x = (i % cols) * w,
          y = Math.floor(i / cols) * h;
        const k = Math.min(w / video.videoWidth, (h - 22) / video.videoHeight);
        const width = video.videoWidth * k,
          height = video.videoHeight * k;
        ctx.drawImage(
          video,
          x + (w - width) / 2,
          y + 22 + (h - 22 - height) / 2,
          width,
          height,
        );
        ctx.fillStyle = "white";
        ctx.font = "bold 18px sans-serif";
        ctx.fillText(i + 1 + "    " + clock(start + i), x + 6, y + 18);
        frames.push(frame(video, video.videoWidth, video.videoHeight));
      }
      let grid = canvas.toDataURL("image/jpeg", 0.83);
      if (grid.length > 1700000) grid = canvas.toDataURL("image/jpeg", 0.6);
      const payload = {
        grid,
        count,
        notes: b.notes,
        propertyId: b.propertyId,
        ...(narrate ? wav(audio, start, end) : {}),
      };
      let segment;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          segment = await api("videoWindow", payload);
          break;
        } catch (e) {
          if (attempt === 2 || (e.status < 500 && e.status !== 429))
            throw Error("At " + clock(start) + ": " + e.message);
          progress("Retrying " + clock(start));
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
      const evidence = new Map();
      for (const f of segment.findings) {
        if (!evidence.has(f.frame)) {
          if (b.images.length >= 100)
            throw Error("Too many findings. Split the walkthrough.");
          b.images.push(
            (await api("upload", { image: frames[f.frame - 1] })).id,
          );
          evidence.set(f.frame, b.images.length);
        }
        f.evidence = evidence.get(f.frame);
      }
      windows.push(segment);
    }
    return { duration, windows };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
export function timeline(t, esc) {
  return (t.videos || [])
    .map(
      (v, i) =>
        `<section><small>WALKTHROUGH ${i + 1} · ${clock(v.duration)} · ${v.windows.reduce((n, w) => n + w.count, 0)} stills reviewed</small><h2>Video inspection</h2>${v.windows.some((w) => ["failed", "unavailable"].includes(w.audio)) ? '<p class="notice">Some narration was unavailable. Check the original recording.</p>' : ""}<p>One sample per second. Verify fast movements, obscured surfaces and reported issues in person.</p>${v.windows.map((w, j) => `<details class="clip"><summary>${clock(j * 12)} – ${clock(Math.min(v.duration, j * 12 + 12))} · ${esc(w.rooms.join(", ") || "Review area")} · ${w.findings.length} flagged</summary><p>${esc(w.summary)}</p>${w.gaps ? "<p>Recheck · " + esc(w.gaps) + "</p>" : ""}<p>Narration · ${esc(w.transcript || { off: "Off", unavailable: "Unavailable or no audio track", failed: "Transcription failed", silent: "Silent", processed: "No speech detected" }[w.audio])}</p>${w.findings.map((f) => `<p>${clock(j * 12 + f.frame - 1)} · ${esc(f.item)} · ${esc(f.description)}</p>`).join("")}<button type="button" class="secondary" data-action="sheet" data-arg="${w.sheet}">View timed frames</button></details>`).join("")}</section>`,
    )
    .join("");
}
