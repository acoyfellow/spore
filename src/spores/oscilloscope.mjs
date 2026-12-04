export const OSC_FAULTS = {
  steady: { id: "steady", label: "Steady Heartbeat", syscalls: 24, taintHex: "0x0000000000000000", walPages: 6, faultLevel: 0 },
  syscall: { id: "syscall", label: "Syscall Storm", syscalls: 420, taintHex: "0x0000000000000002", walPages: 18, faultLevel: 2 },
  taint: { id: "taint", label: "kw_warden Taint Spike", syscalls: 185, taintHex: "0x000000000000000F", walPages: 12, faultLevel: 3 },
  diskcut: { id: "diskcut", label: "FaultDisk Power Cut", syscalls: 96, taintHex: "0x0000000000000014", walPages: 44, faultLevel: 4 },
};

export function buildOscilloscopeC() {
  return `#include "spore_fb.h"

int main(void) {
  if (fb_open() < 0) return 1;
  uint32_t frame = 0;
  int syscalls = 24, wal = 6, fault = 0;
  char hex[32] = "0x0000000000000000";
  int hist_sys[120];
  int hist_wal[120];
  for (int i = 0; i < 120; i++) { hist_sys[i] = 16; hist_wal[i] = 8; }

  for (;;) {
    if ((frame % 8) == 0) {
      FILE *mf = fopen("/workspace/osc.metrics", "r");
      if (mf) {
        fscanf(mf, "%d %d %d %31s", &syscalls, &wal, &fault, hex);
        fclose(mf);
      }
    }
    for (int i = 0; i < 119; i++) {
      hist_sys[i] = hist_sys[i + 1];
      hist_wal[i] = hist_wal[i + 1];
    }
    int jitter = ((frame * 17 + syscalls * 3) % 19) - 9;
    int s_val = (syscalls / 5) + jitter + (fault * 8);
    if (s_val < 4) s_val = 4;
    if (s_val > 76) s_val = 76;
    hist_sys[119] = s_val;
    int w_val = (wal * 2) + ((frame * 11) % 7);
    if (w_val > 56) w_val = 56;
    hist_wal[119] = w_val;

    fb_clear(0x050907);
    fb_rect(0, 0, FB_W, 24, 0x0B150E);
    fb_rect(0, 24, FB_W, 1, fault >= 3 ? 0xEF4444 : 0x22C55E);
    fb_text(10, 8, "SPORE KERNEL OSCILLOSCOPE  /dev/fb0", 0x84FF4E, 1);
    fb_text(350, 8, fault >= 3 ? "ALERT" : "NOMINAL", fault >= 3 ? 0xF87171 : 0x4ADE80, 1);

    for (int gx = 16; gx < 464; gx += 32) fb_rect(gx, 36, 1, 176, 0x102016);
    for (int gy = 36; gy <= 212; gy += 22) fb_rect(16, gy, 448, 1, 0x102016);
    fb_rect(16, 36, 448, 1, 0x1F3A28);
    fb_rect(16, 212, 448, 1, 0x1F3A28);

    for (int i = 0; i < 119; i++) {
      int x = 18 + i * 3 + (i * 2) / 3;
      int y1 = 122 - hist_sys[i];
      int y2 = 206 - hist_wal[i];
      uint32_t c1 = fault >= 3 ? 0xF87171 : 0x84FF4E;
      fb_rect(x, y1, 3, 3, c1);
      fb_rect(x, y2, 3, 2, 0xF59E0B);
    }

    fb_rect(16, 224, 216, 84, 0x0B150E);
    fb_rect(248, 224, 216, 84, 0x0B150E);
    fb_text(26, 234, "KW_WARDEN BITBOARD", 0x8AA391, 1);
    fb_text(26, 250, hex, fault >= 3 ? 0xF87171 : 0x84FF4E, 1);
    char b1[48];
    snprintf(b1, sizeof(b1), "SYSCALLS/S: %d", syscalls);
    fb_text(26, 272, b1, 0xECFDF2, 1);
    snprintf(b1, sizeof(b1), "FAULT LVL : %d", fault);
    fb_text(26, 288, b1, fault ? 0xF59E0B : 0x4ADE80, 1);

    long mt = 0, ma = 0;
    FILE *mi = fopen("/proc/meminfo", "r");
    if (mi) {
      char ln[96];
      while (fgets(ln, sizeof(ln), mi)) {
        if (strncmp(ln, "MemTotal:", 9) == 0) mt = atol(ln + 9);
        if (strncmp(ln, "MemAvailable:", 13) == 0) ma = atol(ln + 13);
      }
      fclose(mi);
    }
    fb_text(258, 234, "SQLITE WAL + LINUX RAM", 0x8AA391, 1);
    snprintf(b1, sizeof(b1), "WAL PAGES : %d", wal);
    fb_text(258, 252, b1, 0xF59E0B, 1);
    snprintf(b1, sizeof(b1), "FREE RAM  : %ld/%ldM", ma / 1024, mt / 1024);
    fb_text(258, 272, b1, 0xECFDF2, 1);
    snprintf(b1, sizeof(b1), "FRAME     : %u", frame);
    fb_text(258, 288, b1, 0x677B6E, 1);

    fb_present();
    frame++;
    usleep(60000);
  }
  return 0;
}
`;
}

export async function runOscilloscopeLab({ env, fault = "steady", box = "lab-oscilloscope" }) {
  const f = OSC_FAULTS[fault] || OSC_FAULTS.steady;
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;

  await stub.fetch(
    new Request(`https://spore.internal/file${q}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        path: "/workspace/osc.metrics",
        content: `${f.syscalls} ${f.walPages} ${f.faultLevel} ${f.taintHex}\n`,
      }),
    })
  );

  const launchRes = await stub
    .fetch(
      new Request(`https://spore.internal/display/evolve${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customSource: buildOscilloscopeC(),
          appId: "custom",
          summary: `Kernel oscilloscope (${f.label})`,
        }),
      })
    )
    .then((r) => r.json());

  return {
    ...launchRes,
    box,
    fault: f,
    faults: Object.values(OSC_FAULTS),
    zeroContainers: true,
  };
}
