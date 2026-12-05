export const GUI_LAB_BOX = "lab-gui";
export const GUI_DEFAULT_WIDTH = 480;
export const GUI_DEFAULT_HEIGHT = 320;

export const GUI_THEMES = {
  spore: {
    name: "Spore Emerald",
    bg: "0x00070B08",
    panel: "0x000D1610",
    border: "0x001E3024",
    accent: "0x0084FF4E",
    accent2: "0x0022C55E",
    text: "0x00ECFDF2",
    muted: "0x008AA38F",
  },
  cyberpunk: {
    name: "Cyberpunk Neon",
    bg: "0x00090614",
    panel: "0x00140D28",
    border: "0x005B21B6",
    accent: "0x00FF2E97",
    accent2: "0x0000F0FF",
    text: "0x00F8FAFC",
    muted: "0x00A78BFA",
  },
  amber: {
    name: "Amber Phosphor",
    bg: "0x00100B05",
    panel: "0x001C1308",
    border: "0x005C3A12",
    accent: "0x00FFB000",
    accent2: "0x00F97316",
    text: "0x00FEF3C7",
    muted: "0x00B48A5A",
  },
};

export const SPORE_FB_HEADER_C = `#ifndef SPORE_FB_H
#define SPORE_FB_H
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>

#define FBIOGET_VSCREENINFO 0x4600
#define FBIOGET_FSCREENINFO 0x4602
#define EV_KEY 0x01
#define EV_ABS 0x03
#define ABS_X 0x00
#define ABS_Y 0x01
#define BTN_LEFT 0x110
#define ABS_MAX_VAL 32767

#define KEY_ESC 1
#define KEY_1 2
#define KEY_2 3
#define KEY_3 4
#define KEY_4 5
#define KEY_5 6
#define KEY_6 7
#define KEY_7 8
#define KEY_8 9
#define KEY_9 10
#define KEY_0 11
#define KEY_BACKSPACE 14
#define KEY_ENTER 28
#define KEY_A 30
#define KEY_S 31
#define KEY_D 32
#define KEY_W 17
#define KEY_SPACE 57
#define KEY_UP 103
#define KEY_LEFT 105
#define KEY_RIGHT 106
#define KEY_DOWN 108

struct fb_bitfield { uint32_t offset, length, msb_right; };
struct fb_var_screeninfo {
  uint32_t xres, yres, xres_virtual, yres_virtual, xoffset, yoffset, bits_per_pixel, grayscale;
  struct fb_bitfield red, green, blue, transp;
  uint32_t nonstd, activate, height, width, accel_flags, pixclock;
  uint32_t left_margin, right_margin, upper_margin, lower_margin, hsync_len, vsync_len;
  uint32_t sync, vmode, rotate, colorspace, reserved[4];
};
struct fb_fix_screeninfo {
  char id[16];
  unsigned long smem_start;
  uint32_t smem_len, type, type_aux, visual;
  uint16_t xpanstep, ypanstep, ywrapstep;
  uint32_t line_length;
  unsigned long mmio_start;
  uint32_t mmio_len, accel;
  uint16_t capabilities, reserved[2];
};
struct input_event {
  long tv_sec;
  long tv_usec;
  uint16_t type;
  uint16_t code;
  int32_t value;
};

static const uint8_t SFB_FONT[44][7] = {
  {0x0E,0x11,0x13,0x15,0x19,0x11,0x0E},
  {0x04,0x0C,0x04,0x04,0x04,0x04,0x0E},
  {0x0E,0x11,0x01,0x02,0x04,0x08,0x1F},
  {0x1F,0x02,0x04,0x02,0x01,0x11,0x0E},
  {0x02,0x06,0x0A,0x12,0x1F,0x02,0x02},
  {0x1F,0x10,0x1E,0x01,0x01,0x11,0x0E},
  {0x06,0x08,0x10,0x1E,0x11,0x11,0x0E},
  {0x1F,0x01,0x02,0x04,0x08,0x08,0x08},
  {0x0E,0x11,0x11,0x0E,0x11,0x11,0x0E},
  {0x0E,0x11,0x11,0x0F,0x01,0x02,0x0C},
  {0x0E,0x11,0x11,0x1F,0x11,0x11,0x11},
  {0x1E,0x11,0x11,0x1E,0x11,0x11,0x1E},
  {0x0E,0x11,0x10,0x10,0x10,0x11,0x0E},
  {0x1C,0x12,0x11,0x11,0x11,0x12,0x1C},
  {0x1F,0x10,0x10,0x1E,0x10,0x10,0x1F},
  {0x1F,0x10,0x10,0x1E,0x10,0x10,0x10},
  {0x0E,0x11,0x10,0x17,0x11,0x11,0x0F},
  {0x11,0x11,0x11,0x1F,0x11,0x11,0x11},
  {0x0E,0x04,0x04,0x04,0x04,0x04,0x0E},
  {0x07,0x02,0x02,0x02,0x02,0x12,0x0C},
  {0x11,0x12,0x14,0x18,0x14,0x12,0x11},
  {0x10,0x10,0x10,0x10,0x10,0x10,0x1F},
  {0x11,0x1B,0x15,0x15,0x11,0x11,0x11},
  {0x11,0x19,0x15,0x13,0x11,0x11,0x11},
  {0x0E,0x11,0x11,0x11,0x11,0x11,0x0E},
  {0x1E,0x11,0x11,0x1E,0x10,0x10,0x10},
  {0x0E,0x11,0x11,0x11,0x15,0x12,0x0D},
  {0x1E,0x11,0x11,0x1E,0x14,0x12,0x11},
  {0x0F,0x10,0x10,0x0E,0x01,0x01,0x1E},
  {0x1F,0x04,0x04,0x04,0x04,0x04,0x04},
  {0x11,0x11,0x11,0x11,0x11,0x11,0x0E},
  {0x11,0x11,0x11,0x11,0x11,0x0A,0x04},
  {0x11,0x11,0x11,0x15,0x15,0x1B,0x11},
  {0x11,0x11,0x0A,0x04,0x0A,0x11,0x11},
  {0x11,0x11,0x0A,0x04,0x04,0x04,0x04},
  {0x1F,0x01,0x02,0x04,0x08,0x10,0x1F},
  {0x00,0x04,0x00,0x00,0x00,0x04,0x00},
  {0x00,0x00,0x00,0x00,0x00,0x0C,0x0C},
  {0x01,0x02,0x02,0x04,0x08,0x08,0x10},
  {0x00,0x04,0x04,0x1F,0x04,0x04,0x00},
  {0x00,0x00,0x00,0x1F,0x00,0x00,0x00},
  {0x00,0x11,0x0A,0x04,0x0A,0x11,0x00},
  {0x00,0x00,0x1F,0x00,0x1F,0x00,0x00},
  {0x04,0x04,0x04,0x04,0x04,0x00,0x04}
};

static uint32_t *sfb_mem = NULL;
static uint32_t *sfb_back = NULL;
static int sfb_w = 480, sfb_h = 320, sfb_stride = 480;
static int sfb_ev_fds[4], sfb_ev_count = 0;
static int sfb_ptr_x = 240, sfb_ptr_y = 160, sfb_btn = 0, sfb_btn_just = 0, sfb_ev_total = 0;
static uint8_t sfb_keys[256];
static uint8_t sfb_keys_just[256];

static int sfb_glyph(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'A' && c <= 'Z') return 10 + (c - 'A');
  if (c >= 'a' && c <= 'z') return 10 + (c - 'a');
  if (c == ':') return 36;
  if (c == '.') return 37;
  if (c == '/') return 38;
  if (c == '+') return 39;
  if (c == '-') return 40;
  if (c == '*') return 41;
  if (c == '=') return 42;
  if (c == '!') return 43;
  return -1;
}

static int sfb_init(void) {
  int fd = open("/dev/fb0", O_RDWR);
  if (fd < 0) return -1;
  struct fb_var_screeninfo vi;
  struct fb_fix_screeninfo fi;
  memset(&vi, 0, sizeof(vi));
  memset(&fi, 0, sizeof(fi));
  ioctl(fd, FBIOGET_VSCREENINFO, &vi);
  ioctl(fd, FBIOGET_FSCREENINFO, &fi);
  if (vi.xres >= 64 && vi.yres >= 64) { sfb_w = (int)vi.xres; sfb_h = (int)vi.yres; }
  sfb_stride = fi.line_length ? (int)(fi.line_length / 4) : sfb_w;
  sfb_mem = (uint32_t *)mmap(NULL, (size_t)sfb_stride * (size_t)sfb_h * 4, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
  if (sfb_mem == MAP_FAILED) return -2;
  sfb_back = (uint32_t *)calloc((size_t)sfb_w * (size_t)sfb_h, 4);
  for (int i = 0; i < 4; i++) {
    char p[32];
    snprintf(p, sizeof(p), "/dev/input/event%d", i);
    int efd = open(p, O_RDONLY | O_NONBLOCK);
    if (efd >= 0) sfb_ev_fds[sfb_ev_count++] = efd;
  }
  return 0;
}

static void sfb_poll_input(void) {
  sfb_btn_just = 0;
  memset(sfb_keys_just, 0, sizeof(sfb_keys_just));
  for (int i = 0; i < sfb_ev_count; i++) {
    struct input_event ev;
    while (read(sfb_ev_fds[i], &ev, sizeof(ev)) == (ssize_t)sizeof(ev)) {
      sfb_ev_total++;
      if (ev.type == EV_ABS && ev.code == ABS_X) {
        sfb_ptr_x = (int)((long long)ev.value * sfb_w / (ABS_MAX_VAL + 1));
      } else if (ev.type == EV_ABS && ev.code == ABS_Y) {
        sfb_ptr_y = (int)((long long)ev.value * sfb_h / (ABS_MAX_VAL + 1));
      } else if (ev.type == EV_KEY && ev.code == BTN_LEFT) {
        int next = ev.value ? 1 : 0;
        if (next && !sfb_btn) sfb_btn_just = 1;
        sfb_btn = next;
      } else if (ev.type == EV_KEY && ev.code < 256) {
        int next = ev.value ? 1 : 0;
        if (next && !sfb_keys[ev.code]) sfb_keys_just[ev.code] = 1;
        sfb_keys[ev.code] = (uint8_t)next;
      }
    }
  }
}

static void sfb_px(int x, int y, uint32_t c) {
  if (x >= 0 && x < sfb_w && y >= 0 && y < sfb_h) sfb_back[y * sfb_w + x] = c;
}

static void sfb_rect(int x, int y, int w, int h, uint32_t c) {
  int x0 = x < 0 ? 0 : x, y0 = y < 0 ? 0 : y;
  int x1 = x + w > sfb_w ? sfb_w : x + w, y1 = y + h > sfb_h ? sfb_h : y + h;
  for (int yy = y0; yy < y1; yy++) {
    uint32_t *row = sfb_back + yy * sfb_w;
    for (int xx = x0; xx < x1; xx++) row[xx] = c;
  }
}

static void sfb_stroke(int x, int y, int w, int h, uint32_t c) {
  sfb_rect(x, y, w, 1, c);
  sfb_rect(x, y + h - 1, w, 1, c);
  sfb_rect(x, y, 1, h, c);
  sfb_rect(x + w - 1, y, 1, h, c);
}

static void sfb_circle(int cx, int cy, int r, uint32_t c) {
  int rr = r * r;
  for (int dy = -r; dy <= r; dy++) {
    for (int dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy <= rr) sfb_px(cx + dx, cy + dy, c);
    }
  }
}

static void sfb_text(int x, int y, const char *s, uint32_t c) {
  int cx = x;
  for (; *s; s++) {
    int gi = sfb_glyph(*s);
    if (gi >= 0) {
      for (int r = 0; r < 7; r++) {
        uint8_t bits = SFB_FONT[gi][r];
        for (int col = 0; col < 5; col++) {
          if (bits & (1 << (4 - col))) sfb_px(cx + col, y + r, c);
        }
      }
    }
    cx += 6;
  }
}

static void sfb_text2(int x, int y, const char *s, uint32_t c) {
  int cx = x;
  for (; *s; s++) {
    int gi = sfb_glyph(*s);
    if (gi >= 0) {
      for (int r = 0; r < 7; r++) {
        uint8_t bits = SFB_FONT[gi][r];
        for (int col = 0; col < 5; col++) {
          if (bits & (1 << (4 - col))) sfb_rect(cx + col * 2, y + r * 2, 2, 2, c);
        }
      }
    }
    cx += 12;
  }
}

static void sfb_cursor(void) {
  for (int dy = 0; dy < 12; dy++) {
    for (int dx = 0; dx <= dy && dx < 9; dx++) {
      uint32_t c = (dx == 0 || dx == dy || dy == 11) ? 0x00070B08 : 0x00FFFFFF;
      sfb_px(sfb_ptr_x + dx, sfb_ptr_y + dy, c);
    }
  }
}

static void sfb_present(void) {
  for (int y = 0; y < sfb_h; y++) {
    memcpy(sfb_mem + y * sfb_stride, sfb_back + y * sfb_w, (size_t)sfb_w * 4);
  }
}

static void sfb_sleep_ms(int ms) {
  struct timespec ts;
  ts.tv_sec = ms / 1000;
  ts.tv_nsec = (long)(ms % 1000) * 1000000L;
  nanosleep(&ts, NULL);
}
#endif
`;

