export const ZERO_VERSION = '0.14.0';
export const ZERO_ASSETS = Object.freeze({
  'zero-darwin-arm64': Object.freeze({size: 9113792, sha256: 'd596001081b8771ec6cfed65da58dac425d649f8c1aaa6d3997500fee94d0ebb'}),
  'zero-linux-arm64': Object.freeze({size: 9887192, sha256: '88a627753f3bbc762908ca0e611c5269a9eadc43292097b946eebd96f04da19c'}),
  'zero-linux-musl-arm64': Object.freeze({size: 8279152, sha256: '2b17d4951cf1af5ef491ca3c3abe53238c698b36f433fe76cebea73a6b85146e'}),
  'zero-linux-x64': Object.freeze({size: 10027040, sha256: '163157e831984df62d3690da4a25bdd789a3ddd3797da9fbf669ca565401544d'}),
});
export const ZERO_DEFAULT_ASSET = 'zero-linux-musl-arm64';
export const ZERO = Object.freeze({
  version: ZERO_VERSION,
  asset: ZERO_DEFAULT_ASSET,
  size: ZERO_ASSETS[ZERO_DEFAULT_ASSET].size,
  sha256: ZERO_ASSETS[ZERO_DEFAULT_ASSET].sha256,
});
export const ZERO_TARGETS = Object.freeze({
  x64: Object.freeze({target: 'linux-x86_64', abi: 'zerolang-leaf-v1', oracle: 'builtin-x64'}),
  arm64: Object.freeze({target: 'linux-aarch64', abi: 'zerolang-leaf-arm64-v1', oracle: 'builtin-arm64'}),
});
export const ZERO_LEAF_HEX = 'b8 2a 00 00 00 c3';
export const ZERO_ARM64_LEAF_HEX = '40 05 80 52 c0 03 5f d6';
export const ZERO_ARM64_TRAP_HEX = '40 05 80 52 00 00 00 00';
export const ZERO_ARM64_TRAP_BYTES = '00 00 00 00';
export const ZERO_ARM64_TRAP_OFFSET = 4;
export const ZERO_VERIFY = `/opt/spore/zero verify-leaf --hex '${ZERO_LEAF_HEX}' --json`;
export const ZERO_VERIFY_ARM64 = `/opt/spore/zero verify-leaf --hex '${ZERO_ARM64_LEAF_HEX}' --target ${ZERO_TARGETS.arm64.target} --json`;
export function zeroAsset(name = ZERO_DEFAULT_ASSET) {
  const pin = ZERO_ASSETS[name];
  if (!pin) {throw new Error('Unknown Zero asset');}
  return Object.freeze({version: ZERO_VERSION, asset: name, size: pin.size, sha256: pin.sha256});
}
export function zeroReleaseUrl(name = ZERO_DEFAULT_ASSET) {
  const pin = zeroAsset(name);
  return ['https:', '', 'github.com', 'vercel-labs', 'zerolang', 'releases', 'download', `v${pin.version}`, pin.asset].join('/');
}
export async function loadZero({bucket,fetchImpl,allowRelease,asset=ZERO_DEFAULT_ASSET}) {
  const pin = zeroAsset(asset);
  const obj = await bucket?.get?.(`zerolang/v${pin.version}/${pin.asset}`);
  let source = obj;
  if (!source && allowRelease) {
    source = await fetchImpl(zeroReleaseUrl(pin.asset),{redirect:'follow'});
    if (!source.ok) {throw new Error('Zero release unavailable');}
  }
  if (!source) {throw new Error('Zero unavailable');}
  const data=new Uint8Array(await source.arrayBuffer());
  if(data.length!==pin.size) {throw new Error('Zero size mismatch');}
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  if(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')!==pin.sha256) {throw new Error('Zero checksum mismatch');}
  return data;
}
