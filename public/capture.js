// All decoding happens locally. Only re-encoded stills leave the browser.
export function frame(source, width, height) {
  if (!(width && height)) throw Error("The media has no visible image.");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const scale = Math.min(1, 1280 / Math.max(width, height));
  for (let i = 0; i < 5; i++) {
    canvas.width = Math.max(1, Math.round(width * scale * 0.78 ** i));
    canvas.height = Math.max(1, Math.round(height * scale * 0.78 ** i));
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.81 - i * 0.055);
    if (data.startsWith("data:image/jpeg;base64,") && data.length <= 120000)
      return data;
  }
  throw Error("Cannot compress this image. Try a smaller photo.");
}

export function wait(media, event, start) {
  return new Promise((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer);
      media.removeEventListener(event, done);
      media.removeEventListener("error", fail);
    }
    function done() {
      cleanup();
      resolve();
    }
    function fail() {
      cleanup();
      reject(
        Error(
          "Cannot decode this file. Use JPEG, PNG, WebP or a video playable on this device.",
        ),
      );
    }
    const timer = setTimeout(fail, 20000);
    media.addEventListener(event, done);
    media.addEventListener("error", fail);
    try {
      start();
    } catch {
      fail();
    }
  });
}

export async function capture(file) {
  if (!file?.size) throw Error("Choose a nonempty photo or video.");
  const video = file.type.startsWith("video/") || /\.mp4$/i.test(file.name);
  if (!video && !/^image\/(jpe?g|png|webp|avif|heic|heif)$/i.test(file.type)) {
    throw Error("Choose a supported photo or video.");
  }
  const media = document.createElement(video ? "video" : "img");
  const url = URL.createObjectURL(file);
  try {
    if (!video) {
      await wait(media, "load", () => {
        media.src = url;
      });
      return [frame(media, media.naturalWidth, media.naturalHeight)];
    }
    media.muted = true;
    media.playsInline = true;
    media.preload = "auto";
    await wait(media, "loadedmetadata", () => {
      media.src = url;
    });
    const duration = media.duration;
    if (!Number.isFinite(duration) || duration <= 0)
      throw Error("Video duration unavailable. Try a saved clip.");
    const result = [];
    const count = Math.min(10, Math.ceil(duration / 2));
    for (let i = 0; i < count; i++) {
      await wait(media, "seeked", () => {
        media.currentTime = (duration * (i + 0.5)) / count;
      });
      result.push(frame(media, media.videoWidth, media.videoHeight));
    }
    return result;
  } finally {
    media.removeAttribute("src");
    if (video) media.load();
    URL.revokeObjectURL(url);
  }
}
