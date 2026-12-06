import type { ProgramStatus, Terminal as PiTerminal } from "@earendil-works/pi-tui";
import type { Terminal as CloudTerminal } from "cloudterm";

const enc = new TextEncoder();

export class CloudtermTerminal implements PiTerminal {
  private ct: CloudTerminal;
  private onInputHandler?: (data: string) => void;
  private onResizeHandler?: () => void;
  private onTitleCb?: (title: string) => void;
  private active = false;

  constructor(ct: CloudTerminal, opts: { readonly onTitle?: (title: string) => void } = {}) {
    this.ct = ct;
    this.onTitleCb = opts.onTitle;
  }

  get columns(): number {
    return Math.max(20, this.ct.cols);
  }

  get rows(): number {
    return Math.max(8, this.ct.rows);
  }

  get kittyProtocolActive(): boolean {
    return true;
  }

  feedInput(data: string): void {
    if (this.active) {this.onInputHandler?.(data);}
  }

  notifyResize(): void {
    if (this.active) {this.onResizeHandler?.();}
  }

  start(onInput: (data: string) => void, onResize: () => void): void {
    this.onInputHandler = onInput;
    this.onResizeHandler = onResize;
    this.active = true;
    this.write("\u001b[>1u");
  }

  stop(): void {
    this.active = false;
    this.onInputHandler = undefined;
    this.onResizeHandler = undefined;
  }

  async drainInput(): Promise<void> {}

  write(data: string): void {
    this.ct.write(enc.encode(data));
  }

  moveBy(lines: number): void {
    if (lines > 0) {this.write(`\u001b[${lines}B`);}
    else if (lines < 0) {this.write(`\u001b[${-lines}A`);}
  }

  hideCursor(): void {
    this.write("\u001b[?25l");
  }

  showCursor(): void {
    this.write("\u001b[?25h");
  }

  clearLine(): void {
    this.write("\u001b[2K\r");
  }

  clearFromCursor(): void {
    this.write("\u001b[J");
  }

  clearScreen(): void {
    this.write("\u001b[2J\u001b[H");
  }

  setTitle(title: string): void {
    this.onTitleCb?.(title);
  }

  setProgress(_active: boolean): void {}

  setProgramStatus(_status: ProgramStatus): void {}
}
