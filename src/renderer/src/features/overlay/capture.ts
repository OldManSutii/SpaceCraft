// `mandatory`/`chromeMediaSource(Id)` are Electron/Chromium-specific extensions to
// getUserMedia's constraints that TypeScript's lib.dom types don't know about (and don't
// fit MediaStreamConstraints's declared shape at all) — this is still the documented way to
// capture one *specific, already-chosen* desktopCapturer source silently, without the
// OS-level screen-picker dialog getDisplayMedia() shows.
interface ChromeDesktopMediaStreamConstraints {
  audio: false
  video: {
    mandatory: {
      chromeMediaSource: 'desktop'
      chromeMediaSourceId: string
    }
  }
}

function waitForVideoReady(video: HTMLVideoElement): Promise<void> {
  if (video.videoWidth > 0 && video.videoHeight > 0) return Promise.resolve()
  return new Promise((resolve) => {
    const check = (): void => {
      if (video.videoWidth > 0 && video.videoHeight > 0) resolve()
      else requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  })
}

/**
 * Captures a single still frame from the given desktopCapturer source id and returns it as
 * PNG bytes, ready to hand to the existing OCR IPC channel. Screen capture only works from a
 * renderer process (it's part of the WebRTC/getUserMedia stack, which doesn't exist in
 * Electron's main process) — main's role (src/main/overlay.ts) is limited to listing sources
 * via desktopCapturer.getSources(); the actual pixel capture happens here. The stream is torn
 * down immediately after grabbing one frame rather than held open, since this is
 * capture-on-demand / periodic-poll, not a live video feed.
 */
export async function captureFrame(sourceId: string): Promise<Uint8Array> {
  const constraints: ChromeDesktopMediaStreamConstraints = {
    audio: false,
    video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId } }
  }
  const stream = await navigator.mediaDevices.getUserMedia(constraints as MediaStreamConstraints)
  try {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    await video.play()
    await waitForVideoReady(video)

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context unavailable')
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Failed to encode captured frame as PNG')
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    stream.getTracks().forEach((t) => t.stop())
  }
}
