# Reproducing language checks

Use a private disposable Spore and the box MCP URL from `create_spore`.
Write `examples/languages/hello.ultra` via `write_file`. Call `language_exec` with
`{"path":"hello.ultra","action":"bench","expected":"hello from ultra on spore"}`.
`check` and `build` don't execute the program. Builds are shadowed and discarded.
`run`, `test`, and `bench` also support .js, .py and .lua. Bench runs five times,
checking each result. Ultra reports aggregate batchMs for five executions within one shadow guest; it does not accept benchmark stdin. Guest execMs includes startup; never compare directly with host wallUs.

## Zero v0.14.0

Write `examples/languages/sum.hex` as `sum.hex`. `language_exec` action `check`
verifies it on ARM64. On a separate isolated Linux x86-64 host, install upstream
`zero-linux-x64` as `zero` and `guest-exec-linux-x64` as `guest-exec` in ZERO_DIR.
The CLI checks both SHA-256s. With authorized box access in SPORE_MCP_TOKEN:

```
node scripts/languages/zero-spore.mjs "$BOX_MCP_URL" sum.hex bench 616263 294
node scripts/languages/zero.mjs examples/languages/sum.hex test '' 0
```

The bridge takes the verified bytes via MCP and verifies them again before local
execution. Namespace isolation, seccomp and successful return are mandatory.
No native guest run or public x64 service is implied.

## Rattle research preview

Not for untrusted code. The experimental host adapter needs an isolated AVX2
Linux x64 machine, a clean upstream checkout pinned in shared/language-lab.json,
its bootstrapped compiler, gcc and Bazel. Set RATTLE_REPO to the checkout root.
`node scripts/languages/rattle.mjs` selects the upstream prime_explorer fixture.
Only tracked standalone entry points with std dependencies are supported.
The build requires proofs. Bootstrapping and actual execution remain unverified.

## Blood v0.0.19

Blood `v0.0.19` ships prebuilt compilers for `darwin-arm64` and `linux-arm64`.
Extract the verified release archive into `BLOOD_DIR` (the CLI checks the
pinned `blood` binary SHA-256 before running):

```
BLOOD_DIR=/path/to/blood-0.0.19 node scripts/languages/blood.mjs examples/blood/main.blood check
BLOOD_DIR=/path/to/blood-0.0.19 node scripts/languages/blood.mjs examples/blood/main.blood test
BLOOD_DIR=/path/to/blood-0.0.19 node scripts/languages/blood.mjs examples/blood/main.blood run "hello from blood on spore"
BLOOD_DIR=/path/to/blood-0.0.19 node scripts/languages/blood.mjs examples/blood/main.blood bench "hello from blood on spore" 5
```
