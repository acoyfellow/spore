export const CAM_FILTERS = {
  sobel: {
    id: "sobel",
    label: "Sobel Edge Detect",
    desc: "Native 3x3 Sobel gradient magnitude kernel compiled by tcc.",
  },
  dither: {
    id: "dither",
    label: "1-Bit Floyd-Steinberg",
    desc: "Error-diffusion 1-bit dithering shader in pure C.",
  },
  nightvision: {
    id: "nightvision",
    label: "Phosphor Night Vision",
    desc: "Green phosphor gain + CRT scanlines inside Linux 7.3.",
  },
  ascii: {
    id: "ascii",
    label: "ASCII Matrix Vision",
    desc: "Maps camera luma frames directly into ASCII density telemetry.",
  },
};

const CAM_SHADER_C = `#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <math.h>

#define W 96
#define H 64

static uint8_t in_luma[H][W];
static uint8_t out_rgb[H][W][3];

static void gen_pattern(int frame) {
  for (int y = 0; y < H; y++) {
    for (int x = 0; x < W; x++) {
      int cx = 48 + (int)(26.0 * cos(frame * 0.45));
      int cy = 32 + (int)(16.0 * sin(frame * 0.65));
      int dx = x - cx;
      int dy = y - cy;
      int d2 = dx * dx + dy * dy;
      int v = ((x * 2 + y * 3 + frame * 7) & 63) + 28;
      if (d2 < 169) v = 235;
      else if (d2 < 225) v = 20;
      if ((x > 10 && x < 28 && y > 10 && y < 28) || (x > 68 && x < 86 && y > 36 && y < 54)) {
        v = ((x + y) & 4) ? 210 : 45;
      }
      if (v > 255) v = 255;
      in_luma[y][x] = (uint8_t)v;
    }
  }
}

int main(int argc, char **argv) {
  const char *mode = argc > 1 ? argv[1] : "sobel";
  int frame = argc > 2 ? atoi(argv[2]) : 1;

  FILE *fin = fopen("/workspace/cam_in.gray", "rb");
  if (fin) {
    size_t got = fread(in_luma, 1, W * H, fin);
    fclose(fin);
    if (got != W * H) gen_pattern(frame);
  } else {
    gen_pattern(frame);
  }

  if (strcmp(mode, "sobel") == 0) {
    for (int y = 0; y < H; y++) {
      for (int x = 0; x < W; x++) {
        int gx = 0, gy = 0;
        if (x > 0 && x < W - 1 && y > 0 && y < H - 1) {
          gx = -in_luma[y-1][x-1] + in_luma[y-1][x+1]
               -2*in_luma[y][x-1] + 2*in_luma[y][x+1]
               -in_luma[y+1][x-1] + in_luma[y+1][x+1];
          gy = -in_luma[y-1][x-1] - 2*in_luma[y-1][x] - in_luma[y-1][x+1]
               +in_luma[y+1][x-1] + 2*in_luma[y+1][x] + in_luma[y+1][x+1];
        }
        int mag = abs(gx) + abs(gy);
        if (mag > 255) mag = 255;
        out_rgb[y][x][0] = (uint8_t)(mag / 4);
        out_rgb[y][x][1] = (uint8_t)mag;
        out_rgb[y][x][2] = (uint8_t)(mag / 3);
      }
    }
  } else if (strcmp(mode, "dither") == 0) {
    int err[H][W];
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) err[y][x] = in_luma[y][x];
    for (int y = 0; y < H; y++) {
      for (int x = 0; x < W; x++) {
        int oldv = err[y][x];
        int newv = oldv > 127 ? 255 : 0;
        int e = oldv - newv;
        if (x + 1 < W) err[y][x + 1] += (e * 7) / 16;
        if (y + 1 < H) {
          if (x > 0) err[y + 1][x - 1] += (e * 3) / 16;
          err[y + 1][x] += (e * 5) / 16;
          if (x + 1 < W) err[y + 1][x + 1] += e / 16;
        }
        out_rgb[y][x][0] = newv ? 236 : 7;
        out_rgb[y][x][1] = newv ? 253 : 11;
        out_rgb[y][x][2] = newv ? 242 : 8;
      }
    }
  } else if (strcmp(mode, "nightvision") == 0) {
    for (int y = 0; y < H; y++) {
      for (int x = 0; x < W; x++) {
        int g = (in_luma[y][x] * 5) / 4;
        if (y & 1) g = (g * 3) / 4;
        if (g > 255) g = 255;
        out_rgb[y][x][0] = (uint8_t)(g / 5);
        out_rgb[y][x][1] = (uint8_t)g;
        out_rgb[y][x][2] = (uint8_t)(g / 4);
      }
    }
  } else {
    for (int y = 0; y < H; y++) {
      for (int x = 0; x < W; x++) {
        uint8_t v = in_luma[y][x];
        out_rgb[y][x][0] = (uint8_t)(v / 6);
        out_rgb[y][x][1] = v;
        out_rgb[y][x][2] = (uint8_t)(v / 3);
      }
    }
  }

  FILE *fp = fopen("/workspace/cam_out.ppm", "wb");
  if (fp) {
    fprintf(fp, "P6\\n%d %d\\n255\\n", W, H);
    fwrite(out_rgb, 1, W * H * 3, fp);
    fclose(fp);
  }

  const char *ramp = " .:-=+*#%@";
  printf("ASCII_BEGIN\\n");
  for (int y = 0; y < H; y += 2) {
    for (int x = 0; x < W; x += 2) {
      int lum = (out_rgb[y][x][0] + out_rgb[y][x][1] * 2 + out_rgb[y][x][2]) / 4;
      int idx = (lum * 9) / 255;
      if (idx < 0) idx = 0;
      if (idx > 9) idx = 9;
      putchar(ramp[idx]);
    }
    putchar('\\n');
  }
  printf("ASCII_END\\n");
  return 0;
}
`;

