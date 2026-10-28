"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Component, type ReactNode, useState } from "react";

const Scanner = dynamic(
  () => import("@yudiel/react-qr-scanner").then((module) => module.Scanner),
  {
    ssr: false,
    loading: () => <p role="status">Loading camera…</p>,
  },
);

class ScannerErrorBoundary extends Component<
  { children: ReactNode; onError: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    if (this.state.failed) {
      return <p role="alert">The scanner could not start. Check camera access and try again.</p>;
    }
    return this.props.children;
  }
}

function cameraErrorMessage(error: unknown) {
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Allow camera access in this site’s browser settings, then try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found on this device.";
  }
  return `Could not access the camera${name ? ` (${name})` : ""}. Check that it is available, then try again.`;
}

export default function ScanPage() {
  const router = useRouter();
  const [active, setActive] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState("");
  const [scannerAttempt, setScannerAttempt] = useState(0);

  async function startCamera() {
    setError("");
    if (!window.isSecureContext) {
      setError("Camera access requires HTTPS. Open this page at https://<laptop-IP>:3000, then try again.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser does not provide camera access. Open the site in a supported browser over HTTPS.");
      return;
    }

    setRequesting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      stream.getTracks().forEach((track) => track.stop());
      setScannerAttempt((attempt) => attempt + 1);
      setActive(true);
    } catch (cause) {
      setError(cameraErrorMessage(cause));
    } finally {
      setRequesting(false);
    }
  }

  function onScan(codes: { rawValue: string }[]) {
    const raw = codes[0]?.rawValue;
    if (!raw) return;

    try {
      const url = new URL(raw);
      const id = url.searchParams.get("id");
      if (url.origin !== location.origin || url.pathname !== "/qr/approve" || !id) {
        setError("Not a login QR for this site.");
        return;
      }
      router.push(`/qr/approve?id=${encodeURIComponent(id)}`);
    } catch {
      setError("Not a login QR for this site.");
    }
  }

  return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Scan login QR</h1>
      {!active ? (
        <>
          <button className="rounded-lg border px-4 py-2" onClick={startCamera} disabled={requesting}>
            {requesting ? "Waiting for camera permission…" : "Start camera"}
          </button>
          {requesting && <p role="status">Respond to the camera permission prompt in Chrome. If none appears, check this site’s camera permission in Chrome settings.</p>}
        </>
      ) : (
        <ScannerErrorBoundary onError={() => setError("The scanner failed. Check camera access and try again.")}>
          <div style={{ maxWidth: 360 }}>
            <Scanner
              key={scannerAttempt}
              onScan={onScan}
              onError={(cause) => setError(cameraErrorMessage(cause))}
              constraints={{ facingMode: "environment" }}
            />
          </div>
        </ScannerErrorBoundary>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </main>
  );
}