export function buildHudAppC(themeKey = "spore") {
  const t = GUI_THEMES[themeKey] || GUI_THEMES.spore;
  return `#include "spore_fb.h"

#define THEME_BG ${t.bg}
#define THEME_PANEL ${t.panel}
#define THEME_BORDER ${t.border}
#define THEME_ACCENT ${t.accent}
#define THEME_ACCENT2 ${t.accent2}
#define THEME_TEXT ${t.text}
#define THEME_MUTED ${t.muted}

static int read_mem_kb(const char *key) {
  FILE *f = fopen("/proc/meminfo", "r");
  if (!f) return 0;
  char line[128];
  int kb = 0;
  size_t klen = strlen(key);
  while (fgets(line, sizeof(line), f)) {
    if (strncmp(line, key, klen) == 0) { kb = atoi(line + klen); break; }
  }
  fclose(f);
  return kb;
}

static int read_uptime_s(void) {
  FILE *f = fopen("/proc/uptime", "r");
  if (!f) return 0;
  double u = 0;
  fscanf(f, "%lf", &u);
  fclose(f);
  return (int)u;
}

static void draw_spore_moon(int cx, int cy, int r, int tick) {
  int ox = r * 38 / 100, oy = -r * 34 / 100, cr = r * 78 / 100;
  int rr = r * r, crr = cr * cr;
  for (int dy = -r; dy <= r; dy++) {
    for (int dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy <= rr) {
        int cdx = dx - ox, cdy = dy - oy;
        if (cdx * cdx + cdy * cdy > crr) sfb_px(cx + dx, cy + dy, THEME_ACCENT2);
      }
    }
  }
  int bob = ((tick / 10) % 4) - 1;
  sfb_circle(cx + r * 24 / 100, cy - r * 32 / 100 + bob, r / 7 + 1, THEME_ACCENT);
  sfb_circle(cx + r * 62 / 100, cy - r * 14 / 100 - bob, r / 9 + 1, THEME_ACCENT2);
  sfb_circle(cx + r * 52 / 100, cy - r * 62 / 100, r / 12 + 1, 0x0014B8A6);
}

int main(void) {
  if (sfb_init() < 0) return 1;
  int tick = 0, mem_tot = 65536, mem_avail = 32768, up = 0;
  int hist[32];
  for (int i = 0; i < 32; i++) hist[i] = 18 + (i * 7) % 34;

  while (1) {
    sfb_poll_input();
    if (tick % 20 == 0) {
      mem_tot = read_mem_kb("MemTotal:");
      if (mem_tot <= 0) mem_tot = 65536;
      mem_avail = read_mem_kb("MemAvailable:");
      up = read_uptime_s();
      for (int i = 0; i < 31; i++) hist[i] = hist[i + 1];
      hist[31] = 14 + ((tick / 20 * 13 + sfb_ev_total * 5) % 42);
    }

    sfb_rect(0, 0, sfb_w, sfb_h, THEME_BG);
    sfb_rect(0, 0, sfb_w, 26, THEME_PANEL);
    sfb_rect(0, 26, sfb_w, 1, THEME_BORDER);
    sfb_text(10, 9, "SPORE.OS  HUD  LINUX 7.3 AARCH64", THEME_ACCENT);
    char ft[32];
    snprintf(ft, sizeof(ft), "F:%d", tick);
    sfb_text(sfb_w - 64, 9, ft, THEME_MUTED);

    sfb_rect(12, 38, 222, 146, THEME_PANEL);
    sfb_stroke(12, 38, 222, 146, THEME_BORDER);
    sfb_text(22, 48, "RUNTIME :: PURE DURABLE OBJECT", THEME_TEXT);
    draw_spore_moon(122, 118, 42, tick);

    sfb_rect(246, 38, 222, 146, THEME_PANEL);
    sfb_stroke(246, 38, 222, 146, THEME_BORDER);
    sfb_text(256, 48, "KERNEL TELEMETRY", THEME_TEXT);
    int used_mb = (mem_tot - mem_avail) / 1024;
    int tot_mb = mem_tot / 1024;
    int pct = mem_tot > 0 ? ((mem_tot - mem_avail) * 100 / mem_tot) : 45;
    char l1[48], l2[48], l3[48], l4[48];
    snprintf(l1, sizeof(l1), "FB   %dx%d XR24", sfb_w, sfb_h);
    snprintf(l2, sizeof(l2), "RAM  %d / %d MB", used_mb, tot_mb);
    snprintf(l3, sizeof(l3), "UP   %ds  EV %d", up, sfb_ev_total);
    snprintf(l4, sizeof(l4), "PTR  %d %d  0 CTR", sfb_ptr_x, sfb_ptr_y);
    sfb_text(256, 70, l1, THEME_ACCENT);
    sfb_text(256, 88, l2, THEME_TEXT);
    sfb_rect(256, 104, 198, 12, THEME_BG);
    sfb_stroke(256, 104, 198, 12, THEME_BORDER);
    sfb_rect(258, 106, (194 * pct) / 100, 8, THEME_ACCENT2);
    sfb_text(256, 128, l3, THEME_MUTED);
    sfb_text(256, 146, l4, THEME_ACCENT2);
    sfb_text(256, 164, "COMPILER: TCC STATIC ELF", THEME_MUTED);

    sfb_rect(12, 196, 456, 112, THEME_PANEL);
    sfb_stroke(12, 196, 456, 112, THEME_BORDER);
    sfb_text(22, 206, "FRAME ACTIVITY & EVDEV PULSE", THEME_TEXT);
    for (int i = 0; i < 32; i++) {
      int bh = hist[i];
      sfb_rect(22 + i * 13, 294 - bh, 9, bh, (i == 31) ? THEME_ACCENT : THEME_ACCENT2);
    }

    sfb_cursor();
    sfb_present();
    tick++;
    sfb_sleep_ms(33);
  }
  return 0;
}
`;
}

