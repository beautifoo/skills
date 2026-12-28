// recording.test.ts loads this into the driver. It brings the last picture of a capture once more when
// the next capture starts, as Chrome does when it needs long to compress a picture.
let last: string | null = null;

globalThis.WebSocket = class extends WebSocket {
  constructor(url: string | URL) {
    super(url);
    this.addEventListener("message", ({ data }) => {
      if (String(data).includes('"Page.screencastFrame"')) last = String(data);
    });
  }

  override send(text: string): void {
    if (last != null && text.includes('"Page.startScreencast"')) this.dispatchEvent(new MessageEvent("message", { data: last }));
    super.send(text);
  }
};
