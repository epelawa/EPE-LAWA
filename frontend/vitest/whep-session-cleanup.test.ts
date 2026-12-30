import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { whepPlay, WhepNotStarted } from "../apps/main/lib/whep";
const url = "https://customer-synthetic.cloudflarestream.com/synthetic/webRTC/play";
const http = vi.fn();
let pc: { close: ReturnType<typeof vi.fn>; addTransceiver: ReturnType<typeof vi.fn>; addEventListener: ReturnType<typeof vi.fn>; createOffer: ReturnType<typeof vi.fn>; setLocalDescription: ReturnType<typeof vi.fn>; setRemoteDescription: ReturnType<typeof vi.fn>; localDescription: { sdp: string }; iceGatheringState: string };
beforeEach(() => {
  pc = { close: vi.fn(), addTransceiver: vi.fn(), addEventListener: vi.fn(), createOffer: vi.fn(async () => ({})), setLocalDescription: vi.fn(async () => {}), setRemoteDescription: vi.fn(async () => {}), localDescription: { sdp: "synthetic-offer" }, iceGatheringState: "complete" };
  vi.stubGlobal("RTCPeerConnection", function() { return pc; });
  vi.stubGlobal("MediaStream", class { getTracks() { return []; } });
  vi.stubGlobal("fetch", http); http.mockReset().mockResolvedValue({ status: 201, headers: new Headers({ location: "/synthetic/session" }), text: async () => "synthetic-answer" });
});
afterEach(() => vi.unstubAllGlobals());
it("closes and deletes an established session exactly once", async () => {
  const ctrl = new AbortController(); const session = await whepPlay(url, vi.fn(), ctrl.signal);
  ctrl.abort(); session.close();
  expect(pc.close).toHaveBeenCalledTimes(1);
  expect(http).toHaveBeenCalledTimes(2);
  expect(http.mock.calls[1]).toEqual(["https://customer-synthetic.cloudflarestream.com/synthetic/session", { method: "DELETE", keepalive: true }]);
});
it("aborts an in-flight SDP request and closes the peer before it can deliver", async () => {
  const ctrl = new AbortController();
  let started!: () => void;
  const waiting = new Promise<void>((resolve) => { started = resolve; });
  http.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError"))); started();
  }));
  const pending = whepPlay(url, vi.fn(), ctrl.signal);
  await waiting; ctrl.abort(); await expect(pending).rejects.toThrow();
  expect(pc.close).toHaveBeenCalledTimes(1); expect(http).toHaveBeenCalledTimes(1);
});
it("makes no request for an already cancelled viewing attempt", async () => {
  await expect(whepPlay(url, vi.fn(), AbortSignal.abort())).rejects.toThrow(); expect(http).not.toHaveBeenCalled(); expect(pc.addTransceiver).not.toHaveBeenCalled();
});
it("deletes the provider resource if SDP application fails", async () => {
  pc.setRemoteDescription.mockRejectedValue(new Error("invalid SDP"));
  await expect(whepPlay(url, vi.fn())).rejects.toThrow("invalid SDP"); expect(pc.close).toHaveBeenCalledTimes(1);
  expect(http.mock.calls[1][1].method).toBe("DELETE");
});
it("does not delete a foreign origin supplied in a location header", async () => {
  http.mockResolvedValue({ status: 201, headers: new Headers({ location: "https://other.invalid/session" }), text: async () => "synthetic" });
  (await whepPlay(url, vi.fn())).close(); expect(http).toHaveBeenCalledTimes(1);
});
it("closes not-started sessions without scheduling retries inside the transport", async () => {
  http.mockResolvedValue({ status: 404 }); await expect(whepPlay(url, vi.fn())).rejects.toBeInstanceOf(WhepNotStarted);
  expect(pc.close).toHaveBeenCalledTimes(1); expect(http).toHaveBeenCalledTimes(1);
});
