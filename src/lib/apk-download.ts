import Swal from "sweetalert2";
import { CONTACT } from "../data/content";

const FILE_NAME = "Mufudzi Tracking App.apk";
const GREEN = "#82b718";

function formatMb(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function progressHtml(percent: number | null, loaded: number, total: number) {
  const width = percent ?? 100;
  const label = percent == null ? formatMb(loaded) : `${percent}%`;
  const detail = total > 0 ? `${formatMb(loaded)} of ${formatMb(total)}` : "Downloading…";
  return `
    <div style="margin-top:8px">
      <div style="font-size:32px;font-weight:700;color:#1f261a">${label}</div>
      <div style="margin-top:12px;height:10px;border-radius:999px;background:#eef6df;overflow:hidden">
        <div style="height:100%;width:${width}%;background:${GREEN};transition:width .2s"></div>
      </div>
      <div style="margin-top:8px;font-size:13px;color:#565656">${detail}</div>
    </div>`;
}

function saveBlob(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = FILE_NAME;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function downloadApkWithAlerts() {
  const confirm = await Swal.fire({
    icon: "question",
    title: "Download the Android app?",
    html: `This downloads <b>${FILE_NAME}</b> to your phone so you can install Mufudzi.`,
    showCancelButton: true,
    confirmButtonText: "Yes, download",
    cancelButtonText: "Cancel",
    confirmButtonColor: GREEN,
    reverseButtons: true,
  });
  if (!confirm.isConfirmed) return;

  Swal.fire({
    title: "Downloading app",
    html: progressHtml(0, 0, 0),
    allowOutsideClick: false,
    allowEscapeKey: false,
    showConfirmButton: false,
  });

  try {
    const response = await fetch(CONTACT.apk, { cache: "no-store" });
    if (!response.ok || !response.body) throw new Error(`Download failed (${response.status})`);

    const total = Number(response.headers.get("content-length")) || 0;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    let lastPercent = -1;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      const percent = total > 0 ? Math.min(100, Math.floor((loaded / total) * 100)) : null;
      if (percent !== lastPercent) {
        lastPercent = percent ?? -1;
        Swal.update({ html: progressHtml(percent, loaded, total) });
      }
    }

    saveBlob(new Blob(chunks as BlobPart[], { type: "application/vnd.android.package-archive" }));

    await Swal.fire({
      icon: "success",
      title: "Download complete",
      html: `
        <p><b>${FILE_NAME}</b> is saved to your phone.</p>
        <p style="margin-top:10px;font-size:14px;color:#565656;text-align:left">
          Find it in your <b>Downloads</b> folder — open the <b>Files</b> app (or your browser’s
          <b>Downloads</b> list) and tap the file to install. If asked, allow installs from this browser.
        </p>`,
      confirmButtonText: "Got it",
      confirmButtonColor: GREEN,
    });
  } catch {
    await Swal.fire({
      icon: "error",
      title: "Download failed",
      text: "Check your connection and try again.",
      confirmButtonColor: GREEN,
    });
  }
}