export function buildInvadersAppC(opts = {}) {
  const themeKey = opts.theme || "cyberpunk";
  const t = GUI_THEMES[themeKey] || GUI_THEMES.cyberpunk;
  const r0 = opts.row0Color || "0x00FF2E97";
  const r1 = opts.row1Color || "0x00A855F7";
  const r2 = opts.row2Color || "0x0038BDF8";
  const r3 = opts.row3Color || "0x0022C55E";
  const shipCol = opts.shipColor || "0x0000F0FF";
  const laserCol = opts.laserColor || "0x00FACC15";
  const speed = Number(opts.speed || 2);
  const startLives = Number(opts.lives || 3);

  return `#include "spore_fb.h"

#define THEME_BG ${t.bg}
#define THEME_PANEL ${t.panel}
#define THEME_BORDER ${t.border}
#define THEME_ACCENT ${t.accent}
#define THEME_TEXT ${t.text}
#define ROW0_COL ${r0}
#define ROW1_COL ${r1}
#define ROW2_COL ${r2}
#define ROW3_COL ${r3}
#define SHIP_COL ${shipCol}
#define LASER_COL ${laserCol}
#define ALIEN_SPEED ${speed}
#define START_LIVES ${startLives}

static uint32_t rng_state = 1337;
static int fast_rand(void) {
  rng_state = rng_state * 1664525u + 1013904223u;
  return (int)((rng_state >> 16) & 0x7FFF);
}

int main(void) {
  if (sfb_init() < 0) return 1;

  int star_x[48], star_y[48], star_p[48];
  for (int i = 0; i < 48; i++) {
    star_x[i] = fast_rand() % sfb_w;
    star_y[i] = 28 + fast_rand() % (sfb_h - 32);
    star_p[i] = fast_rand() % 60;
  }

  int alien_alive[4][8];
  int alien_x = 46, alien_y = 48, alien_dir = 1;
  int ship_x = 240, score = 0, lives = START_LIVES, game_over = 0;
  int shot_active = 0, shot_x = 0, shot_y = 0;
  int bomb_active = 0, bomb_x = 0, bomb_y = 0;
  int shield_hp[4] = {4, 4, 4, 4};
  int spark_x = 0, spark_y = 0, spark_t = 0;
  int tick = 0, last_ptr_x = 240;

  for (int r = 0; r < 4; r++) {
    for (int c = 0; c < 8; c++) alien_alive[r][c] = 1;
  }

  uint32_t row_cols[4] = {ROW0_COL, ROW1_COL, ROW2_COL, ROW3_COL};

  while (1) {
    sfb_poll_input();

    if (game_over) {
      if (sfb_keys_just[KEY_ENTER] || sfb_keys_just[KEY_SPACE] || sfb_btn_just) {
        for (int r = 0; r < 4; r++) {
          for (int c = 0; c < 8; c++) alien_alive[r][c] = 1;
        }
        alien_x = 46; alien_y = 48; alien_dir = 1;
        ship_x = 240; score = 0; lives = START_LIVES; game_over = 0;
        shot_active = 0; bomb_active = 0;
        for (int s = 0; s < 4; s++) shield_hp[s] = 4;
      }
    } else {
      if (sfb_keys[KEY_LEFT] || sfb_keys[KEY_A]) ship_x -= 6;
      if (sfb_keys[KEY_RIGHT] || sfb_keys[KEY_D]) ship_x += 6;
      if (sfb_ptr_x != last_ptr_x) {
        ship_x = sfb_ptr_x;
        last_ptr_x = sfb_ptr_x;
      }
      if (ship_x < 22) ship_x = 22;
      if (ship_x > sfb_w - 22) ship_x = sfb_w - 22;

      if ((sfb_keys[KEY_SPACE] || sfb_btn) && !shot_active) {
        shot_active = 1;
        shot_x = ship_x;
        shot_y = 282;
      }

      if (shot_active) {
        shot_y -= 9;
        if (shot_y < 28) shot_active = 0;
      }

      if (tick % 3 == 0) {
        alien_x += alien_dir * ALIEN_SPEED;
        int min_x = 999, max_x = 0, alive_cnt = 0;
        for (int r = 0; r < 4; r++) {
          for (int c = 0; c < 8; c++) {
            if (!alien_alive[r][c]) continue;
            alive_cnt++;
            int ax = alien_x + c * 42;
            if (ax < min_x) min_x = ax;
            if (ax + 20 > max_x) max_x = ax + 20;
          }
        }
        if (alive_cnt == 0) {
          for (int r = 0; r < 4; r++) {
            for (int c = 0; c < 8; c++) alien_alive[r][c] = 1;
          }
          alien_x = 46; alien_y = 48; alien_dir = 1;
        } else if (max_x > sfb_w - 16 || min_x < 16) {
          alien_dir = -alien_dir;
          alien_y += 10;
          if (alien_y > 170) game_over = 1;
        }
      }

      if (shot_active) {
        for (int r = 0; r < 4 && shot_active; r++) {
          for (int c = 0; c < 8 && shot_active; c++) {
            if (!alien_alive[r][c]) continue;
            int ax = alien_x + c * 42;
            int ay = alien_y + r * 26;
            if (shot_x >= ax - 2 && shot_x <= ax + 22 && shot_y >= ay && shot_y <= ay + 16) {
              alien_alive[r][c] = 0;
              shot_active = 0;
              score += (4 - r) * 25;
              spark_x = ax + 10; spark_y = ay + 8; spark_t = 8;
            }
          }
        }
      }

      if (!bomb_active && (tick % 24 == 0)) {
        int col = fast_rand() % 8;
        for (int r = 3; r >= 0; r--) {
          if (alien_alive[r][col]) {
            bomb_active = 1;
            bomb_x = alien_x + col * 42 + 10;
            bomb_y = alien_y + r * 26 + 16;
            break;
          }
        }
      }

      if (bomb_active) {
        bomb_y += 5;
        for (int s = 0; s < 4; s++) {
          int sx = 54 + s * 108;
          if (shield_hp[s] > 0 && bomb_x >= sx && bomb_x <= sx + 48 && bomb_y >= 246 && bomb_y <= 260) {
            shield_hp[s]--;
            bomb_active = 0;
            spark_x = bomb_x; spark_y = bomb_y; spark_t = 6;
            break;
          }
        }
        if (bomb_active && bomb_y >= 282 && bomb_y <= 298 && bomb_x >= ship_x - 14 && bomb_x <= ship_x + 14) {
          bomb_active = 0;
          lives--;
          spark_x = ship_x; spark_y = 288; spark_t = 10;
          if (lives <= 0) game_over = 1;
        }
        if (bomb_y > sfb_h) bomb_active = 0;
      }
    }

    sfb_rect(0, 0, sfb_w, sfb_h, THEME_BG);
    for (int i = 0; i < 48; i++) {
      int bright = ((tick + star_p[i]) / 12) % 3;
      uint32_t sc = bright == 0 ? 0x00334155 : (bright == 1 ? 0x0064748B : 0x00CBD5E1);
      sfb_px(star_x[i], star_y[i], sc);
    }

    sfb_rect(0, 0, sfb_w, 24, THEME_PANEL);
    sfb_rect(0, 24, sfb_w, 1, THEME_BORDER);
    char hdr[64];
    snprintf(hdr, sizeof(hdr), "INVADERS  SCORE %d", score);
    sfb_text(10, 8, hdr, THEME_ACCENT);
    sfb_text(sfb_w - 118, 8, "LIVES", THEME_TEXT);
    for (int i = 0; i < lives && i < 6; i++) {
      sfb_rect(sfb_w - 78 + i * 12, 8, 8, 8, SHIP_COL);
    }

    for (int r = 0; r < 4; r++) {
      for (int c = 0; c < 8; c++) {
        if (!alien_alive[r][c]) continue;
        int ax = alien_x + c * 42;
        int ay = alien_y + r * 26;
        uint32_t col = row_cols[r];
        sfb_rect(ax + 3, ay, 14, 12, col);
        sfb_rect(ax, ay + 4, 20, 6, col);
        int leg = (tick / 10) % 2 ? 2 : 0;
        sfb_rect(ax + 2 + leg, ay + 12, 4, 3, col);
        sfb_rect(ax + 14 - leg, ay + 12, 4, 3, col);
        sfb_rect(ax + 5, ay + 4, 3, 3, 0x00070B08);
        sfb_rect(ax + 12, ay + 4, 3, 3, 0x00070B08);
      }
    }

    for (int s = 0; s < 4; s++) {
      if (shield_hp[s] <= 0) continue;
      int sx = 54 + s * 108;
      uint32_t scol = shield_hp[s] >= 3 ? 0x0022C55E : (shield_hp[s] == 2 ? 0x00FACC15 : 0x00F97316);
      sfb_rect(sx, 248, 48, 3 + shield_hp[s] * 2, scol);
    }

    sfb_rect(ship_x - 14, 290, 28, 8, SHIP_COL);
    sfb_rect(ship_x - 6, 284, 12, 6, SHIP_COL);
    sfb_rect(ship_x - 2, 280, 4, 4, LASER_COL);

    if (shot_active) sfb_rect(shot_x - 1, shot_y, 3, 10, LASER_COL);
    if (bomb_active) sfb_rect(bomb_x - 1, bomb_y, 3, 9, 0x00FF2E97);

    if (spark_t > 0) {
      int sp = (11 - spark_t) * 2;
      sfb_rect(spark_x - sp, spark_y - sp, 3, 3, 0x00FB923C);
      sfb_rect(spark_x + sp, spark_y - sp, 3, 3, LASER_COL);
      sfb_rect(spark_x - sp, spark_y + sp, 3, 3, LASER_COL);
      sfb_rect(spark_x + sp, spark_y + sp, 3, 3, 0x00FB923C);
      spark_t--;
    }

    if (game_over) {
      sfb_rect(120, 120, 240, 74, THEME_PANEL);
      sfb_stroke(120, 120, 240, 74, THEME_ACCENT);
      sfb_text2(158, 134, "GAME OVER", THEME_ACCENT);
      sfb_text(148, 168, "PRESS ENTER OR CLICK", THEME_TEXT);
    }

    sfb_present();
    tick++;
    sfb_sleep_ms(33);
  }
  return 0;
}
`;
}

