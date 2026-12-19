# Rattle Verified Reference: `spore_bitboard`

Formally proved Rattle port of `src/bitboard-gate.mjs` (`evalPolicyWeights(DEFAULT_POLICY_WEIGHTS, ...)` + `TemporalBitboard.step()` `lo` transition), compiled down to x86-64 Linux machine bytes with `rattle-run --proved -O3`.

- **Reproduce (on x86-64 Linux with AVX2):**
  ```sh
  rattle-run --proved -O3 -o spore_bitboard.elf verified/rattle/spore_bitboard
  ```
- **Verified artifact receipt (`rattle-3237c1496`):**
  - Target: `x86_64-linux-musl` (`-O3`, `--proved`)
  - Binary size: `62 KB`
  - ELF SHA-256: `731ef00b352b89f0e6bcf40bd812e2e44bd06140da49a716beff440b5fbd165a`
  - Native exit code: `0` (all 6 attack/allow flows verified)
