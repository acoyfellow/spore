export const SAVETREE_MUTATIONS = {
  seed: {
    id: "seed",
    label: "Genesis Seed (Glider)",
    rule: "B3/S23",
    desc: "Classic Conway glider & beacon inside a 48x32 cellular world.",
  },
  pulsar: {
    id: "pulsar",
    label: "Branch A · Pulsar Burst",
    rule: "B3/S23+burst",
    desc: "Forked DO injects a high-energy symmetrical oscillator burst.",
  },
  chaos: {
    id: "chaos",
    label: "Branch B · R-Pentomino Chaos",
    rule: "B36/S23",
    desc: "Forked DO mutates to HighLife + R-pentomino explosion.",
  },
  crystal: {
    id: "crystal",
    label: "Branch C · Coral Crystal",
    rule: "B3/S45678",
    desc: "Forked DO freezes into crystal growth corridors.",
  },
};

const CA_SIM_C = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define W 48
#define H 32

static unsigned char g[H][W];
static unsigned char ng[H][W];

static void load_state(const char *path) {
  FILE *f = fopen(path, "r");
  if (!f) {
    memset(g, 0, sizeof(g));
    g[4][5]=1; g[5][6]=1; g[6][4]=1; g[6][5]=1; g[6][6]=1;
    g[14][20]=1; g[14][21]=1; g[15][20]=1; g[16][23]=1; g[17][22]=1; g[17][23]=1;
    return;
  }
  for (int y = 0; y < H; y++) {
    for (int x = 0; x < W; x++) {
      int c = fgetc(f);
      while (c == '\\n' || c == '\\r') c = fgetc(f);
      g[y][x] = (c == '#') ? 1 : 0;
    }
  }
  fclose(f);
}

static void save_state(const char *path) {
  FILE *f = fopen(path, "w");
  if (!f) return;
  for (int y = 0; y < H; y++) {
    for (int x = 0; x < W; x++) fputc(g[y][x] ? '#' : '.', f);
    fputc('\\n', f);
  }
  fclose(f);
}

int main(int argc, char **argv) {
  const char *mode = argc > 1 ? argv[1] : "seed";
  int steps = argc > 2 ? atoi(argv[2]) : 8;
  load_state("/workspace/world.grid");

  if (strcmp(mode, "pulsar") == 0) {
    for (int i = -4; i <= 4; i++) {
      g[16 + i][24] = 1;
      g[16][24 + i] = 1;
    }
  } else if (strcmp(mode, "chaos") == 0) {
    g[15][24]=1; g[15][25]=1; g[16][23]=1; g[16][24]=1; g[17][24]=1;
  } else if (strcmp(mode, "crystal") == 0) {
    for (int y = 10; y < 22; y += 2) for (int x = 14; x < 34; x += 3) g[y][x] = 1;
  }

  for (int s = 0; s < steps; s++) {
    for (int y = 0; y < H; y++) {
      for (int x = 0; x < W; x++) {
        int nb = 0;
        for (int dy = -1; dy <= 1; dy++) {
          for (int dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            nb += g[(y + dy + H) % H][(x + dx + W) % W];
          }
        }
        if (strcmp(mode, "crystal") == 0) {
          ng[y][x] = g[y][x] ? (nb >= 4) : (nb == 3);
        } else if (strcmp(mode, "chaos") == 0) {
          ng[y][x] = g[y][x] ? (nb == 2 || nb == 3) : (nb == 3 || nb == 6);
        } else {
          ng[y][x] = g[y][x] ? (nb == 2 || nb == 3) : (nb == 3);
        }
      }
    }
    memcpy(g, ng, sizeof(g));
  }

  save_state("/workspace/world.grid");
  int alive = 0;
  for (int y = 0; y < H; y++) {
    for (int x = 0; x < W; x++) {
      alive += g[y][x];
      putchar(g[y][x] ? '#' : '.');
    }
    putchar('\\n');
  }
  fprintf(stderr, "ALIVE=%d\\n", alive);
  return 0;
}
`;

export async function runSaveTreeLab({ env, baseBox = "lab-savetree-root" }) {
  const t0 = Date.now();
  const rootStub = env.SPORE.get(env.SPORE.idFromName(baseBox));
  const rq = `?box=${encodeURIComponent(baseBox)}`;

  await rootStub.fetch(
    new Request(`https://spore.internal/reset${rq}&wipe=1`, { method: "POST" })
  ).catch(() => {});

  await rootStub.fetch(
    new Request(`https://spore.internal/files/sim.c${rq}`, {
      method: "PUT",
      body: CA_SIM_C,
    })
  );

  const rootRun = await rootStub
    .fetch(
      new Request(`https://spore.internal/exec${rq}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cmd: "PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/sim.c -o /workspace/sim && /workspace/sim seed 6",
        }),
      })
    )
    .then((r) => r.json());

  const snapRes = await rootStub
    .fetch(
      new Request(`https://spore.internal/snapshot/take${rq}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: "savetree-gen0" }),
      })
    )
    .then((r) => r.json())
    .catch(() => ({ generation: 1 }));

  const rootGrid = String(rootRun?.stdout || "")
    .split("\n")
    .filter((l) => l.length === 48)
    .slice(0, 32);
  const rootGridText = rootGrid.join("\n") + "\n";

  const branchSpecs = ["pulsar", "chaos", "crystal"];
  const suffix = Date.now().toString(36).slice(-4);
  const branches = await Promise.all(
    branchSpecs.map(async (mutId) => {
      const childBox = `lab-savetree-${mutId}-${suffix}`;
      const forkStart = Date.now();
      const childStub = env.SPORE.get(env.SPORE.idFromName(childBox));
      const cq = `?box=${encodeURIComponent(childBox)}`;
      await Promise.all([
        childStub.fetch(new Request(`https://spore.internal/files/sim.c${cq}`, { method: "PUT", body: CA_SIM_C })),
        childStub.fetch(new Request(`https://spore.internal/files/world.grid${cq}`, { method: "PUT", body: rootGridText })),
      ]);
      const res = await childStub
        .fetch(
          new Request(`https://spore.internal/exec${cq}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              cmd: `PATH=/opt/bin:/opt/spore:/bin:/usr/bin /opt/bin/tcc -static /workspace/sim.c -o /tmp/sim && /tmp/sim ${mutId} 14`,
            }),
          })
        )
        .then((r) => r.json());
      const grid = String(res?.stdout || "")
        .split("\n")
        .filter((l) => l.length === 48)
        .slice(0, 32);
      const aliveMatch = String(res?.stderr || "").match(/ALIVE=(\d+)/);
      return {
        id: mutId,
        box: childBox,
        label: SAVETREE_MUTATIONS[mutId].label,
        rule: SAVETREE_MUTATIONS[mutId].rule,
        desc: SAVETREE_MUTATIONS[mutId].desc,
        alive: aliveMatch ? Number(aliveMatch[1]) : 0,
        forkWallMs: Date.now() - forkStart,
        grid,
        ok: grid.length === 32,
      };
    })
  );

  const rootAliveMatch = String(rootRun?.stderr || "").match(/ALIVE=(\d+)/);

  return {
    ok: rootGrid.length === 32 && branches.every((b) => b.ok),
    wallMs: Date.now() - t0,
    zeroContainers: true,
    root: {
      box: baseBox,
      generation: Number(snapRes?.generation || 1),
      label: SAVETREE_MUTATIONS.seed.label,
      rule: SAVETREE_MUTATIONS.seed.rule,
      alive: rootAliveMatch ? Number(rootAliveMatch[1]) : 0,
      grid: rootGrid,
    },
    branches,
  };
}