export function buildCalcAppC(themeKey = "cyberpunk") {
  const t = GUI_THEMES[themeKey] || GUI_THEMES.cyberpunk;
  return `#include "spore_fb.h"

#define THEME_BG ${t.bg}
#define THEME_PANEL ${t.panel}
#define THEME_BORDER ${t.border}
#define THEME_ACCENT ${t.accent}
#define THEME_ACCENT2 ${t.accent2}
#define THEME_TEXT ${t.text}
#define THEME_MUTED ${t.muted}

static const char *KEYS[16] = {
  "7","8","9","/",
  "4","5","6","*",
  "1","2","3","-",
  "C","0","=","+"
};

int main(void) {
  if (sfb_init() < 0) return 1;
  long long acc = 0, cur = 0;
  char op = 0;
  int fresh = 1;
  char expr[64] = "0";

  while (1) {
    sfb_poll_input();
    int pressed_idx = -1;

    if (sfb_btn_just) {
      for (int r = 0; r < 4; r++) {
        for (int c = 0; c < 4; c++) {
          int bx = 86 + c * 78;
          int by = 112 + r * 48;
          if (sfb_ptr_x >= bx && sfb_ptr_x <= bx + 70 && sfb_ptr_y >= by && sfb_ptr_y <= by + 40) {
            pressed_idx = r * 4 + c;
          }
        }
      }
    }

    for (int d = 0; d <= 9; d++) {
      int kc = (d == 0) ? KEY_0 : (KEY_1 + d - 1);
      if (sfb_keys_just[kc]) {
        cur = fresh ? d : (cur * 10 + d);
        fresh = 0;
        snprintf(expr, sizeof(expr), "%lld", cur);
      }
    }
    if (sfb_keys_just[KEY_BACKSPACE]) { cur = 0; acc = 0; op = 0; fresh = 1; snprintf(expr, sizeof(expr), "0"); }

    if (pressed_idx >= 0) {
      char k = KEYS[pressed_idx][0];
      if (k >= '0' && k <= '9') {
        cur = fresh ? (k - '0') : (cur * 10 + (k - '0'));
        fresh = 0;
        snprintf(expr, sizeof(expr), "%lld", cur);
      } else if (k == 'C') {
        acc = 0; cur = 0; op = 0; fresh = 1;
        snprintf(expr, sizeof(expr), "0");
      } else if (k == '=') {
        if (op == '+') acc += cur;
        else if (op == '-') acc -= cur;
        else if (op == '*') acc *= cur;
        else if (op == '/') acc = cur ? (acc / cur) : 0;
        else acc = cur;
        cur = acc; op = 0; fresh = 1;
        snprintf(expr, sizeof(expr), "%lld", cur);
      } else {
        acc = cur; op = k; fresh = 1;
        snprintf(expr, sizeof(expr), "%lld %c", acc, op);
      }
    }

    sfb_rect(0, 0, sfb_w, sfb_h, THEME_BG);
    sfb_rect(0, 0, sfb_w, 26, THEME_PANEL);
    sfb_rect(0, 26, sfb_w, 1, THEME_BORDER);
    sfb_text(10, 9, "SPORE.OS  CALCULATOR  C + /DEV/FB0", THEME_ACCENT);

    sfb_rect(86, 40, 304, 58, THEME_PANEL);
    sfb_stroke(86, 40, 304, 58, THEME_ACCENT2);
    sfb_text(98, 48, "RESULT", THEME_MUTED);
    sfb_text2(98, 66, expr, THEME_TEXT);

    for (int r = 0; r < 4; r++) {
      for (int c = 0; c < 4; c++) {
        int idx = r * 4 + c;
        int bx = 86 + c * 78;
        int by = 112 + r * 48;
        int is_op = (c == 3 || idx == 14);
        int hover = (sfb_ptr_x >= bx && sfb_ptr_x <= bx + 70 && sfb_ptr_y >= by && sfb_ptr_y <= by + 40);
        uint32_t bg = is_op ? THEME_ACCENT2 : THEME_PANEL;
        if (hover) bg = THEME_ACCENT;
        sfb_rect(bx, by, 70, 40, bg);
        sfb_stroke(bx, by, 70, 40, THEME_BORDER);
        sfb_text2(bx + 29, by + 13, KEYS[idx], (hover || is_op) ? 0x00070B08 : THEME_TEXT);
      }
    }

    sfb_cursor();
    sfb_present();
    sfb_sleep_ms(33);
  }
  return 0;
}
`;
}

