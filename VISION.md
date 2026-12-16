# MP4 video inspections

On the production site, sign in as the operator, choose New turnover, select a property, set the due date and select MP4 files. Enable narration only with permission to process speech. Start inspection and leave the tab open until the timeline appears. There is no Gemini key requirement for this workflow.

- Film vacant rooms in slow passes. Capture important details for several seconds. Use H.264 MP4 with AAC audio for broad device support. Your browser must be able to decode the file.
- Each inspection accepts up to ten clips totaling ten minutes. Visual analysis covers consecutive 12-second sections, with one representative still per second including a final partial second. It may miss brief events. A long video or busy service may take several minutes. Transcription is optional for files up to 256 MiB with decodable audio. Silent, unavailable, and failed audio are labeled separately.
- The operator device sends numbered grids, property notes, room names, inventory, up to three reference photos and optional audio segments to Cloudflare Workers AI. The original MP4 stays on the device. TurnKey stores review grids, findings, selected evidence, summaries, review gaps and optional transcripts privately in D1. Keep the original if you need playback. Avoid faces, documents, entry codes and private conversations. Failed or abandoned uploads may leave unlinked images for retention cleanup.
- Expand timeline entries and open timed frames. Verify each finding against the stills and original video. Correct room and trade names before entering prices. Only verified scope entries should go to the owner. Silence or no findings never establishes readiness. The original model geometry remains operator measured.
- Additional photos in a video inspection are saved for manual review. Owner and vendor links expose work evidence, not the private narration or operator timeline. Reference setup and vendor proof use the separate still extraction path below.

## Hosting

The live Cloudflare Worker uses an AI binding named AI, Llama 4 Scout for visual review and Whisper Large V3 Turbo for narration. Preserve the binding on Worker updates. Other installations without a Workers AI binding use manual video frame review. The visual model may omit or misidentify items. Inspect areas outside camera coverage separately.

# Photo inspection with Gemini

Use only authorized, unoccupied property images. Exclude people, lock codes, identifying paperwork and confidential items. Current and reference images and notes are sent to Google for processing. Confirm your organization's data terms and customer permission before using the service.

## Configure and verify

Set GEMINI_API_KEY in the server environment only. GEMINI_MODEL defaults to gemini-3.5-flash-lite and can be changed to an available multimodal model supporting structured output through Gemini generateContent. See [Gemini API reference](https://ai.google.dev/api/generate-content). Run `node --test test/vision.test.js` for offline validation. For a live smoke test, stage a visible missing item in a test room, take matching photos and verify the returned evidence number and description before accepting a finding. No API key is needed for offline tests.

## Reference, proof and photo capture

The browser function `await capture(file)` returns an array of JPEG data URLs capped at 120,000 characters each. Use a JPEG, PNG, browser-supported HEIC or a locally playable video. Video capture samples up to ten evenly spaced stills, discarding audio. A long walkthrough can easily omit entire rooms. Prefer clear individual photos or short per-room clips and add close-ups of defects. Check every frame before submitting. Files are decoded and redrawn locally to remove original metadata. Use JPEG if the browser cannot decode a phone photo.

## Review

The Node function `await inspect({ images, references, notes })` accepts 1–24 current stills, 0–12 approved baseline stills and up to 4,000 characters of optional notes. Use the array order from capture. Integration limits on total upload size or number of images can be lower. The result contains candidate findings with room, item, description, trade, one-based evidence index in **current** images and model-reported confidence from 0 to 1. Treat all strings as untrusted text. Confidence is uncalibrated. Empty results do not indicate readiness. Failed requests throw an error and require retry or manual inspection.

A person must verify each observation and review all spaces omitted by sampling. Never rely on model findings for determining liability, invoicing, safety clearance or contractor authorization.
