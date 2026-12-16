# Walkthrough review

Use only authorized, unoccupied property images. Exclude people, lock codes, identifying paperwork and confidential items. Current and reference images and notes are sent to Google for processing. Confirm your organization's data terms and customer permission before using the service.

## Configure and verify

Set GEMINI_API_KEY in the server environment only. GEMINI_MODEL defaults to gemini-3.5-flash-lite and can be changed to an available multimodal model supporting structured output through Gemini generateContent. See [Gemini API reference](https://ai.google.dev/api/generate-content). Run `node --test test/vision.test.js` for offline validation. For a live smoke test, stage a visible missing item in a test room, take matching photos and verify the returned evidence number and description before accepting a finding. No API key is needed for offline tests.

## Capture

The browser function `await capture(file)` returns an array of JPEG data URLs capped at 120,000 characters each. Use a JPEG, PNG, browser-supported HEIC or a locally playable video. Video capture samples up to ten evenly spaced stills, discarding audio. A long walkthrough can easily omit entire rooms. Prefer clear individual photos or short per-room clips and add close-ups of defects. Check every frame before submitting. Files are decoded and redrawn locally to remove original metadata. Use JPEG if the browser cannot decode a phone photo.

## Review

The Node function `await inspect({ images, references, notes })` accepts 1–24 current stills, 0–12 approved baseline stills and up to 4,000 characters of optional notes. Use the array order from capture. Integration limits on total upload size or number of images can be lower. The result contains candidate findings with room, item, description, trade, one-based evidence index in **current** images and model-reported confidence from 0 to 1. Treat all strings as untrusted text. Confidence is uncalibrated. Empty results do not indicate readiness. Failed requests throw an error and require retry or manual inspection.

A person must verify each observation and review all spaces omitted by sampling. Never rely on model findings for determining liability, invoicing, safety clearance or contractor authorization.