export function buildPaintAppC(themeKey = "spore") {
  const t = GUI_THEMES[themeKey] || GUI_THEMES.spore;
  return `#include "spore_fb.h"

#define THEME_BG ${t.bg}
#define THEME_PANEL ${t.panel}
#define THEME_BORDER ${t.border}
#define THEME_ACCENT ${t.accent}
#define THEME_TEXT ${t.text}

int main(void) {
  if (sfb_init() < 0) return 1;
  int cw = 448, ch = 236, cx0 = 16, cy0 = 36;
  uint32_t *canvas = (uint32_t *)calloc((size_t)cw * (size_t)ch, 4);
  uint32_t pal[5] = {0x0084FF4E, 0x0000F0FF, 0x00FF2E97, 0x00FACC15, 0x00FFFFFF};
  int active = 0;

  for (int y = 0; y < ch; y++) {
    for (int x = 0; x < cw; x++) {
      canvas[y * cw + x] = ((x % 16 == 0) || (y % 16 == 0)) ? 0x00111C16 : THEME_BG;
    }
  }

  while (1) {
    sfb_poll_input();
    if (sfb_btn_just && sfb_ptr_y >= 282 && sfb_ptr_y <= 308) {
      for (int i = 0; i < 5; i++) {
        int bx = 16 + i * 38;
        if (sfb_ptr_x >= bx && sfb_ptr_x <= bx + 30) active = i;
      }
      if (sfb_ptr_x >= 384 && sfb_ptr_x <= 462) {
        for (int y = 0; y < ch; y++) {
          for (int x = 0; x < cw; x++) {
            canvas[y * cw + x] = ((x % 16 == 0) || (y % 16 == 0)) ? 0x00111C16 : THEME_BG;
          }
        }
      }
    }

    if (sfb_btn && sfb_ptr_x >= cx0 && sfb_ptr_x < cx0 + cw && sfb_ptr_y >= cy0 && sfb_ptr_y < cy0 + ch) {
      int lx = sfb_ptr_x - cx0, ly = sfb_ptr_y - cy0;
      for (int dy = -3; dy <= 3; dy++) {
        for (int dx = -3; dx <= 3; dx++) {
          if (dx * dx + dy * dy <= 10) {
            int px = lx + dx, py = ly + dy;
            if (px >= 0 && px < cw && py >= 0 && py < ch) canvas[py * cw + px] = pal[active];
          }
        }
      }
    }

    sfb_rect(0, 0, sfb_w, sfb_h, THEME_BG);
    sfb_rect(0, 0, sfb_w, 26, THEME_PANEL);
    sfb_rect(0, 26, sfb_w, 1, THEME_BORDER);
    sfb_text(10, 9, "SPORE.OS  PAINT  DRAG TO DRAW", THEME_ACCENT);

    sfb_stroke(cx0 - 1, cy0 - 1, cw + 2, ch + 2, THEME_BORDER);
    for (int y = 0; y < ch; y++) {
      memcpy(sfb_back + (cy0 + y) * sfb_w + cx0, canvas + y * cw, (size_t)cw * 4);
    }

    for (int i = 0; i < 5; i++) {
      int bx = 16 + i * 38;
      sfb_rect(bx, 282, 30, 24, pal[i]);
      if (i == active) sfb_stroke(bx - 2, 280, 34, 28, THEME_TEXT);
    }
    sfb_rect(384, 282, 78, 24, THEME_PANEL);
    sfb_stroke(384, 282, 78, 24, THEME_BORDER);
    sfb_text(406, 290, "CLEAR", THEME_TEXT);

    sfb_cursor();
    sfb_present();
    sfb_sleep_ms(33);
  }
  return 0;
}
`;
}