export async function runCamLab({ env, filter = "sobel", frame = 1, box = "lab-cam" }) {
  const chosen = CAM_FILTERS[filter] || CAM_FILTERS.sobel;
  const stub = env.SPORE.get(env.SPORE.idFromName(box));
  const q = `?box=${encodeURIComponent(box)}`;
  const t0 = Date.now();

  await stub.fetch(
    new Request(`https://spore.internal/file${q}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: "/workspace/cam_shader.c", content: CAM_SHADER_C }),
    })
  );

  const fNum = Math.max(1, Math.min(999, Number(frame) || 1));
  const execRes = await stub
    .fetch(
      new Request(`https://spore.internal/exec${q}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cmd: `if [ ! -x /tmp/cam-shader ]; then /opt/spore/tcc -B/opt/spore/tcc-lib -I/opt/spore/tcc-inc /workspace/cam_shader.c -lm -o /tmp/cam-shader; fi && /tmp/cam-shader ${chosen.id} ${fNum} && echo PPM_B64_START && base64 /workspace/cam_out.ppm | tr -d '\\n' && echo ""`,
        }),
      })
    )
    .then((r) => r.json());

  const out = String(execRes?.stdout || "");
  const asciiMatch = out.match(/ASCII_BEGIN\n([\s\S]*?)ASCII_END/);
  const ppmMatch = out.match(/PPM_B64_START\n([A-Za-z0-9+/=]+)/);

  return {
    ok: Boolean(execRes?.ok && execRes?.code === 0 && ppmMatch),
    box,
    filter: chosen,
    frame: fNum,
    width: 96,
    height: 64,
    wallMs: Date.now() - t0,
    ascii: asciiMatch ? asciiMatch[1].trimEnd() : "",
    ppmBase64: ppmMatch ? ppmMatch[1] : "",
    filters: Object.values(CAM_FILTERS),
    zeroContainers: true,
    error: execRes?.code !== 0 ? execRes?.stderr || "Shader failed" : null,
  };
}