export const SPORE_GUI_C_SOURCE = buildHudAppC("spore");

export function getPresetAppC(appId, theme = "spore", extra = {}) {
  if (appId === "invaders") {return buildInvadersAppC({ theme, ...extra });}
  if (appId === "calc") {return buildCalcAppC(theme);}
  if (appId === "paint") {return buildPaintAppC(theme);}
  return buildHudAppC(theme);
}

export async function generateEvolvedGuiC({ prompt, currentApp = "hud", currentTheme = "spore", currentSource = "", ai = null }) {
  const raw = String(prompt || "").trim();
  const lower = raw.toLowerCase();

  if (lower.includes("broken") || lower.includes("rollback") || lower.includes("syntax error")) {
    return {
      appId: currentApp,
      theme: currentTheme,
      engine: "rollback-test",
      reply: "Attempting to compile intentionally invalid C to verify Spore's atomic auto-rollback...",
      source: `#include "spore_fb.h"\nint main(void) { UNDEFINED_KERNEL_SYMBOL(42) }\n`,
    };
  }

  let nextTheme = currentTheme;
  if (lower.includes("cyber") || lower.includes("neon") || lower.includes("synth")) {nextTheme = "cyberpunk";}
  else if (lower.includes("amber") || lower.includes("retro") || lower.includes("orange")) {nextTheme = "amber";}
  else if (lower.includes("emerald") || lower.includes("green") || lower.includes("spore")) {nextTheme = "spore";}

  if (lower.includes("invader") || lower.includes("space") || lower.includes("alien") || lower.includes("game") || lower.includes("recolor") || lower.includes("gold") || lower.includes("turbo")) {
    const isGold = lower.includes("gold") || lower.includes("yellow");
    const isTurbo = lower.includes("turbo") || lower.includes("fast");
    const opts = {
      theme: nextTheme,
      row0Color: isGold ? "0x00FACC15" : undefined,
      row1Color: isGold ? "0x00FB923C" : undefined,
      row2Color: isGold ? "0x00F59E0B" : undefined,
      row3Color: isGold ? "0x00FDE047" : undefined,
      speed: isTurbo ? 4 : 2,
      lives: lower.includes("lives") ? 5 : 3,
    };
    return {
      appId: "invaders",
      theme: nextTheme,
      engine: "spore-c-synth",
      reply: isGold || isTurbo
        ? `Rewrote invaders.c (${isGold ? "gold alien palette" : nextTheme}${isTurbo ? " + 2x turbo speed" : ""}) and hot-reloaded live.`
        : `Built invaders.c (${GUI_THEMES[nextTheme]?.name || nextTheme} theme, starfield, 4 alien rows, shields, Arrow/A-D + Space controls) and hot-reloaded live.`,
      source: buildInvadersAppC(opts),
    };
  }

  if (lower.includes("calc")) {
    return {
      appId: "calc",
      theme: nextTheme,
      engine: "spore-c-synth",
      reply: `Built calc.c (${GUI_THEMES[nextTheme]?.name || nextTheme} theme, clickable evdev keypad + keyboard digits) and hot-reloaded live.`,
      source: buildCalcAppC(nextTheme),
    };
  }

  if (lower.includes("paint") || lower.includes("draw") || lower.includes("canvas")) {
    return {
      appId: "paint",
      theme: nextTheme,
      engine: "spore-c-synth",
      reply: `Switched to paint.c (${GUI_THEMES[nextTheme]?.name || nextTheme} theme) with evdev brush and 5-color palette.`,
      source: buildPaintAppC(nextTheme),
    };
  }

  if (lower.includes("hud") || lower.includes("monitor") || lower.includes("theme")) {
    return {
      appId: currentApp === "hud" || lower.includes("hud") ? "hud" : currentApp,
      theme: nextTheme,
      engine: "spore-c-synth",
      reply: `Applied ${GUI_THEMES[nextTheme]?.name || nextTheme} theme to ${currentApp}.c and hot-reloaded live on /dev/fb0.`,
      source: getPresetAppC(lower.includes("hud") ? "hud" : currentApp, nextTheme),
    };
  }

  if (ai && typeof ai.run === "function") {
    try {
      const sys = [
        "You write tiny, self-contained C99 programs for a 480x320 Linux /dev/fb0 framebuffer compiled with tcc.",
        "Always start with: #include \"spore_fb.h\"",
        "Available helpers: sfb_init(), sfb_poll_input(), sfb_rect(x,y,w,h,col), sfb_stroke(x,y,w,h,col), sfb_circle(cx,cy,r,col), sfb_px(x,y,col), sfb_text(x,y,str,col), sfb_text2(x,y,str,col), sfb_cursor(), sfb_present(), sfb_sleep_ms(33).",
        "Globals: sfb_w, sfb_h, sfb_ptr_x, sfb_ptr_y, sfb_btn, sfb_btn_just, sfb_keys[KEY_LEFT|KEY_RIGHT|KEY_UP|KEY_DOWN|KEY_SPACE|KEY_ENTER], sfb_keys_just[...].",
        "Colors are 0x00RRGGBB uint32_t.",
        "Return ONLY valid C code with NO markdown fences and NO comments.",
      ].join("\n");
      const out = await ai.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        messages: [
          { role: "system", content: sys },
          {
            role: "user",
            content: `Current app: ${currentApp}\nCurrent source:\n${currentSource.slice(0, 4000)}\n\nRequest: ${raw}`,
          },
        ],
        max_tokens: 1800,
      });
      const text = String(out?.response || "").trim();
      const cleaned = text.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/i, "").trim();
      if (cleaned.includes("#include") && cleaned.includes("main(")) {
        return {
          appId: "custom",
          theme: nextTheme,
          engine: "workers-ai-llama-3.3",
          reply: `Workers AI generated custom.c for "${raw}" and hot-reloaded it live on /dev/fb0.`,
          source: cleaned,
        };
      }
    } catch {}
  }

  return {
    appId: currentApp,
    theme: nextTheme,
    engine: "spore-c-synth",
    reply: `Recompiled ${currentApp}.c with ${GUI_THEMES[nextTheme]?.name || nextTheme} theme and hot-reloaded on /dev/fb0.`,
    source: getPresetAppC(currentApp, nextTheme),
  };
}

export function parseDisplayControlMessage(raw) {
  if (typeof raw !== "string") {return null;}
  try {
    const msg = JSON.parse(raw);
    if (!msg || typeof msg !== "object") {return null;}
    if (msg.type === "move") {
      const x = Number(msg.x);
      const y = Number(msg.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {return null;}
      return { type: "move", x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    }
    if (msg.type === "button") {
      const code = Number(msg.code || 0x1_10);
      if (!Number.isFinite(code)) {return null;}
      return { type: "button", code: Math.round(code), down: Boolean(msg.down) };
    }
    if (msg.type === "key") {
      const code = Number(msg.code);
      if (!Number.isFinite(code) || code <= 0 || code > 255) {return null;}
      return { type: "key", code: Math.round(code), down: Boolean(msg.down) };
    }
    if (msg.type === "ping") {return { type: "ping" };}
    return null;
  } catch {
    return null;
  }
}

export function packDisplayFramePacket(width, height, seq, rgbaBytes) {
  const out = new Uint8Array(8 + rgbaBytes.byteLength);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, width, true);
  dv.setUint16(2, height, true);
  dv.setUint32(4, seq >>> 0, true);
  out.set(rgbaBytes, 8);
  return out;
}
